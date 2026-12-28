// node --test tests/matroskaSync.test.mjs (Node 22.18+, ffmpeg with libx264)
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BlobSource, EncodedPacketSink, Input, MATROSKA, MP4 } from 'mediabunny';
import { repairMatroska } from '../src/matroskaSync.ts';
import { toPlaybackTime } from '../src/utils.ts';

// Simulate a segmented download: both tracks jump forward, but there are no
// corresponding AAC samples. The source also contains reordered video frames.
function fixture(gap = 0, audioGap = gap, audioLead = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'course-sync-'));
  try {
    const path = join(dir, 'lesson.mkv');
    execFileSync('ffmpeg', [
      '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=96x64:r=30:d=32',
      '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo:d=32',
      '-vf', `setpts=PTS+floor(T/6)*${gap}/TB`, '-af', `asetpts=PTS+floor((T+${audioLead})/6)*${audioGap}/TB`,
      '-fps_mode', 'passthrough', '-g', '60', '-c:v', 'libx264', '-c:a', 'aac', path,
    ]);
    return new Blob([readFileSync(path)], { type: 'video/x-matroska' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function clocks(blob) {
  const input = new Input({ source: new BlobSource(blob), formats: [MATROSKA, MP4] });
  try {
    const video = await input.getPrimaryVideoTrack();
    const audio = await input.getPrimaryAudioTrack();
    const frames = [];
    for await (const packet of new EncodedPacketSink(video).packets()) frames.push(packet.timestamp);
    const samples = [];
    for await (const packet of new EncodedPacketSink(audio).packets()) samples.push(packet.timestamp);
    return { frames, samples };
  } finally {
    input.dispose();
  }
}

test('repeated gaps do not accumulate against the decoded AAC clock', async () => {
  const file = fixture(0.05);
  const before = await clocks(file);
  const { blob, gaps } = await repairMatroska(file);
  const { frames, samples } = await clocks(blob);
  assert.equal(frames.length, before.frames.length);
  assert.equal(samples.length, before.samples.length);
  assert.ok(frames.some((t, i) => t < frames[i - 1]), 'preserves B-frame order');
  for (const [i, t] of samples.entries()) {
    assert.ok(Math.abs(t - samples[0] - i * 1024 / 48000) < 0.002, `AAC packet ${i} at ${t}`);
  }
  for (const [i, t] of frames.sort((a, b) => a - b).entries()) {
    assert.ok(Math.abs(t - frames[0] - i / 30) < 0.025, `frame ${i} at ${t}`);
  }
  assert.ok(Math.abs(toPlaybackTime(31.25, gaps) - 31) < 0.025);
});

test('allows video timestamps quantized to whole frames at segment boundaries', async () => {
  const { gaps } = await repairMatroska(fixture(0.044));
  assert.equal(gaps.length, 5);
  assert.ok(Math.abs(toPlaybackTime(31.22, gaps) - 31) < 0.002);
});

test('does not retime a video-only pause in a continuous audio stream', async () => {
  const file = fixture(0.05, 0);
  assert.equal((await repairMatroska(file)).blob, file);
});

test('retains the original MKV when equal audio and video gaps occur seconds apart', async () => {
  const file = fixture(0.05, 0.05, 3);
  const { blob, gaps } = await repairMatroska(file);
  assert.equal(blob, file);
  assert.deepEqual(gaps, []);
});

test('continuous MKVs use the original file and timings', async () => {
  const file = fixture();
  const { blob, gaps } = await repairMatroska(file);
  assert.equal(blob, file);
  assert.equal(toPlaybackTime(31.25, gaps), 31.25);
});

test('unreadable Matroska metadata falls back to native playback', async () => {
  const file = new Blob(['not a Matroska header']);
  assert.equal((await repairMatroska(file)).blob, file);
});
