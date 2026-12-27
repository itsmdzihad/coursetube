import React, { useState } from 'react';
import {
  Play,
  FolderPlus,
  CheckCircle2,
  Film,
  FolderTree,
  Paperclip,
  Clock,
  MoreVertical,
  RefreshCw,
  Trash2,
  Pencil,
  BookOpen,
  Sparkles,
} from 'lucide-react';
import { api } from '../api';
import type { CourseSummary } from '../types';
import {
  formatBytes,
  formatDurationHuman,
  formatRelativeTime,
  formatTime,
  getCourseGradient,
} from '../utils';

interface DashboardProps {
  courses: CourseSummary[];
  searchQuery: string;
  loading: boolean;
  onAddCourse: () => void;
  onOpenCourse: (courseId: string, videoId?: string) => void;
  onRescanCourse: (courseId: string) => Promise<void>;
  onDeleteCourse: (courseId: string) => Promise<void>;
  onRenameCourse: (courseId: string, newTitle: string) => Promise<void>;
}

const CourseCover: React.FC<{ course: CourseSummary }> = ({ course }) => {
  const [imgFailed, setImgFailed] = useState(false);

  if (!imgFailed) {
    return (
      <img
        src={api.coverUrl(course.id)}
        alt={course.title}
        onError={() => setImgFailed(true)}
        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        loading="lazy"
      />
    );
  }

  return (
    <div
      className={`flex h-full w-full flex-col items-center justify-center bg-gradient-to-br p-5 text-center ${getCourseGradient(
        course.id
      )}`}
    >
      <BookOpen className="mb-2 h-10 w-10 text-white/80" />
      <span className="line-clamp-2 text-base font-bold text-white drop-shadow">
        {course.title}
      </span>
    </div>
  );
};

export const Dashboard: React.FC<DashboardProps> = ({
  courses,
  searchQuery,
  loading,
  onAddCourse,
  onOpenCourse,
  onRescanCourse,
  onDeleteCourse,
  onRenameCourse,
}) => {
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const filtered = courses.filter((c) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return c.title.toLowerCase().includes(q) || c.rootPath.toLowerCase().includes(q);
  });

  const totalVideos = courses.reduce((sum, c) => sum + c.videoCount, 0);
  const totalWatched = courses.reduce((sum, c) => sum + c.watchedCount, 0);
  const overallPct = totalVideos > 0 ? Math.round((totalWatched / totalVideos) * 100) : 0;

  // Most recently watched video across all courses for "Continue Watching"
  const continueCourse = courses
    .filter((c) => c.lastWatched)
    .sort((a, b) =>
      (b.lastWatched!.updatedAt || '').localeCompare(a.lastWatched!.updatedAt || '')
    )[0];

  const handleRenameSubmit = async (courseId: string) => {
    if (!renameValue.trim()) {
      setRenamingId(null);
      return;
    }
    await onRenameCourse(courseId, renameValue.trim());
    setRenamingId(null);
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-[1600px] px-5 py-8">
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="animate-pulse overflow-hidden rounded-2xl border"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="aspect-video w-full bg-[var(--bg-elevated)]" />
              <div className="space-y-2.5 p-4">
                <div className="h-4 w-3/4 rounded bg-[var(--bg-elevated)]" />
                <div className="h-3 w-1/2 rounded bg-[var(--bg-elevated)]" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6"
      onClick={() => menuOpenId && setMenuOpenId(null)}
    >
      {courses.length === 0 ? (
        <div className="flex min-h-[72vh] flex-col items-center justify-center text-center">
          <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-3xl bg-[#ff0033]/12 text-[#ff0033] ring-1 ring-[#ff0033]/25">
            <Sparkles className="h-10 w-10" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            তোমার লোকাল কোর্সগুলো YouTube-এর মতো দেখো
          </h1>
          <p className="mt-2.5 max-w-lg text-sm leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            Select any downloaded course folder (like <span className="font-semibold text-[var(--text-primary)]">AI Engineering</span>) — all nested modules, parallel video folders, subtitles, and resource folders will be organized into a clean YouTube-style library with auto-resume and watched tracking.
          </p>
          <button
            onClick={onAddCourse}
            className="mt-7 flex items-center gap-2 rounded-full bg-[#ff0033] px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-[#ff0033]/25 transition-all hover:bg-[#e6002e] active:scale-[0.98]"
          >
            <FolderPlus className="h-4 w-4" />
            Add Your First Course Folder
          </button>

          <div className="mt-10 grid max-w-2xl grid-cols-1 gap-3 text-left sm:grid-cols-3">
            {[
              { icon: Play, title: 'YouTube Controls', desc: '2x speed, Next/Prev, shortcuts, PiP, theater & subtitles.' },
              { icon: Clock, title: 'Auto-Resume', desc: 'Close anytime — resumes from the exact second you paused.' },
              { icon: CheckCircle2, title: 'Watched & Resources', desc: 'Color-marked completed lessons & organized module files.' },
            ].map((item) => (
              <div
                key={item.title}
                className="rounded-xl border p-4"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <item.icon className="mb-2 h-4 w-4 text-[#ff0033]" />
                <h3 className="text-xs font-semibold">{item.title}</h3>
                <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  {item.desc}
                </p>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>
          {/* Continue Watching Hero Banner */}
          {continueCourse && continueCourse.lastWatched && !searchQuery && (
            <div
              className="group mb-7 overflow-hidden rounded-2xl border transition-colors hover:border-[var(--border-strong)]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              <div className="flex flex-col md:flex-row">
                <button
                  onClick={() =>
                    onOpenCourse(continueCourse.id, continueCourse.lastWatched!.videoId)
                  }
                  className="relative aspect-video w-full shrink-0 overflow-hidden bg-black md:w-80 lg:w-96"
                >
                  <img
                    src={api.thumbnailUrl(continueCourse.id, continueCourse.lastWatched.videoId)}
                    alt={continueCourse.lastWatched.videoTitle}
                    onError={(e) => {
                      (e.currentTarget as HTMLImageElement).style.display = 'none';
                    }}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                  />
                  <div className="absolute inset-0 flex items-center justify-center bg-black/35 transition-colors group-hover:bg-black/20">
                    <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[#ff0033] text-white shadow-xl transition-transform group-hover:scale-110">
                      <Play className="ml-0.5 h-6 w-6 fill-white" />
                    </span>
                  </div>
                  {/* Progress bar */}
                  {continueCourse.lastWatched.duration > 0 && (
                    <div className="absolute inset-x-0 bottom-0 h-1.5 bg-white/25">
                      <div
                        className="h-full bg-[#ff0033]"
                        style={{
                          width: `${Math.min(
                            100,
                            Math.round(
                              (continueCourse.lastWatched.currentTime /
                                continueCourse.lastWatched.duration) *
                                100
                            )
                          )}%`,
                        }}
                      />
                    </div>
                  )}
                </button>

                <div className="flex flex-1 flex-col justify-center p-5 sm:p-6">
                  <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs font-medium">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#ff0033]/15 px-2.5 py-0.5 text-[#ff0033]">
                      <Play className="h-3 w-3 fill-current" />
                      Continue Watching
                    </span>
                    <span style={{ color: 'var(--text-muted)' }}>
                      {formatRelativeTime(continueCourse.lastWatched.updatedAt)}
                    </span>
                  </div>
                  <h2 className="text-lg font-bold tracking-tight sm:text-xl">
                    {continueCourse.lastWatched.videoTitle}
                  </h2>
                  <p className="mt-1 text-xs sm:text-sm" style={{ color: 'var(--text-secondary)' }}>
                    {continueCourse.title} • {continueCourse.lastWatched.sectionTitle}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center gap-3">
                    <button
                      onClick={() =>
                        onOpenCourse(continueCourse.id, continueCourse.lastWatched!.videoId)
                      }
                      className="flex items-center gap-2 rounded-full bg-[#ff0033] px-5 py-2 text-xs font-semibold text-white transition-all hover:bg-[#e6002e] sm:text-sm"
                    >
                      <Play className="h-4 w-4 fill-white" />
                      Resume at {formatTime(continueCourse.lastWatched.currentTime)}
                    </button>
                    <button
                      onClick={() => onOpenCourse(continueCourse.id)}
                      className="rounded-full border px-4 py-2 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ borderColor: 'var(--border-strong)' }}
                    >
                      View Course ({continueCourse.watchedCount}/{continueCourse.videoCount})
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Library Header & Stats */}
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">My Courses</h1>
              <p className="mt-0.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
                {courses.length} course{courses.length !== 1 ? 's' : ''} • {totalWatched}/{totalVideos} videos watched ({overallPct}%)
              </p>
            </div>
            <div className="flex items-center gap-3">
              <div className="hidden h-2 w-36 overflow-hidden rounded-full sm:block" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                  style={{ width: `${overallPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Course Grid */}
          {filtered.length === 0 ? (
            <div className="rounded-2xl border py-16 text-center" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-surface)' }}>
              <p className="text-sm font-medium">No courses match &ldquo;{searchQuery}&rdquo;</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {filtered.map((course) => {
                const isComplete = course.videoCount > 0 && course.watchedCount === course.videoCount;
                return (
                  <div
                    key={course.id}
                    className={`group relative flex flex-col overflow-hidden rounded-2xl border transition-all duration-200 hover:-translate-y-0.5 hover:shadow-xl ${
                      isComplete ? 'border-emerald-500/40' : ''
                    }`}
                    style={{
                      backgroundColor: 'var(--bg-surface)',
                      borderColor: isComplete ? undefined : 'var(--border-subtle)',
                    }}
                  >
                    {/* Thumbnail */}
                    <button
                      onClick={() =>
                        onOpenCourse(course.id, course.lastWatched?.videoId || undefined)
                      }
                      className="relative aspect-video w-full overflow-hidden bg-black text-left"
                    >
                      <CourseCover course={course} />

                      {/* Hover play button */}
                      <div className="absolute inset-0 flex items-center justify-center bg-black/0 transition-colors duration-200 group-hover:bg-black/40">
                        <span className="flex h-12 w-12 scale-90 items-center justify-center rounded-full bg-[#ff0033] text-white opacity-0 shadow-lg transition-all duration-200 group-hover:scale-100 group-hover:opacity-100">
                          <Play className="ml-0.5 h-5 w-5 fill-white" />
                        </span>
                      </div>

                      {/* Badges */}
                      <div className="absolute right-2.5 bottom-2.5 flex items-center gap-1.5">
                        {isComplete && (
                          <span className="flex items-center gap-1 rounded-md bg-emerald-600/95 px-1.5 py-0.5 text-[11px] font-semibold text-white shadow">
                            <CheckCircle2 className="h-3 w-3" /> Done
                          </span>
                        )}
                        <span className="rounded-md bg-black/80 px-1.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-sm">
                          {course.videoCount} videos
                        </span>
                      </div>

                      {/* Bottom YouTube-style completion progress bar */}
                      <div className="absolute inset-x-0 bottom-0 h-1 bg-white/20">
                        <div
                          className={`h-full transition-all duration-500 ${
                            isComplete ? 'bg-emerald-500' : 'bg-[#ff0033]'
                          }`}
                          style={{ width: `${course.completionPct}%` }}
                        />
                      </div>
                    </button>

                    {/* Body */}
                    <div className="flex flex-1 flex-col p-4">
                      <div className="flex items-start justify-between gap-2">
                        {renamingId === course.id ? (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              handleRenameSubmit(course.id);
                            }}
                            className="flex flex-1 gap-1"
                          >
                            <input
                              autoFocus
                              value={renameValue}
                              onChange={(e) => setRenameValue(e.target.value)}
                              onBlur={() => handleRenameSubmit(course.id)}
                              className="h-7 flex-1 rounded border px-2 text-sm font-semibold outline-none focus:border-[#ff0033]"
                              style={{
                                backgroundColor: 'var(--bg-elevated)',
                                borderColor: 'var(--border-strong)',
                              }}
                            />
                          </form>
                        ) : (
                          <button
                            onClick={() =>
                              onOpenCourse(course.id, course.lastWatched?.videoId || undefined)
                            }
                            className="line-clamp-2 flex-1 text-left text-[15px] font-bold leading-snug transition-colors hover:text-[#ff0033]"
                          >
                            {course.title}
                          </button>
                        )}

                        <div className="relative">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenuOpenId(menuOpenId === course.id ? null : course.id);
                            }}
                            className="flex h-7 w-7 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)]"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>

                          {menuOpenId === course.id && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="absolute right-0 z-20 mt-1 w-44 overflow-hidden rounded-xl border py-1 shadow-xl"
                              style={{
                                backgroundColor: 'var(--bg-elevated)',
                                borderColor: 'var(--border-strong)',
                              }}
                            >
                              <button
                                onClick={() => {
                                  setMenuOpenId(null);
                                  onRescanCourse(course.id);
                                }}
                                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-[var(--bg-hover)]"
                              >
                                <RefreshCw className="h-3.5 w-3.5" /> Rescan Folder
                              </button>
                              <button
                                onClick={() => {
                                  setMenuOpenId(null);
                                  setRenameValue(course.title);
                                  setRenamingId(course.id);
                                }}
                                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs hover:bg-[var(--bg-hover)]"
                              >
                                <Pencil className="h-3.5 w-3.5" /> Rename Course
                              </button>
                              <div className="my-1 border-t" style={{ borderColor: 'var(--border-subtle)' }} />
                              <button
                                onClick={() => {
                                  setMenuOpenId(null);
                                  onDeleteCourse(course.id);
                                }}
                                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-xs text-red-400 hover:bg-red-500/10"
                              >
                                <Trash2 className="h-3.5 w-3.5" /> Remove from Library
                              </button>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Meta stats */}
                      <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                        <span className="inline-flex items-center gap-1">
                          <FolderTree className="h-3 w-3" /> {course.sectionCount} modules
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Paperclip className="h-3 w-3" /> {course.resourceCount} resources
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Film className="h-3 w-3" /> {formatBytes(course.totalSize)}
                        </span>
                        {course.totalDuration > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" /> {formatDurationHuman(course.totalDuration)}
                          </span>
                        )}
                      </div>

                      {/* Progress footer */}
                      <div className="mt-auto pt-3.5">
                        <div className="mb-1 flex items-center justify-between text-[11px] font-medium">
                          <span
                            className={isComplete ? 'text-emerald-400' : ''}
                            style={!isComplete ? { color: 'var(--text-secondary)' } : undefined}
                          >
                            {course.watchedCount} / {course.videoCount} watched
                          </span>
                          <span className={isComplete ? 'text-emerald-400' : 'text-[#ff0033]'}>
                            {course.completionPct}%
                          </span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                          <div
                            className={`h-full rounded-full transition-all duration-500 ${
                              isComplete ? 'bg-emerald-500' : 'bg-[#ff0033]'
                            }`}
                            style={{ width: `${course.completionPct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}

              {/* Add Course Tile */}
              <button
                onClick={onAddCourse}
                className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-6 transition-all hover:border-[#ff0033] hover:bg-[#ff0033]/5"
                style={{
                  borderColor: 'var(--border-strong)',
                  color: 'var(--text-secondary)',
                }}
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-full" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                  <FolderPlus className="h-6 w-6 text-[#ff0033]" />
                </div>
                <div className="text-center">
                  <p className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    Add Another Course
                  </p>
                  <p className="mt-0.5 text-xs">Select a local folder</p>
                </div>
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
