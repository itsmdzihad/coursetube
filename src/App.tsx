import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { supportsDirectoryPicker } from './browserMode';
import type { AppSettings, Course, CourseSummary, VideoProgress } from './types';
import { Dialog } from './components/Dialog';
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
  const pendingProgress = useRef(Promise.resolve());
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
        window.scrollTo(0, 0);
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
    if (!loadingCourses) return;
    // The player's cleanup queues its final position before this effect runs.
    // Reading IndexedDB in the navigation handler would miss that write.
    let cancelled = false;
    pendingProgress.current.then(async () => {
      if (cancelled) return;
      await loadCourses();
      if (cancelled) return;
      const route = parseHashRoute();
      if (route.courseId) {
        openCourse(route.courseId, route.videoId || undefined);
      }
    });
    return () => { cancelled = true; };
  }, [loadingCourses, loadCourses, openCourse]);

  useEffect(() => {
    const onHashChange = () => {
      const route = parseHashRoute();
      if (!route.courseId) {
        setActiveCourse(null);
        setActiveVideoId(null);
        setSearchQuery('');
        setLoadingCourses(true);
      } else {
        openCourse(route.courseId, route.videoId || undefined);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [openCourse]);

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
    setLoadingCourses(true);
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
      // Each save merges a partial record. Serialize reads/writes so a late
      // playback update cannot overwrite a note or a watched toggle.
      pendingProgress.current = pendingProgress.current
        .then(() => api.saveProgress(videoId, payload))
        .then(() => {}, () => notify('Could not save progress in this browser.'));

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
    [notify]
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
    <div className="app-frame">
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
        empty={!activeCourse && !courses.length}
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
      ) : activeCourse ? (
        <CoursePlayerView
          course={activeCourse}
          progress={courseProgress}
          settings={settings}
          activeVideoId={activeVideoId || ''}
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
        <Dialog title="Course name" onClose={() => setPendingCourse(null)}>
          <form onSubmit={handleConfirmPendingCourse}>
            <p className="dialog-copy">
              Found {pendingCourse.videoCount} {pendingCourse.videoCount === 1 ? 'video' : 'videos'} and {pendingCourse.resourceCount} {pendingCourse.resourceCount === 1 ? 'resource' : 'resources'}. Choose how this folder appears in your library.
            </p>
            <input
              className="text-field" aria-label="Course name" value={pendingName}
              onChange={(e) => setPendingName(e.target.value)} placeholder={pendingCourse.title}
            />
            <div className="dialog-actions">
              <button type="button" className="pill" onClick={() => {
                setPendingCourse(null);
                openCourse(pendingCourse.id);
              }}>
                Skip
              </button>
              <button type="submit" className="pill primary">{pendingCourse.videoCount ? 'Save & play' : 'Open course'}</button>
            </div>
          </form>
        </Dialog>
      )}

      {toast && <div role="status" className="toast glass">{toast}</div>}
    </div>
  );
}

export default App;
