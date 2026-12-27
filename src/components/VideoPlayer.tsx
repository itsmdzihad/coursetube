import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  Volume1,
  VolumeX,
  Maximize,
  Minimize,
  RectangleHorizontal,
  PictureInPicture2,
  Subtitles,
  Settings,
  RotateCcw,
  RotateCw,
  RefreshCw,
  Check,
  X,
  FolderOpen,
} from 'lucide-react';
import { api } from '../api';
import type { VideoItem, VideoProgress } from '../types';
import { formatTime } from '../utils';

const SPEED_OPTIONS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];

function applyPreservesPitch(el: HTMLVideoElement, preserve: boolean) {
  el.preservesPitch = preserve;
  const legacy = el as HTMLVideoElement & {
    mozPreservesPitch?: boolean;
    webkitPreservesPitch?: boolean;
  };
  if ('mozPreservesPitch' in legacy) legacy.mozPreservesPitch = preserve;
  if ('webkitPreservesPitch' in legacy) legacy.webkitPreservesPitch = preserve;
}

interface VideoPlayerProps {
  courseId: string;
  video: VideoItem;
  prevVideo: VideoItem | null;
  nextVideo: VideoItem | null;
  savedProgress?: VideoProgress;
  playbackRate: number;
  volume: number;
  muted: boolean;
  autoplay: boolean;
  theaterMode: boolean;
  preservesPitch?: boolean;
  needsReconnect?: boolean;
  onReconnect?: () => void;
  onPlaybackRateChange: (rate: number) => void;
  onVolumeChange: (volume: number, muted: boolean) => void;
  onAutoplayChange: (autoplay: boolean) => void;
  onTheaterModeChange: (theater: boolean) => void;
  onPreservesPitchChange?: (preserve: boolean) => void;
  onProgressUpdate: (videoId: string, payload: Partial<VideoProgress>, immediate?: boolean) => void;
  onSelectVideo: (videoId: string) => void;
}

export const VideoPlayer: React.FC<VideoPlayerProps> = ({
  courseId,
  video,
  prevVideo,
  nextVideo,
  savedProgress,
  playbackRate,
  volume,
  muted,
  autoplay,
  theaterMode,
  preservesPitch = true,
  needsReconnect,
  onReconnect,
  onPlaybackRateChange,
  onVolumeChange,
  onAutoplayChange,
  onTheaterModeChange,
  onPreservesPitchChange,
  onProgressUpdate,
  onSelectVideo,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const progressBarRef = useRef<HTMLDivElement>(null);
  const hideControlsTimer = useRef<number | null>(null);
  const lastSaveRef = useRef<number>(0);
  const resumeAppliedForVideoRef = useRef<string | null>(null);
  const currentTimeRef = useRef<number>(0);
  const durationRef = useRef<number>(0);
  const activeVideoIdRef = useRef<string>(video.id);
  const stallStartedAtRef = useRef<number | null>(null);
  const lastResyncAtRef = useRef<number>(0);
  const lastDroppedFramesRef = useRef<number>(0);
  const prevRateRef = useRef<number>(playbackRate);
  const prevPitchRef = useRef<boolean>(preservesPitch);

  const [streamSrc, setStreamSrc] = useState<string | null>(null);
  const [subtitleTracks, setSubtitleTracks] = useState<Array<{ id: string; label: string; src: string }>>([]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverX, setHoverX] = useState<number>(0);
  const [isSeeking, setIsSeeking] = useState(false);
  const [showSpeedMenu, setShowSpeedMenu] = useState(false);
  const [showSubMenu, setShowSubMenu] = useState(false);
  const [activeSubId, setActiveSubId] = useState<string | null>(null);
  const [resumedNotice, setResumedNotice] = useState<number | null>(null);
  const [feedback, setFeedback] = useState<{ id: number; type: 'play' | 'pause' | 'back' | 'fwd' | 'speed' | 'sync'; text?: string } | null>(null);
  const [upNextCountdown, setUpNextCountdown] = useState<number | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [isBuffering, setIsBuffering] = useState(false);

  activeVideoIdRef.current = video.id;

  const flashFeedback = useCallback((type: 'play' | 'pause' | 'back' | 'fwd' | 'speed' | 'sync', text?: string) => {
    setFeedback({ id: Date.now() + Math.random(), type, text });
  }, []);

  /**
   * Flush Chromium's audio WSOLA time-stretcher & video decoder queues back
   * into exact PTS lockstep by micro-seeking to the current timestamp.
   */
  const resyncAV = useCallback((silent = false) => {
    const el = videoRef.current;
    if (!el || !el.duration || el.readyState < 2) return;
    const now = Date.now();
    if (silent && now - lastResyncAtRef.current < 12000) return;
    lastResyncAtRef.current = now;

    const target = el.currentTime;
    const wasPlaying = !el.paused;
    el.currentTime = Math.max(0, Math.min(el.duration, target));
    el.defaultPlaybackRate = playbackRate;
    el.playbackRate = playbackRate;
    applyPreservesPitch(el, preservesPitch);
    if (wasPlaying && el.paused) {
      el.play().catch(() => {});
    }
    if (!silent) {
      flashFeedback('sync', 'A/V Synced');
    }
  }, [playbackRate, preservesPitch, flashFeedback]);

  const resetHideTimer = useCallback(() => {
    setShowControls(true);
    if (hideControlsTimer.current) window.clearTimeout(hideControlsTimer.current);
    hideControlsTimer.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        setShowControls(false);
        setShowSpeedMenu(false);
        setShowSubMenu(false);
      }
    }, 2800);
  }, []);

  // Resolve blob URL for video and subtitles
  useEffect(() => {
    let cancelled = false;
    setStreamSrc(null);
    setSubtitleTracks([]);
    setVideoError(null);

    if (needsReconnect) return;

    api.getStreamUrl(courseId, video.id).then((url) => {
      if (cancelled) return;
      if (!url) {
        setVideoError('Folder access is needed to play this video. Click "Reconnect Folder".');
        return;
      }
      setStreamSrc(url);
    });

    if (video.subtitles && video.subtitles.length > 0) {
      Promise.all(
        video.subtitles.map(async (sub) => {
          const src = await api.getSubtitleUrl(courseId, sub.id);
          return src ? { id: sub.id, label: sub.label, src } : null;
        })
      ).then((tracks) => {
        if (!cancelled) {
          setSubtitleTracks(tracks.filter((t): t is { id: string; label: string; src: string } => Boolean(t)));
        }
      });
    }

    return () => {
      cancelled = true;
    };
  }, [courseId, video.id, video.subtitles, needsReconnect]);

  // Flush progress before unmount or switching video
  useEffect(() => {
    const vid = video.id;
    return () => {
      if (durationRef.current > 0 && currentTimeRef.current > 1) {
        onProgressUpdate(vid, { currentTime: currentTimeRef.current, duration: durationRef.current }, true);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video.id]);

  // Flush progress to IndexedDB on page hide / close
  useEffect(() => {
    const flush = () => {
      const el = videoRef.current;
      if (!el || !el.duration || el.currentTime < 1) return;
      api.saveProgress(activeVideoIdRef.current, {
        currentTime: el.currentTime,
        duration: el.duration,
      }).catch(() => {});
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('beforeunload', flush);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('beforeunload', flush);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Reset state when switching video
  useEffect(() => {
    setUpNextCountdown(null);
    setResumedNotice(null);
    setCurrentTime(0);
    setDuration(0);
    setBufferedPct(0);
    setShowSpeedMenu(false);
    setShowSubMenu(false);
    resumeAppliedForVideoRef.current = null;
    currentTimeRef.current = 0;
    durationRef.current = 0;
    stallStartedAtRef.current = null;
    lastDroppedFramesRef.current = 0;
    setActiveSubId(video.subtitles?.length ? video.subtitles[0].id : null);
    resetHideTimer();
  }, [video.id, video.subtitles, resetHideTimer]);

  // Apply playbackRate & preservesPitch cleanly; flush audio buffer when entering high speed or toggling pitch lock
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.defaultPlaybackRate = playbackRate;
    el.playbackRate = playbackRate;
    applyPreservesPitch(el, preservesPitch);

    const jumpedToHighSpeed = prevRateRef.current < 2 && playbackRate >= 2;
    const pitchChanged = prevPitchRef.current !== preservesPitch;
    prevRateRef.current = playbackRate;
    prevPitchRef.current = preservesPitch;

    if (!el.paused && el.readyState >= 2 && (jumpedToHighSpeed || pitchChanged)) {
      resyncAV(true);
    }
  }, [playbackRate, preservesPitch, resyncAV]);

  // Periodic dropped-frame drift guard at 2x+ playback
  useEffect(() => {
    if (playbackRate < 2) return;
    const id = window.setInterval(() => {
      const el = videoRef.current;
      if (!el || el.paused || el.readyState < 3 || typeof el.getVideoPlaybackQuality !== 'function') return;
      const quality = el.getVideoPlaybackQuality();
      const dropped = quality.droppedVideoFrames || 0;
      const delta = dropped - lastDroppedFramesRef.current;
      lastDroppedFramesRef.current = dropped;
      if (delta >= 15) {
        resyncAV(true);
      }
    }, 40000);
    return () => window.clearInterval(id);
  }, [playbackRate, resyncAV]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = volume;
      videoRef.current.muted = muted;
    }
  }, [volume, muted]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    const tracks = el.textTracks;
    for (let i = 0; i < tracks.length; i++) {
      const sub = subtitleTracks[i];
      tracks[i].mode = sub && sub.id === activeSubId ? 'showing' : 'hidden';
    }
  }, [activeSubId, subtitleTracks, duration]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    if (upNextCountdown === null) return;
    if (upNextCountdown <= 0) {
      setUpNextCountdown(null);
      if (nextVideo) onSelectVideo(nextVideo.id);
      return;
    }
    const id = window.setTimeout(() => setUpNextCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => window.clearTimeout(id);
  }, [upNextCountdown, nextVideo, onSelectVideo]);

  const togglePlay = useCallback(() => {
    const el = videoRef.current;
    if (!el || !streamSrc) return;
    setUpNextCountdown(null);
    if (el.paused) {
      el.play().catch(() => {});
      flashFeedback('play');
    } else {
      el.pause();
      flashFeedback('pause');
    }
    resetHideTimer();
  }, [flashFeedback, resetHideTimer, streamSrc]);

  const seekBy = useCallback((delta: number) => {
    const el = videoRef.current;
    if (!el || !el.duration) return;
    const next = Math.max(0, Math.min(el.duration, el.currentTime + delta));
    el.currentTime = next;
    currentTimeRef.current = next;
    setCurrentTime(next);
    flashFeedback(delta < 0 ? 'back' : 'fwd', `${Math.abs(delta)}s`);
    onProgressUpdate(video.id, { currentTime: next, duration: el.duration }, true);
    resetHideTimer();
  }, [flashFeedback, onProgressUpdate, resetHideTimer, video.id]);

  const toggleFullscreen = useCallback(async () => {
    const container = containerRef.current;
    if (!container) return;
    if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => {});
    } else {
      await container.requestFullscreen().catch(() => {});
    }
  }, []);

  const togglePiP = useCallback(async () => {
    const el = videoRef.current;
    if (!el || !document.pictureInPictureEnabled) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await el.requestPictureInPicture();
    } catch {
      // ignore PiP errors
    }
  }, []);

  const cycleSpeed = useCallback((direction: 1 | -1) => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate);
    const currentIdx = idx >= 0 ? idx : SPEED_OPTIONS.indexOf(1);
    const nextIdx = Math.max(0, Math.min(SPEED_OPTIONS.length - 1, currentIdx + direction));
    const nextRate = SPEED_OPTIONS[nextIdx];
    onPlaybackRateChange(nextRate);
    flashFeedback('speed', `${nextRate}x`);
  }, [playbackRate, onPlaybackRateChange, flashFeedback]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key;
      if (key === ' ' || key === 'k' || key === 'K') {
        e.preventDefault();
        togglePlay();
      } else if (key === 'ArrowLeft') {
        e.preventDefault();
        seekBy(-5);
      } else if (key === 'ArrowRight') {
        e.preventDefault();
        seekBy(5);
      } else if (key === 'j' || key === 'J') {
        e.preventDefault();
        seekBy(-10);
      } else if (key === 'l' || key === 'L') {
        e.preventDefault();
        seekBy(10);
      } else if (key === 'm' || key === 'M') {
        e.preventDefault();
        onVolumeChange(volume, !muted);
      } else if (key === 'f' || key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      } else if (key === 't' || key === 'T') {
        e.preventDefault();
        onTheaterModeChange(!theaterMode);
      } else if (key === 'c' || key === 'C') {
        if (subtitleTracks.length) {
          e.preventDefault();
          setActiveSubId((prev) => (prev ? null : subtitleTracks[0].id));
        }
      } else if (key === 'ArrowUp') {
        e.preventDefault();
        onVolumeChange(Math.min(1, +(volume + 0.05).toFixed(2)), false);
      } else if (key === 'ArrowDown') {
        e.preventDefault();
        onVolumeChange(Math.max(0, +(volume - 0.05).toFixed(2)), false);
      } else if (e.shiftKey && (key === 'N' || key === 'n')) {
        if (nextVideo) {
          e.preventDefault();
          onSelectVideo(nextVideo.id);
        }
      } else if (e.shiftKey && (key === 'P' || key === 'p')) {
        if (prevVideo) {
          e.preventDefault();
          onSelectVideo(prevVideo.id);
        }
      } else if (key === '>' || key === ']') {
        e.preventDefault();
        cycleSpeed(1);
      } else if (key === '<' || key === '[') {
        e.preventDefault();
        cycleSpeed(-1);
      } else if (key === 's' || key === 'S') {
        e.preventDefault();
        resyncAV(false);
      } else if (/^[0-9]$/.test(key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const el = videoRef.current;
        if (el && el.duration) {
          e.preventDefault();
          el.currentTime = el.duration * (Number(key) * 0.1);
          setCurrentTime(el.currentTime);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    togglePlay,
    seekBy,
    onVolumeChange,
    volume,
    muted,
    toggleFullscreen,
    onTheaterModeChange,
    theaterMode,
    nextVideo,
    prevVideo,
    onSelectVideo,
    cycleSpeed,
    resyncAV,
    subtitleTracks,
  ]);

  const handleLoadedMetadata = () => {
    const el = videoRef.current;
    if (!el) return;
    el.defaultPlaybackRate = playbackRate;
    el.playbackRate = playbackRate;
    applyPreservesPitch(el, preservesPitch);
    el.volume = volume;
    el.muted = muted;
    setDuration(el.duration);
    durationRef.current = el.duration;
    if (typeof el.getVideoPlaybackQuality === 'function') {
      lastDroppedFramesRef.current = el.getVideoPlaybackQuality().droppedVideoFrames || 0;
    }

    if (resumeAppliedForVideoRef.current !== video.id) {
      resumeAppliedForVideoRef.current = video.id;
      const resumeAt = savedProgress?.currentTime || 0;
      const shouldResume = resumeAt > 3 && (!el.duration || resumeAt < el.duration - 4);
      if (shouldResume) {
        el.currentTime = resumeAt;
        currentTimeRef.current = resumeAt;
        setCurrentTime(resumeAt);
        setResumedNotice(resumeAt);
        window.setTimeout(() => setResumedNotice(null), 5500);
      } else {
        onProgressUpdate(video.id, { duration: el.duration }, false);
      }
    }

    el.play().catch(() => setIsPlaying(false));
  };

  const handleTimeUpdate = () => {
    const el = videoRef.current;
    if (!el) return;
    currentTimeRef.current = el.currentTime;
    durationRef.current = el.duration || 0;
    if (!isSeeking) setCurrentTime(el.currentTime);
    if (el.buffered.length > 0 && el.duration > 0) {
      setBufferedPct((el.buffered.end(el.buffered.length - 1) / el.duration) * 100);
    }
    const now = Date.now();
    if (now - lastSaveRef.current >= 4000 && el.duration > 0) {
      lastSaveRef.current = now;
      onProgressUpdate(video.id, { currentTime: el.currentTime, duration: el.duration });
    }
  };

  const handlePause = () => {
    setIsPlaying(false);
    setShowControls(true);
    const el = videoRef.current;
    if (el && el.duration > 0) {
      onProgressUpdate(video.id, { currentTime: el.currentTime, duration: el.duration }, true);
    }
  };

  const handleEnded = () => {
    setIsPlaying(false);
    setShowControls(true);
    const el = videoRef.current;
    if (el && el.duration > 0) {
      onProgressUpdate(video.id, { currentTime: el.duration, duration: el.duration, completed: true }, true);
    }
    if (autoplay && nextVideo) setUpNextCountdown(4);
  };

  const seekFromPointer = (clientX: number) => {
    const bar = progressBarRef.current;
    const el = videoRef.current;
    if (!bar || !el || !el.duration) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const targetTime = ratio * el.duration;
    setCurrentTime(targetTime);
    el.currentTime = targetTime;
    currentTimeRef.current = targetTime;
  };

  const handleProgressMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const bar = progressBarRef.current;
    if (!bar || !duration) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHoverX(ratio * rect.width);
    setHoverTime(ratio * duration);
    if (isSeeking) seekFromPointer(e.clientX);
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      ref={containerRef}
      onMouseMove={resetHideTimer}
      onMouseLeave={() => {
        if (isPlaying) {
          setShowControls(false);
          setShowSpeedMenu(false);
          setShowSubMenu(false);
        }
      }}
      className={`group/player relative w-full select-none overflow-hidden bg-black ${
        isFullscreen
          ? 'h-screen w-screen rounded-none'
          : theaterMode
          ? 'aspect-[21/9] max-h-[76vh] rounded-xl'
          : 'aspect-video rounded-xl'
      }`}
    >
      {needsReconnect ? (
        <div className="flex h-full flex-col items-center justify-center bg-zinc-950 p-6 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#ff0033]/15 text-[#ff0033]">
            <FolderOpen className="h-7 w-7" />
          </div>
          <h3 className="text-base font-bold text-white">Reconnect Course Folder</h3>
          <p className="mt-1.5 max-w-sm text-xs text-zinc-400">
            For security, browsers pause access to local folders after a reload. Click below to allow access again — all your progress and notes are safely saved!
          </p>
          {onReconnect && (
            <button
              onClick={onReconnect}
              className="mt-5 flex items-center gap-2 rounded-full bg-[#ff0033] px-5 py-2.5 text-xs font-semibold text-white transition-all hover:bg-[#e6002e]"
            >
              <FolderOpen className="h-4 w-4" />
              Reconnect Folder
            </button>
          )}
        </div>
      ) : (
        <video
          ref={videoRef}
          key={video.id}
          src={streamSrc || undefined}
          playsInline
          preload="auto"
          className="h-full w-full cursor-pointer object-contain"
          onClick={(e) => {
            if (showSpeedMenu || showSubMenu) {
              setShowSpeedMenu(false);
              setShowSubMenu(false);
              return;
            }
            if (e.detail === 1) togglePlay();
          }}
          onDoubleClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const x = e.clientX - rect.left;
            if (x < rect.width * 0.35) seekBy(-10);
            else if (x > rect.width * 0.65) seekBy(10);
            else toggleFullscreen();
          }}
          onLoadedMetadata={handleLoadedMetadata}
          onTimeUpdate={handleTimeUpdate}
          onPlay={() => {
            setIsPlaying(true);
            setUpNextCountdown(null);
            setIsBuffering(false);
          }}
          onPause={handlePause}
          onWaiting={() => {
            stallStartedAtRef.current = Date.now();
            setIsBuffering(true);
          }}
          onPlaying={() => {
            setIsBuffering(false);
            if (stallStartedAtRef.current !== null) {
              const stalledMs = Date.now() - stallStartedAtRef.current;
              stallStartedAtRef.current = null;
              if (stalledMs > 250 && playbackRate >= 1.5) {
                resyncAV(true);
              }
            }
          }}
          onEnded={handleEnded}
          onError={() =>
            setVideoError(
              `Browser couldn't play this video format (${video.ext}). Try MP4/WebM for best support.`
            )
          }
        >
          {subtitleTracks.map((sub) => (
            <track key={sub.id} kind="subtitles" label={sub.label} src={sub.src} />
          ))}
        </video>
      )}

      {videoError && !needsReconnect && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/90 p-6 text-center">
          <p className="max-w-md text-sm font-medium text-red-400">{videoError}</p>
          {onReconnect && (
            <button
              onClick={onReconnect}
              className="mt-4 rounded-full bg-[#ff0033] px-5 py-2 text-xs font-semibold text-white hover:bg-[#e6002e]"
            >
              Reconnect Folder
            </button>
          )}
        </div>
      )}

      {isBuffering && !videoError && !needsReconnect && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-white/20 border-t-[#ff0033]" />
        </div>
      )}

      {feedback && (
        <div
          key={feedback.id}
          className="animate-pulse-fade pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <div className="flex items-center gap-1.5 rounded-full bg-black/65 px-5 py-4 text-white backdrop-blur-sm">
            {feedback.type === 'play' && <Play className="h-8 w-8 fill-white" />}
            {feedback.type === 'pause' && <Pause className="h-8 w-8 fill-white" />}
            {feedback.type === 'back' && (
              <>
                <RotateCcw className="h-6 w-6" />
                <span className="text-base font-bold">-{feedback.text}</span>
              </>
            )}
            {feedback.type === 'fwd' && (
              <>
                <span className="text-base font-bold">+{feedback.text}</span>
                <RotateCw className="h-6 w-6" />
              </>
            )}
            {feedback.type === 'speed' && <span className="text-lg font-bold">{feedback.text}</span>}
            {feedback.type === 'sync' && (
              <>
                <RefreshCw className="h-5 w-5" />
                <span className="text-sm font-bold">{feedback.text}</span>
              </>
            )}
          </div>
        </div>
      )}

      {resumedNotice !== null && (
        <div className="absolute top-4 left-4 z-20 flex items-center gap-3 rounded-xl bg-black/80 px-3.5 py-2 text-xs text-white shadow-lg backdrop-blur-md">
          <span>
            Resumed from <strong className="text-[#ff4d6d]">{formatTime(resumedNotice)}</strong>
          </span>
          <button
            onClick={() => {
              if (videoRef.current) {
                videoRef.current.currentTime = 0;
                setCurrentTime(0);
              }
              setResumedNotice(null);
            }}
            className="rounded-md bg-white/15 px-2 py-0.5 font-medium hover:bg-white/25"
          >
            Start over
          </button>
          <button onClick={() => setResumedNotice(null)} className="opacity-70 hover:opacity-100">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {upNextCountdown !== null && nextVideo && (
        <div className="absolute right-5 bottom-20 z-20 w-72 overflow-hidden rounded-xl border border-white/15 bg-zinc-900/95 p-4 text-white shadow-2xl backdrop-blur-md">
          <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">
            Up next in {upNextCountdown}s
          </p>
          <p className="mt-1 line-clamp-2 text-sm font-semibold">{nextVideo.title}</p>
          <p className="mt-0.5 truncate text-[11px] text-zinc-400">{nextVideo.sectionShortTitle}</p>
          <div className="mt-3 flex gap-2">
            <button
              onClick={() => {
                setUpNextCountdown(null);
                onSelectVideo(nextVideo.id);
              }}
              className="flex-1 rounded-full bg-[#ff0033] py-1.5 text-xs font-semibold text-white hover:bg-[#e6002e]"
            >
              Play Now
            </button>
            <button
              onClick={() => setUpNextCountdown(null)}
              className="rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-medium hover:bg-white/20"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {!needsReconnect && (
        <div
          className={`absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/90 via-black/45 to-transparent px-3 pt-10 pb-2.5 transition-opacity duration-200 sm:px-4 ${
            showControls || !isPlaying ? 'opacity-100' : 'pointer-events-none opacity-0'
          }`}
        >
          <div
            ref={progressBarRef}
            onMouseDown={(e) => {
              setIsSeeking(true);
              seekFromPointer(e.clientX);
              const onMove = (ev: MouseEvent) => seekFromPointer(ev.clientX);
              const onUp = () => {
                setIsSeeking(false);
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
                if (videoRef.current && videoRef.current.duration > 0) {
                  onProgressUpdate(
                    video.id,
                    { currentTime: videoRef.current.currentTime, duration: videoRef.current.duration },
                    true
                  );
                }
              };
              window.addEventListener('mousemove', onMove);
              window.addEventListener('mouseup', onUp);
            }}
            onMouseMove={handleProgressMouseMove}
            onMouseLeave={() => setHoverTime(null)}
            className="group/seek relative mb-2 flex h-4 cursor-pointer items-center"
          >
            {hoverTime !== null && (
              <div
                className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded bg-black/90 px-1.5 py-0.5 text-[11px] font-medium text-white shadow"
                style={{ left: hoverX }}
              >
                {formatTime(hoverTime)}
              </div>
            )}

            <div className="relative h-1 w-full rounded-full bg-white/25 transition-all group-hover/seek:h-1.5">
              <div className="absolute inset-y-0 left-0 rounded-full bg-white/40" style={{ width: `${bufferedPct}%` }} />
              <div className="absolute inset-y-0 left-0 rounded-full bg-[#ff0033]" style={{ width: `${progressPct}%` }} />
              <div
                className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 scale-0 rounded-full bg-[#ff0033] shadow transition-transform group-hover/seek:scale-100"
                style={{ left: `${progressPct}%` }}
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-white">
            <div className="flex items-center gap-1 sm:gap-2">
              <button
                onClick={() => prevVideo && onSelectVideo(prevVideo.id)}
                disabled={!prevVideo}
                title="Previous video (Shift+P)"
                className="flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/15 disabled:opacity-35"
              >
                <SkipBack className="h-4 w-4 fill-white" />
              </button>

              <button
                onClick={togglePlay}
                title={isPlaying ? 'Pause (K / Space)' : 'Play (K / Space)'}
                className="flex h-9 w-9 items-center justify-center rounded-full transition-colors hover:bg-white/15"
              >
                {isPlaying ? <Pause className="h-5 w-5 fill-white" /> : <Play className="ml-0.5 h-5 w-5 fill-white" />}
              </button>

              <button
                onClick={() => nextVideo && onSelectVideo(nextVideo.id)}
                disabled={!nextVideo}
                title="Next video (Shift+N)"
                className="flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/15 disabled:opacity-35"
              >
                <SkipForward className="h-4 w-4 fill-white" />
              </button>

              <div className="group/vol flex items-center gap-1.5">
                <button
                  onClick={() => onVolumeChange(volume, !muted)}
                  title="Mute / Unmute (M)"
                  className="flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/15"
                >
                  {muted || volume === 0 ? (
                    <VolumeX className="h-4 w-4" />
                  ) : volume < 0.5 ? (
                    <Volume1 className="h-4 w-4" />
                  ) : (
                    <Volume2 className="h-4 w-4" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  value={muted ? 0 : volume}
                  onChange={(e) => onVolumeChange(parseFloat(e.target.value), false)}
                  className="yt-slider hidden w-16 sm:block"
                  style={{
                    background: `linear-gradient(to right, #fff ${(muted ? 0 : volume) * 100}%, rgba(255,255,255,0.3) ${(muted ? 0 : volume) * 100}%)`,
                  }}
                />
              </div>

              <div className="ml-1 font-mono text-xs tabular-nums text-white/90">
                <span>{formatTime(currentTime)}</span>
                <span className="mx-1 text-white/50">/</span>
                <span className="text-white/70">{formatTime(duration)}</span>
              </div>
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5">
              <button
                onClick={() => onAutoplayChange(!autoplay)}
                title={`Autoplay next is ${autoplay ? 'ON' : 'OFF'}`}
                className="hidden items-center gap-1.5 rounded-full px-2 py-1 text-[11px] font-medium transition-colors hover:bg-white/15 sm:flex"
              >
                <span
                  className={`relative inline-flex h-3.5 w-7 items-center rounded-full transition-colors ${
                    autoplay ? 'bg-white/90' : 'bg-white/30'
                  }`}
                >
                  <span
                    className={`inline-flex h-4 w-4 transform items-center justify-center rounded-full shadow transition-transform ${
                      autoplay ? 'translate-x-3.5 bg-[#ff0033]' : '-translate-x-0.5 bg-zinc-700'
                    }`}
                  >
                    {autoplay ? (
                      <Play className="h-2 w-2 fill-white text-white" />
                    ) : (
                      <Pause className="h-2 w-2 fill-white text-white" />
                    )}
                  </span>
                </span>
              </button>

              {subtitleTracks.length > 0 && (
                <div className="relative">
                  <button
                    onClick={() => {
                      setShowSubMenu((v) => !v);
                      setShowSpeedMenu(false);
                    }}
                    title="Subtitles / Captions (C)"
                    className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/15 ${
                      activeSubId ? 'text-[#ff4d6d]' : 'text-white'
                    }`}
                  >
                    <Subtitles className="h-4 w-4" />
                  </button>

                  {showSubMenu && (
                    <div className="absolute right-0 bottom-10 w-44 overflow-hidden rounded-xl border border-white/15 bg-zinc-900/95 py-1 shadow-2xl backdrop-blur-md">
                      <button
                        onClick={() => {
                          setActiveSubId(null);
                          setShowSubMenu(false);
                        }}
                        className="flex w-full items-center justify-between px-3 py-2 text-xs hover:bg-white/10"
                      >
                        <span>Off</span>
                        {activeSubId === null && <Check className="h-3.5 w-3.5 text-[#ff0033]" />}
                      </button>
                      {subtitleTracks.map((sub) => (
                        <button
                          key={sub.id}
                          onClick={() => {
                            setActiveSubId(sub.id);
                            setShowSubMenu(false);
                          }}
                          className="flex w-full items-center justify-between px-3 py-2 text-xs hover:bg-white/10"
                        >
                          <span className="truncate">{sub.label}</span>
                          {activeSubId === sub.id && <Check className="h-3.5 w-3.5 text-[#ff0033]" />}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div className="relative">
                <button
                  onClick={() => {
                    setShowSpeedMenu((v) => !v);
                    setShowSubMenu(false);
                  }}
                  title="Playback Speed (< / >)"
                  className="flex h-8 items-center gap-1 rounded-full px-2 text-xs font-semibold transition-colors hover:bg-white/15"
                >
                  <Settings className="h-3.5 w-3.5" />
                  <span>{playbackRate}x</span>
                </button>

                {showSpeedMenu && (
                  <div className="absolute right-0 bottom-10 w-44 overflow-hidden rounded-xl border border-white/15 bg-zinc-900/95 py-1 shadow-2xl backdrop-blur-md">
                    <div className="border-b border-white/10 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                      Speed
                    </div>
                    {SPEED_OPTIONS.map((rate) => (
                      <button
                        key={rate}
                        onClick={() => {
                          onPlaybackRateChange(rate);
                          setShowSpeedMenu(false);
                        }}
                        className={`flex w-full items-center justify-between px-3 py-1.5 text-xs hover:bg-white/10 ${
                          rate === playbackRate ? 'font-bold text-[#ff4d6d]' : 'text-white'
                        }`}
                      >
                        <span>{rate === 1 ? 'Normal' : `${rate}x`}</span>
                        {rate === playbackRate && <Check className="h-3.5 w-3.5 text-[#ff0033]" />}
                      </button>
                    ))}
                    <div className="my-1 border-t border-white/10" />
                    {onPreservesPitchChange && (
                      <button
                        onClick={() => onPreservesPitchChange(!preservesPitch)}
                        title="Turning this off eliminates WSOLA audio buffer drift at 2x–3x"
                        className="flex w-full items-center justify-between px-3 py-1.5 text-[11px] text-zinc-200 hover:bg-white/10"
                      >
                        <span>Preserve Pitch</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                            preservesPitch
                              ? 'bg-emerald-500/20 text-emerald-400'
                              : 'bg-amber-500/20 text-amber-400'
                          }`}
                        >
                          {preservesPitch ? 'ON' : 'OFF'}
                        </span>
                      </button>
                    )}
                    <button
                      onClick={() => {
                        resyncAV(false);
                        setShowSpeedMenu(false);
                      }}
                      className="flex w-full items-center justify-between px-3 py-1.5 text-[11px] text-zinc-200 hover:bg-white/10"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <RefreshCw className="h-3 w-3 text-[#ff4d6d]" />
                        Re-sync A/V
                      </span>
                      <kbd className="rounded bg-white/10 px-1 font-mono text-[9px] text-zinc-300">S</kbd>
                    </button>
                  </div>
                )}
              </div>

              {document.pictureInPictureEnabled && (
                <button
                  onClick={togglePiP}
                  title="Picture-in-Picture"
                  className="hidden h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/15 sm:flex"
                >
                  <PictureInPicture2 className="h-4 w-4" />
                </button>
              )}

              {!isFullscreen && (
                <button
                  onClick={() => onTheaterModeChange(!theaterMode)}
                  title="Theater Mode (T)"
                  className={`hidden h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/15 lg:flex ${
                    theaterMode ? 'text-[#ff4d6d]' : ''
                  }`}
                >
                  <RectangleHorizontal className="h-4 w-4" />
                </button>
              )}

              <button
                onClick={toggleFullscreen}
                title="Fullscreen (F)"
                className="flex h-8 w-8 items-center justify-center rounded-full transition-colors hover:bg-white/15"
              >
                {isFullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
