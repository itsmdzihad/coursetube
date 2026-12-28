import {
  BlobSource, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource,
  Input, MATROSKA, Mp4OutputFormat, Output, StreamTarget,
} from 'mediabunny';
import { toPlaybackTime, type TimingGap } from './utils.ts';

export interface PlaybackMedia {
  blob: Blob;
  gaps: TimingGap[];
}

// Matroska timestamps are rounded to ticks. Use a typical packet interval, not
// the average (which would include the very gaps we're looking for).
function medianInterval(times: number[]) {
  const intervals = times.slice(1, 101).map((time, i) => time - times[i]);
  intervals.sort((a, b) => a - b);
  return intervals[Math.floor(intervals.length / 2)];
}

function findTimeline(audio: number[], video: number[], sampleRate: number) {
  if (audio.length < 100 || video.length < 100) return null;
  // AAC-LC and HE-AAC can have the same codec string, but the latter can
  // produce twice as many samples per access unit at the output sample rate.
  const interval = medianInterval(audio);
  const period = (interval * sampleRate > 1536 ? 2048 : 1024) / sampleRate;
  if (Math.abs(interval - period) > 0.002) return null;

  // Compare in presentation order, not the decode order of H.264 B-frames.
  video.sort((a, b) => a - b);
  const frame = medianInterval(video);
  const gaps: TimingGap[] = [];
  const clockError = (index: number) => audio[index] - audio[0] - index * period;
  let j = 0;
  let shift = 0;
  for (let i = 1; i < video.length; i++) {
    const extra = video[i] - video[i - 1] - frame;
    if (extra < 0.012) continue;
    // Bracket the join with room for an eight-packet AAC lace and A/V start skew.
    while (j + 1 < audio.length && audio[j + 1] <= video[i - 1] - 0.5) j++;
    const before = clockError(j);
    // An earlier, unmatched AAC jump must not be absorbed by this video gap.
    if (Math.abs(before - shift) > 0.005) return null;
    let k = j;
    while (k < audio.length - 1 && audio[k] < video[i] + 0.5) k++;
    const offset = clockError(k);
    // Video joins may be quantized to a whole frame. Never collapse two
    // presentation timestamps onto one another or trim a long pause.
    const matches = (change: number) =>
      change >= 0.012 && change <= 0.2 && Math.abs(change - extra) < Math.min(frame, 0.04);
    if (!matches(offset - before) || !matches(offset - shift)) continue;
    j = k;
    shift = offset;
    gaps.push({ at: video[i], shift });
  }
  const endError = clockError(audio.length - 1);
  if (gaps.length < 2 || Math.abs(endError - shift) > 0.02) return null;

  return { period, gaps };
}

async function timestamps(sink: EncodedPacketSink, until: number) {
  const times: number[] = [];
  for await (const packet of sink.packets(undefined, undefined, { metadataOnly: true })) {
    times.push(packet.timestamp);
    if (packet.timestamp >= until) break;
  }
  return times;
}

// Only repair recurring, matching A/V discontinuities. Keep the original file
// for ordinary MKVs, independent track offsets and unsupported codecs.
export async function repairMatroska(blob: Blob): Promise<PlaybackMedia> {
  const original = { blob, gaps: [] };
  const input = new Input({ source: new BlobSource(blob), formats: [MATROSKA] });
  try {
    const [videos, audios] = await Promise.all([input.getVideoTracks(), input.getAudioTracks()]);
    if (videos.length !== 1 || audios.length !== 1) return original;
    const [video] = videos;
    const [audio] = audios;
    if (await video.getCodec() !== 'avc' || await audio.getCodec() !== 'aac') return original;
    const [vc, ac] = await Promise.all([video.getDecoderConfig(), audio.getDecoderConfig()]);
    if (!vc || !ac) return original;
    const a = new EncodedPacketSink(audio);
    const v = new EncodedPacketSink(video);
    const scan = (until: number) => Promise.all([timestamps(a, until), timestamps(v, until)]);
    // Bound the work on healthy files before scanning an entire lecture.
    const [prefixAudio, prefixVideo] = await scan(30);
    if (!findTimeline(prefixAudio, prefixVideo, ac.sampleRate)) return original;
    const [audioTimes, videoTimes] = await scan(Infinity);
    const timeline = findTimeline(audioTimes, videoTimes, ac.sampleRate);
    if (!timeline) return original;
    const { period, gaps } = timeline;

    // Copy compressed packets without transcoding. Chunked Blob writes allow
    // MP4 header backpatches without keeping a lecture-sized JS ArrayBuffer.
    let result = new Blob();
    const target = new StreamTarget(new WritableStream({
      write({ data, position }) {
        result = new Blob([result.slice(0, position), data, result.slice(position + data.length)], { type: 'video/mp4' });
      },
    }), { chunked: true });
    const output = new Output({ target, format: new Mp4OutputFormat({ fastStart: false }) });
    const videoOut = new EncodedVideoPacketSource('avc');
    const audioOut = new EncodedAudioPacketSource('aac');
    output.addVideoTrack(videoOut, { decoderConfig: vc, rotation: await video.getRotation() });
    output.addAudioTrack(audioOut, { decoderConfig: ac });
    await output.start();
    async function copyVideo() {
      for await (const packet of v.packets()) {
        const timestamp = toPlaybackTime(packet.timestamp, gaps);
        const duration = toPlaybackTime(packet.timestamp + packet.duration, gaps) - timestamp;
        await videoOut.add(packet.clone({ timestamp, duration }));
      }
      videoOut.close();
    }
    async function copyAudio() {
      let index = 0;
      for await (const packet of a.packets()) {
        const timestamp = audioTimes[0] + index++ * period;
        await audioOut.add(packet.clone({ timestamp, duration: period }));
      }
      audioOut.close();
    }
    await Promise.all([copyVideo(), copyAudio()]);
    await output.finalize();
    return { blob: result, gaps };
  } catch {
    // A demuxer/muxer limitation must not prevent native playback.
    return original;
  } finally {
    input.dispose();
  }
}
