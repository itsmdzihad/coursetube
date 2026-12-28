import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Keyboard,
  Play,
  MoreHorizontal,
  RotateCcw,
  CheckCheck,
  StickyNote,
  Pencil,
  ListVideo,
  Folder,
  FolderOpen,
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
import './CoursePlayerView.css';
import { Dialog } from './Dialog';
import { VideoPlayer } from './VideoPlayer';
import { ResourcePreviewModal } from './ResourcePreviewModal';

interface CoursePlayerViewProps {
  course: Course;
  progress: Record<string, VideoProgress>;
  settings: AppSettings;
  activeVideoId: string;
  searchQuery: string;
  needsReconnect: boolean;
  onReconnect: () => void;
  onSelectVideo: (videoId: string) => void;
  onProgressUpdate: (videoId: string, payload: Partial<VideoProgress>, immediate?: boolean) => void;
  onSettingsChange: (patch: Partial<AppSettings>) => void;
  onBulkProgress: (action: 'mark_all_watched' | 'reset_all') => Promise<void>;
  onRenameCourse: (newTitle: string) => Promise<void>;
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
  needsReconnect,
  onReconnect,
  onSelectVideo,
  onProgressUpdate,
  onSettingsChange,
  onBulkProgress,
  onRenameCourse,
}) => {
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({});
  const [filterMode, setFilterMode] = useState<'all' | 'unwatched' | 'watched'>('all');
  const [activeTab, setActiveTab] = useState<'resources' | 'notes'>('resources');
  const [showLessons, setShowLessons] = useState(true);
  const [allFiles, setAllFiles] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const playlist = useRef<HTMLDivElement>(null);
  const searching = Boolean(searchQuery.trim());
  const [previewResource, setPreviewResource] = useState<ResourceItem | null>(null);
  const [showBulkMenu, setShowBulkMenu] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [noteSavedFlag, setNoteSavedFlag] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(course.title);

  useEffect(() => {
    if (searching) setShowLessons(true);
  }, [searching]);

  useEffect(() => {
    if (!showBulkMenu) return;
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setShowBulkMenu(false); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [showBulkMenu]);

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

  useEffect(() => {
    setNoteText(activeVideo ? progress[activeVideo.id]?.notes || '' : '');
    setNoteSavedFlag(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeVideo?.id]);

  useEffect(() => {
    setRenameValue(course.title);
  }, [course.title]);

  useEffect(() => {
    if (!activeVideo) return;
    setExpandedSections((prev) => ({ ...prev, [activeVideo.sectionId]: true }));
  }, [activeVideo]);

  // Scroll only the playlist, never the video or the rest of the document.
  useEffect(() => {
    const list = playlist.current;
    if (!list) return;
    if (searching) {
      list.scrollTop = 0;
      return;
    }
    const current = list.querySelector('[aria-current="true"]');
    if (!current) return;
    const row = current.getBoundingClientRect();
    const bounds = list.getBoundingClientRect();
    if (row.top < bounds.top || row.bottom > bounds.bottom) list.scrollTop += row.top - bounds.top - 60;
  }, [activeVideo, expandedSections, searchQuery, showLessons, filterMode]);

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
          return v.title.toLowerCase().includes(q) || sec.title.toLowerCase().includes(q);
        });
        const matchingResources = q
          ? sec.resources.filter((r) => r.fileName.toLowerCase().includes(q))
          : sec.resources;
        return { ...sec, videos, matchingResources, total: sec.videos.length, watched: sec.videos.filter((v) => progress[v.id]?.completed).length };
      })
      .filter((sec) => sec.videos.length > 0 || (q && sec.matchingResources.length > 0));
  }, [course.sections, progress, filterMode, searchQuery]);

  const toggleWatched = () => {
    if (!activeVideo) return;
    onProgressUpdate(activeVideo.id, { completed: !isCompleted }, true);
  };

  const handleSaveNotes = () => {
    if (!activeVideo) return;
    onProgressUpdate(activeVideo.id, { notes: noteText }, true);
    setNoteSavedFlag(true);
    window.setTimeout(() => setNoteSavedFlag(false), 1800);
  };

  const handleDownloadResource = async (res: ResourceItem) => {
    const url = await api.getResourceUrl(course.id, res.id);
    if (!url) {
      onReconnect();
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = res.fileName;
    a.click();
  };

  const handleRenameSubmit = async () => {
    if (renameValue.trim() && renameValue.trim() !== course.title) {
      await onRenameCourse(renameValue.trim());
    }
    setRenaming(false);
  };

  const resources = allFiles || !activeVideo
    ? allCourseResources
    : currentVideoResources.map((resource) => ({ resource, sectionTitle: activeSection?.title || '' }));

  const fileList = (
    <div className="file-list">
      {resources.length === 0 && (
        <p className="empty-copy">
          {allFiles || !allCourseResources.length ? 'No resources in this course.' : 'No files in this module.'}
          {!allFiles && allCourseResources.length > 0 && (
            <button onClick={() => setAllFiles(true)} className="ml-2 underline">See all resources</button>
          )}
        </p>
      )}
      {resources.map(({ resource, sectionTitle }) => (
        <div className="file-row" key={resource.id}>
          <button className="file-open" onClick={() => setPreviewResource(resource)} title="Preview">
            <ResourceIcon category={resource.category} />
            <span className="min-w-0">
              <strong className="block truncate">{resource.fileName}</strong>
              <small className="block truncate">
                {formatBytes(resource.size)}
                {allFiles ? ` · ${sectionTitle}` : resource.matchedVideoId === activeVideo?.id ? ' · This lesson' : ''}
              </small>
            </span>
          </button>
          <button className="icon-btn" onClick={() => handleDownloadResource(resource)} aria-label={`Download ${resource.fileName}`}>
            <Download size={17} />
          </button>
        </div>
      ))}
    </div>
  );

  const preview = <ResourcePreviewModal courseId={course.id} resource={previewResource} onClose={() => setPreviewResource(null)} />;
  if (!activeVideo) {
    return (
      <main className="shell max-w-3xl py-10">
        <h1 className="text-2xl font-bold">{course.title}</h1>
        <p className="empty-copy">This folder contains resources but no playable videos.</p>
        {fileList}
        {preview}
      </main>
    );
  }

  return (
    <main
      className={`shell watch ${settings.theaterMode ? 'wide' : ''} ${showLessons ? 'show-lessons' : ''}`}
      onClick={() => showBulkMenu && setShowBulkMenu(false)}
    >
      <div className="watch-screen">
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
          preservesPitch={settings.preservesPitch !== false}
          needsReconnect={needsReconnect}
          onReconnect={onReconnect}
          onPlaybackRateChange={(rate) => onSettingsChange({ playbackRate: rate })}
          onVolumeChange={(volume, muted) => onSettingsChange({ volume, muted })}
          onAutoplayChange={(autoplay) => onSettingsChange({ autoplay })}
          onTheaterModeChange={(theaterMode) => onSettingsChange({ theaterMode })}
          onPreservesPitchChange={(preservesPitch) => onSettingsChange({ preservesPitch })}
          onProgressUpdate={onProgressUpdate}
          onSelectVideo={onSelectVideo}
        />
      </div>
      <section className="study">
        <h1>{activeVideo.title}</h1>
        <div className="lesson-info">
          <p className="min-w-0" title={`${activeVideo.sectionTitle} · ${formatBytes(activeVideo.size)}`}>
            <span>Lesson {activeVideo.index + 1} of {flatVideos.length}</span>
            <span className="truncate">{activeVideo.sectionTitle}</span>
          </p>
          <div className="lesson-actions">
            <button className="pill watched-btn" aria-pressed={isCompleted} onClick={toggleWatched}>
              {isCompleted ? <CheckCircle2 size={17} /> : <Circle size={17} />}
              {isCompleted ? 'Watched' : 'Mark as watched'}
            </button>
            <button className="icon-btn" title="Keyboard shortcuts" onClick={() => setShowShortcuts(true)}>
              <Keyboard size={19} />
            </button>
            <button className="icon-btn" title="Previous lesson" onClick={() => prevVideo && onSelectVideo(prevVideo.id)} disabled={!prevVideo}>
              <SkipBack size={16} />
            </button>
            <button className="pill contrast" onClick={() => nextVideo && onSelectVideo(nextVideo.id)} disabled={!nextVideo}>
              Next <SkipForward size={15} fill="currentColor" />
            </button>
          </div>
        </div>
        <div className="study-tabs">
          <button className="lessons-tab" aria-pressed={showLessons} onClick={() => setShowLessons(true)}>
            <ListVideo size={17} /> Lessons
          </button>
          <button
            className={activeTab === 'resources' ? 'selected' : ''}
            onClick={() => { setActiveTab('resources'); setShowLessons(false); }}
          ><Paperclip size={16} /> Resources</button>
          <button
            className={activeTab === 'notes' ? 'selected' : ''}
            onClick={() => { setActiveTab('notes'); setShowLessons(false); }}
          ><StickyNote size={16} /> Notes</button>
        </div>
        <div className="study-panel">
          {activeTab === 'notes' ? (
            <>
              <textarea
                className="text-field" aria-label="Lesson notes" value={noteText}
                onChange={(e) => { setNoteText(e.target.value); setNoteSavedFlag(false); }}
                onBlur={handleSaveNotes} placeholder="Write a note or timestamp for this lesson…"
              />
              <div className="mt-3 flex items-center justify-between gap-3">
                <span className="text-xs text-[var(--text-secondary)]" role="status">
                  {noteSavedFlag ? 'Saved' : 'Notes stay in this browser'}
                </span>
                <button className="pill contrast" onClick={handleSaveNotes}>Save note</button>
              </div>
            </>
          ) : (
            <>
              <div className="resource-filter chips">
                <button aria-pressed={!allFiles} onClick={() => setAllFiles(false)}>This module · {currentVideoResources.length}</button>
                <button aria-pressed={allFiles} onClick={() => setAllFiles(true)}>All resources · {allCourseResources.length}</button>
              </div>
              {fileList}
            </>
          )}
        </div>
      </section>
      <aside className="playlist" aria-label="Course playlist">
        <div className="playlist-heading">
          <div className="flex items-center justify-between gap-2">
            <h2 className="line-clamp-2" title={course.title}>{course.title}</h2>
            <div className="relative">
              <button
                className="icon-btn" aria-label="Course options" aria-expanded={showBulkMenu}
                onClick={(e) => { e.stopPropagation(); setShowBulkMenu(!showBulkMenu); }}
              ><MoreHorizontal size={20} /></button>
              {showBulkMenu && (
                <div className="glass popover">
                  <button onClick={() => { setRenameValue(course.title); setRenaming(true); }}><Pencil />Rename course</button>
                  <button onClick={() => onBulkProgress('mark_all_watched')}><CheckCheck />Mark all watched</button>
                  <button className="danger" onClick={() => setConfirmReset(true)}><RotateCcw />Reset progress</button>
                </div>
              )}
            </div>
          </div>
          <div className="course-meter">
            <span>{watchedCount} of {flatVideos.length} lessons watched</span><strong>{coursePct}%</strong>
          </div>
          <div className={`progress-line ${coursePct === 100 ? 'finished' : ''}`}><span style={{ width: `${coursePct}%` }} /></div>
          <div className="chips">
            {(['all', 'unwatched', 'watched'] as const).map((mode) => (
              <button key={mode} aria-pressed={filterMode === mode} onClick={() => setFilterMode(mode)} className="capitalize">
                {mode}
              </button>
            ))}
          </div>
        </div>
        <div className="playlist-body" ref={playlist}>
          {!filteredSections.length && <p className="empty-copy">No matching lessons or resources.</p>}
          {filteredSections.map((sec) => {
            const isOpen = searching || (expandedSections[sec.id] ?? false);
            const finished = sec.total > 0 && sec.watched === sec.total;
            const secPct = sec.total > 0 ? Math.round((sec.watched / sec.total) * 100) : 0;
            const hasActive = sec.videos.some((v) => v.id === activeVideo.id);
            const resourceCount = sec.resources.length;
            return (
              <div
                key={sec.id}
                className={`module ${isOpen ? 'is-open' : ''} ${finished ? 'is-done' : ''} ${hasActive ? 'has-active' : ''}`}
              >
                <button
                  className="module-toggle" aria-expanded={isOpen} disabled={searching}
                  onClick={() => setExpandedSections((prev) => ({ ...prev, [sec.id]: !isOpen }))}
                >
                  <span className="folder-badge" aria-hidden="true">
                    {isOpen ? <FolderOpen size={15} /> : <Folder size={15} />}
                  </span>
                  <span className="module-text">
                    <span className="module-title line-clamp-2">{sec.title}</span>
                    <span className="module-meta">
                      <span>{sec.total} video{sec.total !== 1 ? 's' : ''}</span>
                      {resourceCount > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <Paperclip size={11} />{resourceCount} file{resourceCount !== 1 ? 's' : ''}
                        </span>
                      )}
                    </span>
                  </span>
                  <span className="module-end">
                    {finished ? (
                      <CheckCircle2 size={15} className="done" aria-label="Completed folder" />
                    ) : sec.total > 0 ? (
                      <small className="module-count">{sec.watched}/{sec.total}</small>
                    ) : null}
                    {isOpen ? <ChevronDown size={15} className="module-chevron" /> : <ChevronRight size={15} className="module-chevron" />}
                  </span>
                  {secPct > 0 && !finished && (
                    <span className="module-progress" aria-hidden="true">
                      <span style={{ width: `${secPct}%` }} />
                    </span>
                  )}
                </button>
                {isOpen && (
                  <div className="module-children">
                    {sec.videos.map((v) => {
                      const p = progress[v.id];
                      const done = Boolean(p?.completed);
                      const current = v.id === activeVideo.id;
                      const pct = getVideoProgressPercent(p?.currentTime, p?.duration, done);
                      return (
                        <div key={v.id} className={`lesson ${done ? 'is-done' : ''}`} aria-current={current}>
                          <button className="lesson-link" onClick={() => onSelectVideo(v.id)}>
                            <span className="lesson-thumb" aria-hidden="true">
                              <Play size={11} fill="currentColor" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <strong className="line-clamp-2">{v.title}</strong>
                              <small>
                                <span className="lesson-num">#{String(v.index + 1).padStart(2, '0')}</span>
                                {current && <b>Now playing</b>}
                                {p?.duration ? <span>{!done && (p.currentTime || 0) > 3 ? `${formatTime(p.currentTime)} / ` : ''}{formatTime(p.duration)}</span> : !current && <span>{formatBytes(v.size)}</span>}
                                {v.resources?.length > 0 && <span className="inline-flex items-center gap-1"><Paperclip size={11} />{v.resources.length}</span>}
                              </small>
                              {pct > 0 && !done && <span className="progress-line"><span style={{ width: `${pct}%` }} /></span>}
                            </span>
                          </button>
                          <button
                            className="icon-btn" title={done ? 'Mark as unwatched' : 'Mark as watched'}
                            aria-label={`Mark ${v.title} as ${done ? 'unwatched' : 'watched'}`}
                            onClick={() => onProgressUpdate(v.id, { completed: !done }, true)}
                          >
                            {done ? <CheckCircle2 className="done" size={18} /> : <Circle size={18} />}
                          </button>
                        </div>
                      );
                    })}
                    {searching && sec.matchingResources.map((resource) => (
                      <button key={resource.id} className="module-resource file-open" onClick={() => setPreviewResource(resource)}>
                        <ResourceIcon category={resource.category} /><span className="truncate">{resource.fileName}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </aside>
      {preview}
      {renaming && (
        <Dialog title="Rename course" onClose={() => setRenaming(false)}>
          <form onSubmit={(e) => { e.preventDefault(); handleRenameSubmit(); }}>
            <input className="text-field mt-4" aria-label="Course name" value={renameValue} onChange={(e) => setRenameValue(e.target.value)} required />
            <div className="dialog-actions"><button className="pill contrast" type="submit">Save</button></div>
          </form>
        </Dialog>
      )}
      {confirmReset && (
        <Dialog title="Reset course progress?" onClose={() => setConfirmReset(false)}>
          <p className="dialog-copy">This deletes your notes, saved positions, and watched status for every lesson in this course.</p>
          <div className="dialog-actions">
            <button className="pill" onClick={() => setConfirmReset(false)}>Cancel</button>
            <button className="pill primary" onClick={async () => {
              setConfirmReset(false);
              await onBulkProgress('reset_all');
              setNoteText('');
            }}>Reset progress</button>
          </div>
        </Dialog>
      )}
      {showShortcuts && (
        <Dialog title="Keyboard shortcuts" onClose={() => setShowShortcuts(false)}>
          <div className="shortcuts">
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
                ['S', 'Re-sync audio & video'],
                ['0 – 9', 'Jump to 0% – 90%'],
                ['/', 'Search course'],
            ].map(([keys, desc]) => (
              <div key={keys}><span>{desc}</span><kbd>{keys}</kbd></div>
            ))}
          </div>
        </Dialog>
      )}
    </main>
  );
};
