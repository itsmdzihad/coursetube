import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import type { AppSettings, Course, CourseSummary, VideoProgress } from './types';
import { Navbar } from './components/Navbar';
import { Dashboard } from './components/Dashboard';
import { AddCourseModal } from './components/AddCourseModal';
import { CoursePlayerView } from './components/CoursePlayerView';
import { Loader2 } from 'lucide-react';

const DEFAULT_SETTINGS: AppSettings = {
  playbackRate: 1,
  volume: 1,
  muted: false,
  autoplay: true,
  theaterMode: false,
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
  const [loadingCourse, setLoadingCourse] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [showAddModal, setShowAddModal] = useState(false);
  const [rescanning, setRescanning] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  // Apply theme class to <html>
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
        // Always ensure dark mode default if not explicitly light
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

        // Determine which video to start: requested -> last watched -> first unwatched -> first video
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
        if (!targetId) {
          targetId = data.course.firstVideoId;
        }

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

  // Initial load + restore hash route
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
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
    handleSettingsChange({ theme: nextTheme });
  };

  const handleProgressUpdate = useCallback(
    (videoId: string, payload: Partial<VideoProgress>) => {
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

      api.saveProgress(videoId, payload).catch(() => {});
    },
    []
  );

  const handleDurationsProbed = useCallback((durations: Record<string, number>) => {
    setCourseProgress((prev) => {
      const next = { ...prev };
      for (const [vid, dur] of Object.entries(durations)) {
        next[vid] = { ...(next[vid] || {}), duration: dur };
      }
      return next;
    });
  }, []);

  const handleRescanCourse = async (courseId: string) => {
    setRescanning(true);
    try {
      const res = await api.rescanCourse(courseId);
      setCourses((prev) => prev.map((c) => (c.id === courseId ? res.summary : c)));
      if (activeCourse?.id === courseId) {
        setActiveCourse(res.course);
        setCourseProgress(res.progress);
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
      notify('Course renamed');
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

  const handleCourseAdded = (summary: CourseSummary) => {
    setCourses((prev) => {
      const exists = prev.some((c) => c.id === summary.id);
      return exists ? prev.map((c) => (c.id === summary.id ? summary : c)) : [summary, ...prev];
    });
    notify(`Added "${summary.title}" (${summary.videoCount} videos)`);
    openCourse(summary.id);
  };

  return (
    <div className="min-h-screen" style={{ backgroundColor: 'var(--bg-app)', color: 'var(--text-primary)' }}>
      <Navbar
        theme={settings.theme}
        onToggleTheme={handleToggleTheme}
        onAddCourse={() => setShowAddModal(true)}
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
          onSelectVideo={handleSelectVideo}
          onProgressUpdate={handleProgressUpdate}
          onSettingsChange={handleSettingsChange}
          onBulkProgress={handleBulkProgress}
          onDurationsProbed={handleDurationsProbed}
        />
      ) : (
        <Dashboard
          courses={courses}
          searchQuery={searchQuery}
          loading={loadingCourses}
          onAddCourse={() => setShowAddModal(true)}
          onOpenCourse={openCourse}
          onRescanCourse={handleRescanCourse}
          onDeleteCourse={handleDeleteCourse}
          onRenameCourse={handleRenameCourse}
        />
      )}

      <AddCourseModal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        onAdded={handleCourseAdded}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full border border-white/15 bg-zinc-900/95 px-5 py-2.5 text-xs font-medium text-white shadow-2xl backdrop-blur-md">
          {toast}
        </div>
      )}
    </div>
  );
}

export default App;
