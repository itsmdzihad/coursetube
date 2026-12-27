import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Circle,
  ChevronDown,
  ChevronRight,
  SkipBack,
  SkipForward,
  FileText,
  FileCode2,
  FileImage,
  FileArchive,
  FileSpreadsheet,
  FileAudio,
  File,
  Paperclip,
  Download,
  Eye,
  Keyboard,
  FolderOpen,
  Play,
  MoreHorizontal,
  RotateCcw,
  CheckCheck,
  StickyNote,
  X,
} from 'lucide-react';
import { api } from '../api';
import type {
  AppSettings,
  Course,
  CourseSection,
  ResourceItem,
  VideoItem,
  VideoProgress,
} from '../types';
import { formatBytes, formatTime, getVideoProgressPercent } from '../utils';
import { VideoPlayer } from './VideoPlayer';
import { ResourcePreviewModal } from './ResourcePreviewModal';

interface CoursePlayerViewProps {
  course: Course;
  progress: Record<string, VideoProgress>;
  settings: AppSettings;
  activeVideoId: string;
  searchQuery: string;
  onSelectVideo: (videoId: string) => void;
  onProgressUpdate: (videoId: string, payload: Partial<VideoProgress>, immediate?: boolean) => void;
  onSettingsChange: (patch: Partial<AppSettings>) => void;
  onBulkProgress: (action: 'mark_all_watched' | 'reset_all') => Promise<void>;
  onDurationsProbed: (durations: Record<string, number>) => void;
}

const ResourceIcon: React.FC<{ category: ResourceItem['category'] }> = ({ category }) => {
  switch (category) {
    case 'pdf':
      return <FileText className="h-4 w-4 text-rose-400" />;
    case 'code':
      return <FileCode2 className="h-4 w-4 text-sky-400" />;
    case 'image':
      return <FileImage className="h-4 w-4 text-purple-400" />;
    case 'archive':
      return <FileArchive className="h-4 w-4 text-amber-400" />;
    case 'spreadsheet':
      return <FileSpreadsheet className="h-4 w-4 text-emerald-400" />;
    case 'audio':
      return <FileAudio className="h-4 w-4 text-cyan-400" />;
    case 'text':
    case 'doc':
    case 'slides':
    case 'html':
      return <FileText className="h-4 w-4 text-blue-400" />;
    default:
      return <File className="h-4 w-4 text-zinc-400" />;
  }
};

export const CoursePlayerView: React.FC<CoursePlayerViewProps> = ({
  course,
  progress,
  settings,
  activeVideoId,
  searchQuery,
  onSelectVideo,
  onProgressUpdate,
  onSettingsChange,
  onBulkProgress,
  onDurationsProbed,
}) => {
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [filterMode, setFilterMode] = useState<'all' | 'unwatched' | 'watched'>('all');
  const [activeTab, setActiveTab] = useState<'resources' | 'all_resources' | 'notes'>('resources');
  const [previewResource, setPreviewResource] = useState<ResourceItem | null>(null);
  const [showBulkMenu, setShowBulkMenu] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [noteSavedFlag, setNoteSavedFlag] = useState(false);

  const flatVideos = useMemo(() => {
    const list: VideoItem[] = [];
    for (const sec of course.sections) {
      for (const v of sec.videos) list.push(v);
    }
    return list;
  }, [course.sections]);

  const activeIndex = flatVideos.findIndex((v) => v.id === activeVideoId);
  const activeVideo = activeIndex >= 0 ? flatVideos[activeIndex] : flatVideos[0] || null;
  const prevVideo = activeIndex > 0 ? flatVideos[activeIndex - 1] : null;
  const nextVideo = activeIndex >= 0 && activeIndex < flatVideos.length - 1 ? flatVideos[activeIndex + 1] : null;

  const activeSection: CourseSection | null = useMemo(() => {
    if (!activeVideo) return null;
    return course.sections.find((s) => s.id === activeVideo.sectionId) || null;
  }, [course.sections, activeVideo]);

  const activeProgress = activeVideo ? progress[activeVideo.id] : undefined;
  const isCompleted = Boolean(activeProgress?.completed);

  // Sync note draft when switching videos
  useEffect(() => {
    setNoteText(activeVideo ? progress[activeVideo.id]?.notes || '' : '');
    setNoteSavedFlag(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeVideo?.id]);

  // Auto-expand the section containing the active video (and first few sections on mount)
  useEffect(() => {
    if (!activeVideo) return;
    setExpandedSections((prev) => ({
      ...prev,
      [activeVideo.sectionId]: true,
    }));
  }, [activeVideo]);

  // Background lazy duration probing via ffprobe (batches of 20)
  useEffect(() => {
    const missing = flatVideos
      .filter((v) => !progress[v.id]?.duration)
      .map((v) => v.id)
      .slice(0, 20);
    if (missing.length === 0) return;

    const timer = window.setTimeout(() => {
      api.probeDurations(course.id, missing)
        .then((res) => {
          if (Object.keys(res.durations).length > 0) {
            onDurationsProbed(res.durations);
          }
        })
        .catch(() => {});
    }, 400);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [course.id]);

  const allCourseResources = useMemo(() => {
    const list: Array<{ resource: ResourceItem; sectionTitle: string }> = [];
    for (const sec of course.sections) {
      for (const r of sec.resources) {
        list.push({ resource: r, sectionTitle: sec.title });
      }
    }
    return list;
  }, [course.sections]);

  const currentVideoResources = useMemo(() => {
    if (!activeVideo) return [];
    const directIds = new Set((activeVideo.resources || []).map((r) => r.id));
    const secResources = activeSection?.resources || [];
    // Show matched video resources first, then remaining section resources
    return [
      ...(activeVideo.resources || []),
      ...secResources.filter((r) => !directIds.has(r.id)),
    ];
  }, [activeVideo, activeSection]);

  const watchedCount = flatVideos.filter((v) => progress[v.id]?.completed).length;
  const coursePct = flatVideos.length > 0 ? Math.round((watchedCount / flatVideos.length) * 100) : 0;

  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return course.sections
      .map((sec) => {
        const videos = sec.videos.filter((v) => {
          const done = Boolean(progress[v.id]?.completed);
          if (filterMode === 'watched' && !done) return false;
          if (filterMode === 'unwatched' && done) return false;
          if (!q) return true;
          return (
            v.title.toLowerCase().includes(q) ||
            sec.title.toLowerCase().includes(q)
          );
        });
        const matchingResources = q
          ? sec.resources.filter((r) => r.fileName.toLowerCase().includes(q))
          : sec.resources;
        return { ...sec, videos, matchingResources };
      })
      .filter((sec) => sec.videos.length > 0 || (q && sec.matchingResources.length > 0));
  }, [course.sections, progress, filterMode, searchQuery]);

  const toggleWatched = () => {
    if (!activeVideo) return;
    onProgressUpdate(
      activeVideo.id,
      { completed: !isCompleted },
      true
    );
  };

  const handleSaveNotes = () => {
    if (!activeVideo) return;
    onProgressUpdate(activeVideo.id, { notes: noteText }, true);
    setNoteSavedFlag(true);
    window.setTimeout(() => setNoteSavedFlag(false), 1800);
  };

  if (!activeVideo) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-16 text-center">
        <FolderOpen className="mx-auto mb-3 h-12 w-12 opacity-40" />
        <h2 className="text-lg font-bold">No playable videos in this course</h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>
          Found {course.resourceCount} resource file(s).
        </p>
        {allCourseResources.length > 0 && (
          <div className="mt-6 space-y-2 text-left">
            {allCourseResources.map(({ resource }) => (
              <div
                key={resource.id}
                className="flex items-center justify-between rounded-xl border px-4 py-3"
                style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-subtle)' }}
              >
                <div className="flex items-center gap-3">
                  <ResourceIcon category={resource.category} />
                  <span className="text-sm font-medium">{resource.fileName}</span>
                </div>
                <button
                  onClick={() => setPreviewResource(resource)}
                  className="rounded-lg bg-[#ff0033] px-3 py-1.5 text-xs font-semibold text-white"
                >
                  Open
                </button>
              </div>
            ))}
          </div>
        )}
        <ResourcePreviewModal
          courseId={course.id}
          resource={previewResource}
          onClose={() => setPreviewResource(null)}
        />
      </div>
    );
  }

  return (
    <div
      className={`mx-auto max-w-[1920px] px-3 py-4 sm:px-5 ${
        settings.theaterMode ? '' : 'lg:grid lg:grid-cols-[minmax(0,1fr)_390px] xl:grid-cols-[minmax(0,1fr)_420px]'
      } gap-5`}
      onClick={() => showBulkMenu && setShowBulkMenu(false)}
    >
      {/* MAIN COLUMN: Player + Meta + Resources/Notes */}
      <div className="min-w-0">
        <VideoPlayer
          courseId={course.id}
          video={activeVideo}
          prevVideo={prevVideo}
          nextVideo={nextVideo}
          savedProgress={activeProgress}
          playbackRate={settings.playbackRate}
          volume={settings.volume}
          muted={settings.muted}
          autoplay={settings.autoplay}
          theaterMode={settings.theaterMode}
          onPlaybackRateChange={(rate) => onSettingsChange({ playbackRate: rate })}
          onVolumeChange={(volume, muted) => onSettingsChange({ volume, muted })}
          onAutoplayChange={(autoplay) => onSettingsChange({ autoplay })}
          onTheaterModeChange={(theaterMode) => onSettingsChange({ theaterMode })}
          onProgressUpdate={onProgressUpdate}
          onSelectVideo={onSelectVideo}
        />

        {/* Video Info & Action Bar */}
        <div className="mt-4">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium" style={{ color: 'var(--text-secondary)' }}>
            <span className="inline-flex items-center gap-1 rounded-md px-2 py-0.5" style={{ backgroundColor: 'var(--bg-elevated)' }}>
              <FolderOpen className="h-3 w-3 text-[#ff0033]" />
              {activeVideo.sectionTitle}
            </span>
            <span>•</span>
            <span>
              Lesson {activeVideo.index + 1} of {flatVideos.length}
            </span>
            <span>•</span>
            <span>{formatBytes(activeVideo.size)}</span>
          </div>

          <h1 className="mt-2 text-lg font-bold leading-snug tracking-tight sm:text-xl">
            {activeVideo.title}
          </h1>

          {/* Action Buttons Row */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={toggleWatched}
                className={`flex h-9 items-center gap-2 rounded-full border px-4 text-xs font-semibold transition-all ${
                  isCompleted
                    ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25'
                    : 'hover:bg-[var(--bg-hover)]'
                }`}
                style={
                  !isCompleted
                    ? {
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-strong)',
                        color: 'var(--text-primary)',
                      }
                    : undefined
                }
              >
                {isCompleted ? (
                  <>
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                    Watched
                  </>
                ) : (
                  <>
                    <Circle className="h-4 w-4" />
                    Mark as Watched
                  </>
                )}
              </button>

              <button
                onClick={() => prevVideo && onSelectVideo(prevVideo.id)}
                disabled={!prevVideo}
                className="flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <SkipBack className="h-3.5 w-3.5" />
                Previous
              </button>

              <button
                onClick={() => nextVideo && onSelectVideo(nextVideo.id)}
                disabled={!nextVideo}
                className="flex h-9 items-center gap-1.5 rounded-full bg-[#ff0033] px-4 text-xs font-semibold text-white transition-all hover:bg-[#e6002e] disabled:opacity-40"
              >
                Next Video
                <SkipForward className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowShortcuts(true)}
                title="Keyboard Shortcuts"
                className="flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
                style={{
                  backgroundColor: 'var(--bg-elevated)',
                  borderColor: 'var(--border-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Keyboard className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Shortcuts</span>
              </button>
            </div>
          </div>
        </div>

        {/* Tabs: Module Resources / All Resources / Video Notes */}
        <div
          className="mt-5 overflow-hidden rounded-2xl border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div
            className="flex items-center gap-1 overflow-x-auto border-b px-3 pt-2"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <button
              onClick={() => setActiveTab('resources')}
              className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                activeTab === 'resources'
                  ? 'border-[#ff0033] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Paperclip className="h-3.5 w-3.5" />
              This Module Resources ({currentVideoResources.length})
            </button>
            <button
              onClick={() => setActiveTab('all_resources')}
              className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                activeTab === 'all_resources'
                  ? 'border-[#ff0033] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <FolderOpen className="h-3.5 w-3.5" />
              All Resources ({allCourseResources.length})
            </button>
            <button
              onClick={() => setActiveTab('notes')}
              className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                activeTab === 'notes'
                  ? 'border-[#ff0033] text-[var(--text-primary)]'
                  : 'border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <StickyNote className="h-3.5 w-3.5" />
              Notes
            </button>
          </div>

          <div className="p-4">
            {activeTab === 'resources' && (
              currentVideoResources.length === 0 ? (
                <p className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  No resource files found inside this module folder. Check &ldquo;All Resources&rdquo; for course-wide files.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {currentVideoResources.map((res) => (
                    <div
                      key={res.id}
                      className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition-colors hover:bg-[var(--bg-hover)]"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <button
                        onClick={() => setPreviewResource(res)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <ResourceIcon category={res.category} />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium">{res.fileName}</p>
                          <p className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {formatBytes(res.size)}
                            {res.matchedVideoId === activeVideo.id ? ' • Matched to this video' : ''}
                          </p>
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          onClick={() => setPreviewResource(res)}
                          title="Preview"
                          className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--bg-active)]"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <a
                          href={api.resourceUrl(course.id, res.id, true)}
                          title="Download"
                          className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--bg-active)]"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}

            {activeTab === 'all_resources' && (
              allCourseResources.length === 0 ? (
                <p className="py-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
                  No resource files detected in this course folder.
                </p>
              ) : (
                <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
                  {allCourseResources.map(({ resource, sectionTitle }) => (
                    <div
                      key={resource.id}
                      className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 transition-colors hover:bg-[var(--bg-hover)]"
                      style={{
                        backgroundColor: 'var(--bg-elevated)',
                        borderColor: 'var(--border-subtle)',
                      }}
                    >
                      <button
                        onClick={() => setPreviewResource(resource)}
                        className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                      >
                        <ResourceIcon category={resource.category} />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium">{resource.fileName}</p>
                          <p className="truncate text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            {sectionTitle} • {formatBytes(resource.size)}
                          </p>
                        </div>
                      </button>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          onClick={() => setPreviewResource(resource)}
                          className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--bg-active)]"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <a
                          href={api.resourceUrl(course.id, resource.id, true)}
                          className="flex h-7 w-7 items-center justify-center rounded-lg hover:bg-[var(--bg-active)]"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )
            )}

            {activeTab === 'notes' && (
              <div>
                <textarea
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  onBlur={handleSaveNotes}
                  rows={5}
                  placeholder="Write your notes or key timestamps for this lecture... (auto-saves locally)"
                  className="w-full rounded-xl border p-3 text-sm outline-none focus:border-[#ff0033]"
                  style={{
                    backgroundColor: 'var(--bg-app)',
                    borderColor: 'var(--border-strong)',
                    color: 'var(--text-primary)',
                  }}
                />
                <div className="mt-2 flex items-center justify-between">
                  <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                    {noteSavedFlag ? '✓ Saved!' : 'Saved per video in data/store.json'}
                  </span>
                  <button
                    onClick={handleSaveNotes}
                    className="rounded-full bg-[#ff0033] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#e6002e]"
                  >
                    Save Note
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* RIGHT COLUMN: Playlist / Course Content Sidebar */}
      <aside
        className={`flex flex-col overflow-hidden rounded-2xl border ${
          settings.theaterMode ? 'mt-5 max-h-[600px]' : 'lg:sticky lg:top-[72px] lg:h-[calc(100vh-92px)]'
        }`}
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-subtle)',
        }}
      >
        {/* Sidebar Header */}
        <div
          className="border-b p-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold">{course.title}</h2>
              <p className="mt-0.5 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
                {watchedCount} / {flatVideos.length} watched ({coursePct}%)
              </p>
            </div>
            <div className="relative">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setShowBulkMenu((v) => !v);
                }}
                className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
              {showBulkMenu && (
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
                      setShowBulkMenu(false);
                      onBulkProgress('mark_all_watched');
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--bg-hover)]"
                  >
                    <CheckCheck className="h-3.5 w-3.5 text-emerald-400" />
                    Mark all watched
                  </button>
                  <button
                    onClick={() => {
                      setShowBulkMenu(false);
                      onBulkProgress('reset_all');
                    }}
                    className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs text-red-400 hover:bg-red-500/10"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Reset all progress
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Course Progress Bar */}
          <div
            className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full"
            style={{ backgroundColor: 'var(--bg-elevated)' }}
          >
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                coursePct === 100 ? 'bg-emerald-500' : 'bg-[#ff0033]'
              }`}
              style={{ width: `${coursePct}%` }}
            />
          </div>

          {/* Filter Pills */}
          <div className="mt-3 flex gap-1.5">
            {(['all', 'unwatched', 'watched'] as const).map((mode) => {
              const active = filterMode === mode;
              return (
                <button
                  key={mode}
                  onClick={() => setFilterMode(mode)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold capitalize transition-colors ${
                    active ? 'bg-[#ff0033] text-white' : 'hover:bg-[var(--bg-hover)]'
                  }`}
                  style={
                    !active
                      ? {
                          backgroundColor: 'var(--bg-elevated)',
                          color: 'var(--text-secondary)',
                        }
                      : undefined
                  }
                >
                  {mode}
                </button>
              );
            })}
          </div>
        </div>

        {/* Collapsible Sections & Videos */}
        <div className="flex-1 overflow-y-auto p-2">
          {filteredSections.length === 0 ? (
            <p className="py-10 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
              No matching lessons found.
            </p>
          ) : (
            <div className="space-y-1.5">
              {filteredSections.map((sec) => {
                const isOpen = expandedSections[sec.id] ?? Boolean(searchQuery.trim());
                const secWatched = sec.videos.filter((v) => progress[v.id]?.completed).length;
                const secDone = sec.videos.length > 0 && secWatched === sec.videos.length;

                return (
                  <div
                    key={sec.id}
                    className="overflow-hidden rounded-xl border"
                    style={{
                      backgroundColor: 'var(--bg-app)',
                      borderColor: secDone ? 'var(--watched-border)' : 'var(--border-subtle)',
                    }}
                  >
                    {/* Section Accordion Header */}
                    <button
                      onClick={() =>
                        setExpandedSections((prev) => ({ ...prev, [sec.id]: !isOpen }))
                      }
                      className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors hover:bg-[var(--bg-hover)]"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                        ) : (
                          <ChevronRight className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
                        )}
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold">{sec.title}</p>
                          <p className="mt-0.5 flex items-center gap-2 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                            <span className={secDone ? 'font-semibold text-emerald-400' : ''}>
                              {secWatched}/{sec.videos.length} watched
                            </span>
                            {sec.resources.length > 0 && (
                              <span className="inline-flex items-center gap-0.5">
                                • <Paperclip className="h-2.5 w-2.5" /> {sec.resources.length}
                              </span>
                            )}
                          </p>
                        </div>
                      </div>
                      {secDone && <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />}
                    </button>

                    {/* Videos inside section */}
                    {isOpen && (
                      <div
                        className="space-y-1 border-t p-1.5"
                        style={{ borderColor: 'var(--border-subtle)' }}
                      >
                        {sec.videos.map((v) => {
                          const p = progress[v.id];
                          const done = Boolean(p?.completed);
                          const isCurrent = v.id === activeVideo.id;
                          const pct = getVideoProgressPercent(p?.currentTime, p?.duration, done);

                          return (
                            <div
                              key={v.id}
                              className={`group flex items-center gap-2 rounded-lg p-1.5 transition-colors ${
                                isCurrent
                                  ? 'bg-[#ff0033]/15 ring-1 ring-[#ff0033]/40'
                                  : done
                                  ? 'bg-emerald-500/[0.07] hover:bg-emerald-500/[0.12]'
                                  : 'hover:bg-[var(--bg-hover)]'
                              }`}
                            >
                              {/* Thumbnail */}
                              <button
                                onClick={() => onSelectVideo(v.id)}
                                className="relative aspect-video w-24 shrink-0 overflow-hidden rounded-md bg-zinc-900"
                              >
                                <img
                                  src={api.thumbnailUrl(course.id, v.id)}
                                  alt=""
                                  loading="lazy"
                                  onError={(e) => {
                                    (e.currentTarget as HTMLImageElement).style.display = 'none';
                                  }}
                                  className="h-full w-full object-cover"
                                />
                                {isCurrent && (
                                  <div className="absolute inset-0 flex items-center justify-center bg-black/45">
                                    <Play className="h-4 w-4 fill-white text-white" />
                                  </div>
                                )}
                                {p?.duration && p.duration > 0 && (
                                  <span className="absolute right-1 bottom-1 rounded bg-black/80 px-1 py-[1px] font-mono text-[9px] font-medium text-white">
                                    {formatTime(p.duration)}
                                  </span>
                                )}
                                {/* Red/Green watch progress bar */}
                                {pct > 0 && (
                                  <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/25">
                                    <div
                                      className={`h-full ${done ? 'bg-emerald-400' : 'bg-[#ff0033]'}`}
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                )}
                              </button>

                              {/* Text */}
                              <button
                                onClick={() => onSelectVideo(v.id)}
                                className="min-w-0 flex-1 text-left"
                              >
                                <p
                                  className={`line-clamp-2 text-xs leading-snug ${
                                    isCurrent
                                      ? 'font-bold text-[#ff4d6d]'
                                      : done
                                      ? 'font-medium text-emerald-400'
                                      : 'font-medium'
                                  }`}
                                >
                                  {v.title}
                                </p>
                                <p className="mt-0.5 flex items-center gap-1.5 text-[10px]" style={{ color: 'var(--text-muted)' }}>
                                  <span>#{v.index + 1}</span>
                                  {!done && p?.currentTime && p.currentTime > 3 && (
                                    <span className="text-amber-400">
                                      • {formatTime(p.currentTime)}
                                    </span>
                                  )}
                                  {v.resources?.length > 0 && (
                                    <span className="inline-flex items-center gap-0.5">
                                      • <Paperclip className="h-2.5 w-2.5" /> {v.resources.length}
                                    </span>
                                  )}
                                </p>
                              </button>

                              {/* Quick watched checkmark toggle */}
                              <button
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onProgressUpdate(v.id, { completed: !done }, true);
                                }}
                                title={done ? 'Mark as unwatched' : 'Mark as watched'}
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-active)]"
                              >
                                {done ? (
                                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                                ) : (
                                  <Circle className="h-4 w-4 opacity-40 group-hover:opacity-80" />
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Resource Preview Modal */}
      <ResourcePreviewModal
        courseId={course.id}
        resource={previewResource}
        onClose={() => setPreviewResource(null)}
      />

      {/* Keyboard Shortcuts Modal */}
      {showShortcuts && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          onClick={() => setShowShortcuts(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="animate-modal-in w-full max-w-md rounded-2xl border p-5 shadow-2xl"
            style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border-strong)' }}
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold">Keyboard Shortcuts</h3>
              <button
                onClick={() => setShowShortcuts(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 text-xs">
              {[
                ['Space / K', 'Play / Pause'],
                ['← / →', 'Seek backward / forward 5s'],
                ['J / L', 'Seek backward / forward 10s'],
                ['< / > (or [ / ])', 'Decrease / Increase speed (up to 3x)'],
                ['Shift + N / P', 'Next / Previous video'],
                ['↑ / ↓', 'Volume up / down'],
                ['M', 'Mute / Unmute'],
                ['F', 'Fullscreen'],
                ['T', 'Theater mode'],
                ['C', 'Toggle subtitles'],
                ['0 – 9', 'Jump to 0% – 90%'],
              ].map(([keys, desc]) => (
                <div key={keys} className="flex items-center justify-between rounded-lg px-2 py-1.5" style={{ backgroundColor: 'var(--bg-elevated)' }}>
                  <span style={{ color: 'var(--text-secondary)' }}>{desc}</span>
                  <kbd className="rounded bg-black/40 px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                    {keys}
                  </kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
