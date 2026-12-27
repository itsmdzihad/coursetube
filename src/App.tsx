import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { supportsDirectoryPicker } from './browserMode';
import type { AppSettings, Course, CourseSummary, VideoProgress } from './types';
import { Navbar } from './components/Navbar';
import { Dashboard } from './components/Dashboard';
import { CoursePlayerView } from './components/CoursePlayerView';
import { Loader2 } from 'lucide-react';

const DEFAULT_SETTINGS: AppSettings = {
  playbackRate: 1,
  volume: 1,
  muted: false,
  autoplay: true,
  theaterMode: false,
  preservesPitch: true,
  theme: 'dark',
  sortMode: 'natural',
};

function parseHashRoute(): { courseId: string | null; videoId: string | null } {
  const hash = window.location.hash.replace(/^#\/?/, '');
  if (!hash) return { courseId: null, videoId: null };
  const parts = hash.split('/').filter(Boolean);
  if (parts[0] === 'course' && parts[1]) {
    return {
      courseId: decodeURIComponent(parts[1]),
      videoId: parts[2] ? decodeURIComponent(parts[2]) : null,
    };
  }
  return { courseId: null, videoId: null };
}

export function App() {
  const [courses, setCourses] = useState<CourseSummary[]>([]);
  const [loadingCourses, setLoadingCourses] = useState(true);
  const [settings, setSettings] = useState<AppSettings>(() => {
    const savedTheme = localStorage.getItem('coursetube-theme') === 'light' ? 'light' : 'dark';
    return { ...DEFAULT_SETTINGS, theme: savedTheme };
  });

  const [activeCourse, setActiveCourse] = useState<Course | null>(null);
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null);
  const [courseProgress, setCourseProgress] = useState<Record<string, VideoProgress>>({});
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [loadingCourse, setLoadingCourse] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [rescanning, setRescanning] = useState(false);
  const [pendingCourse, setPendingCourse] = useState<{ id: string; title: string; videoCount: number; resourceCount: number } | null>(null);
  const [pendingName, setPendingName] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  useEffect(() => {
    document.documentElement.classList.remove('dark', 'light');
    document.documentElement.classList.add(settings.theme);
    localStorage.setItem('coursetube-theme', settings.theme);
  }, [settings.theme]);

  const loadCourses = useCallback(async () => {
    try {
      const data = await api.getCourses();
      setCourses(data.courses);
      setSettings((prev) => ({
        ...prev,
        ...data.settings,
        theme: data.settings?.theme === 'light' ? 'light' : 'dark',
      }));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to load library');
    } finally {
      setLoadingCourses(false);
    }
  }, [notify]);

  const openCourse = useCallback(
    async (courseId: string, requestedVideoId?: string) => {
      setLoadingCourse(true);
      setSearchQuery('');
      try {
        const data = await api.getCourse(courseId);
        setActiveCourse(data.course);
        setCourseProgress(data.progress || {});
        setNeedsReconnect(Boolean(data.needsReconnect));

        let targetId = requestedVideoId || null;
        if (targetId) {
          const exists = data.course.sections.some((s) =>
            s.videos.some((v) => v.id === targetId)
          );
          if (!exists) targetId = null;
        }
        if (!targetId && data.summary.lastWatched?.videoId) {
          targetId = data.summary.lastWatched.videoId;
        }
        if (!targetId) {
          for (const s of data.course.sections) {
            const unwatched = s.videos.find((v) => !data.progress[v.id]?.completed);
            if (unwatched) {
              targetId = unwatched.id;
              break;
            }
          }
        }
        if (!targetId) targetId = data.course.firstVideoId;

        setActiveVideoId(targetId);
        const hash = targetId
          ? `#/course/${encodeURIComponent(courseId)}/${encodeURIComponent(targetId)}`
          : `#/course/${encodeURIComponent(courseId)}`;
        if (window.location.hash !== hash) {
          window.history.pushState(null, '', hash);
        }
      } catch (err) {
        notify(err instanceof Error ? err.message : 'Could not open course');
        setActiveCourse(null);
        setActiveVideoId(null);
      } finally {
        setLoadingCourse(false);
      }
    },
    [notify]
  );

  useEffect(() => {
    loadCourses().then(() => {
      const route = parseHashRoute();
      if (route.courseId) {
        openCourse(route.courseId, route.videoId || undefined);
      }
    });

    const onHashChange = () => {
      const route = parseHashRoute();
      if (!route.courseId) {
        setActiveCourse(null);
        setActiveVideoId(null);
        loadCourses();
      } else {
        openCourse(route.courseId, route.videoId || undefined);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [loadCourses, openCourse]);

  // Native OS folder picker (instant, zero custom browser modal!)
  const handleAddCourse = async () => {
    if (supportsDirectoryPicker()) {
      try {
        const res = await api.pickCourseFolder();
        setCourses((prev) => {
          const exists = prev.some((c) => c.id === res.summary.id);
          return exists
            ? prev.map((c) => (c.id === res.summary.id ? res.summary : c))
            : [res.summary, ...prev];
        });
        setPendingName(res.summary.title);
        setPendingCourse({
          id: res.summary.id,
          title: res.summary.title,
          videoCount: res.summary.videoCount,
          resourceCount: res.summary.resourceCount,
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        notify(err instanceof Error ? err.message : 'Could not open folder');
      }
    } else {
      fileInputRef.current?.click();
    }
  };

  const handleFallbackFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const res = await api.addCourseFromFiles(files);
      setCourses((prev) => {
        const exists = prev.some((c) => c.id === res.summary.id);
        return exists
          ? prev.map((c) => (c.id === res.summary.id ? res.summary : c))
          : [res.summary, ...prev];
      });
      setPendingName(res.summary.title);
      setPendingCourse({
        id: res.summary.id,
        title: res.summary.title,
        videoCount: res.summary.videoCount,
        resourceCount: res.summary.resourceCount,
      });
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not scan folder');
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmPendingCourse = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!pendingCourse) return;
    const trimmed = pendingName.trim();
    const targetId = pendingCourse.id;
    setPendingCourse(null);
    if (trimmed && trimmed !== pendingCourse.title) {
      await handleRenameCourse(targetId, trimmed);
    } else {
      notify(`Added "${pendingCourse.title}" (${pendingCourse.videoCount} videos)`);
    }
    openCourse(targetId);
  };

  const handleReconnect = async () => {
    if (!activeCourse) return;
    const hasHandle = await api.hasSavedHandle(activeCourse.id);
    if (hasHandle) {
      const ok = await api.reconnectCourse(activeCourse.id);
      if (ok) {
        setNeedsReconnect(false);
        notify('Folder reconnected!');
      } else {
        notify('Permission denied — please allow folder access.');
      }
    } else {
      // Browser without persistent handle: re-pick the folder
      handleAddCourse();
    }
  };

  const handleGoHome = () => {
    setActiveCourse(null);
    setActiveVideoId(null);
    setSearchQuery('');
    window.history.pushState(null, '', '#/');
    loadCourses();
  };

  const handleSelectVideo = useCallback(
    (videoId: string) => {
      if (!activeCourse) return;
      setActiveVideoId(videoId);
      const hash = `#/course/${encodeURIComponent(activeCourse.id)}/${encodeURIComponent(videoId)}`;
      window.history.replaceState(null, '', hash);
    },
    [activeCourse]
  );

  const handleSettingsChange = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    api.saveSettings(patch).catch(() => {});
  }, []);

  const handleToggleTheme = () => {
    handleSettingsChange({ theme: settings.theme === 'dark' ? 'light' : 'dark' });
  };

  const handleProgressUpdate = useCallback(
    (videoId: string, payload: Partial<VideoProgress>, immediate = false) => {
      // Save persistently to IndexedDB right away
      api.saveProgress(videoId, payload).catch(() => {});

      // Avoid re-rendering the entire 200+ video sidebar every 4s during active playback
      // unless it's an immediate action (pause, seek, toggle watched, notes) or crosses completion
      if (!immediate) {
        setCourseProgress((prev) => {
          const current = prev[videoId] || {};
          const mergedDuration = payload.duration ?? current.duration;
          const mergedTime = payload.currentTime ?? current.currentTime;
          const crossedComplete =
            !current.completed &&
            typeof mergedTime === 'number' &&
            typeof mergedDuration === 'number' &&
            mergedDuration > 0 &&
            mergedTime / mergedDuration >= 0.9;
          const needsDurationInit = Boolean(payload.duration && !current.duration);
          if (!crossedComplete && !needsDurationInit) return prev;
          return {
            ...prev,
            [videoId]: {
              ...current,
              ...payload,
              completed: crossedComplete ? true : current.completed,
              updatedAt: new Date().toISOString(),
            },
          };
        });
        return;
      }

      setCourseProgress((prev) => {
        const current = prev[videoId] || {};
        const next: VideoProgress = {
          ...current,
          ...payload,
          updatedAt: new Date().toISOString(),
        };
        if (
          payload.completed === undefined &&
          typeof next.currentTime === 'number' &&
          typeof next.duration === 'number' &&
          next.duration > 0 &&
          next.currentTime / next.duration >= 0.9
        ) {
          next.completed = true;
        }
        return { ...prev, [videoId]: next };
      });
    },
    []
  );

  const handleRescanCourse = async (courseId: string) => {
    setRescanning(true);
    try {
      const res = await api.rescanCourse(courseId);
      setCourses((prev) => prev.map((c) => (c.id === courseId ? res.summary : c)));
      if (activeCourse?.id === courseId) {
        setActiveCourse(res.course);
        setCourseProgress(res.progress);
        setNeedsReconnect(false);
      }
      notify(`Rescanned: ${res.summary.videoCount} videos, ${res.summary.resourceCount} resources`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Rescan failed');
    } finally {
      setRescanning(false);
    }
  };

  const handleDeleteCourse = async (courseId: string) => {
    try {
      await api.deleteCourse(courseId);
      setCourses((prev) => prev.filter((c) => c.id !== courseId));
      notify('Course removed from library (local files untouched)');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleRenameCourse = async (courseId: string, newTitle: string) => {
    try {
      const res = await api.renameCourse(courseId, newTitle);
      setCourses((prev) => prev.map((c) => (c.id === courseId ? res.summary : c)));
      if (activeCourse?.id === courseId) {
        setActiveCourse({ ...activeCourse, title: newTitle, customTitle: newTitle });
      }
      notify(`Renamed to "${newTitle}"`);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Rename failed');
    }
  };

  const handleBulkProgress = async (action: 'mark_all_watched' | 'reset_all') => {
    if (!activeCourse) return;
    try {
      const res = await api.bulkProgress(activeCourse.id, action);
      setCourseProgress(res.progress);
      setCourses((prev) => prev.map((c) => (c.id === activeCourse.id ? res.summary : c)));
      notify(action === 'mark_all_watched' ? 'All videos marked watched' : 'Course progress reset');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed');
    }
  };

  return (
    <div className="min-h-screen" style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}>
      {/* Hidden native folder picker fallback for Firefox/Safari */}
      <input
        ref={fileInputRef}
        type="file"
        webkitdirectory=""
        multiple
        className="hidden"
        onChange={handleFallbackFilesSelected}
      />

      <Navbar
        theme={settings.theme}
        onToggleTheme={handleToggleTheme}
        onAddCourse={handleAddCourse}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        activeCourseTitle={activeCourse?.title || null}
        onGoHome={handleGoHome}
        onRescanCourse={activeCourse ? () => handleRescanCourse(activeCourse.id) : undefined}
        rescanning={rescanning}
      />

      {loadingCourse ? (
        <div className="flex min-h-[70vh] flex-col items-center justify-center gap-3">
          <Loader2 className="h-8 w-8 animate-spin text-[#ff0033]" />
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>
            Loading course...
          </p>
        </div>
      ) : activeCourse && activeVideoId ? (
        <CoursePlayerView
          course={activeCourse}
          progress={courseProgress}
          settings={settings}
          activeVideoId={activeVideoId}
          searchQuery={searchQuery}
          needsReconnect={needsReconnect}
          onReconnect={handleReconnect}
          onSelectVideo={handleSelectVideo}
          onProgressUpdate={handleProgressUpdate}
          onSettingsChange={handleSettingsChange}
          onBulkProgress={handleBulkProgress}
          onRenameCourse={(newTitle) => handleRenameCourse(activeCourse.id, newTitle)}
        />
      ) : (
        <Dashboard
          courses={courses}
          searchQuery={searchQuery}
          loading={loadingCourses}
          onAddCourse={handleAddCourse}
          onOpenCourse={openCourse}
          onRescanCourse={handleRescanCourse}
          onDeleteCourse={handleDeleteCourse}
          onRenameCourse={handleRenameCourse}
        />
      )}

      {pendingCourse && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => handleConfirmPendingCourse()}
        >
          <form
            onSubmit={handleConfirmPendingCourse}
            onClick={(e) => e.stopPropagation()}
            className="animate-modal-in w-full max-w-md rounded-2xl border p-5 shadow-2xl"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
          >
            <h3 className="text-base font-bold">Course Name</h3>
            <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>
              Found {pendingCourse.videoCount} video{pendingCourse.videoCount !== 1 ? 's' : ''} and {pendingCourse.resourceCount} resource{pendingCourse.resourceCount !== 1 ? 's' : ''}. Keep the folder name or enter a custom course name:
            </p>
            <input
              autoFocus
              type="text"
              value={pendingName}
              onChange={(e) => setPendingName(e.target.value)}
              placeholder="e.g. AI Engineering Bootcamp"
              className="mt-4 h-10 w-full rounded-xl border px-3.5 text-sm outline-none focus:border-[#ff0033]"
              style={{
                backgroundColor: 'var(--bg-app)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const id = pendingCourse.id;
                  setPendingCourse(null);
                  openCourse(id);
                }}
                className="h-9 rounded-full px-4 text-xs font-medium hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-secondary)' }}
              >
                Skip
              </button>
              <button
                type="submit"
                className="h-9 rounded-full bg-[#ff0033] px-5 text-xs font-semibold text-white hover:bg-[#e6002e]"
              >
                Save &amp; Start Watching
              </button>
            </div>
          </form>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full border border-white/15 bg-zinc-900/95 px-5 py-2.5 text-xs font-medium text-white shadow-2xl backdrop-blur-md">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
