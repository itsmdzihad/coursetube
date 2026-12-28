import React, { useEffect, useState } from 'react';
import {
  CheckCircle2, EllipsisVertical, FolderPlus, History, LayoutGrid, List, ListVideo,
  LockKeyhole, Pencil, Play, RefreshCw, Trash2,
} from 'lucide-react';
import { api } from '../api';
import type { CourseSummary } from '../types';
import { formatBytes, formatRelativeTime, formatTime, getFallbackCover, getVideoProgressPercent } from '../utils';
import { Dialog } from './Dialog';
import './Dashboard.css';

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

const filters = ['All', 'In progress', 'Not started', 'Completed'] as const;

function status(course: CourseSummary) {
  if (course.videoCount && course.watchedCount === course.videoCount) return 'Completed';
  return course.watchedCount || course.lastWatched?.currentTime ? 'In progress' : 'Not started';
}

function CourseCover({ course, fallback, eager = false }: { course: CourseSummary; fallback: string; eager?: boolean }) {
  const url = api.getCoverUrlSync(course.id, course.coverRelPath);
  return (
    <img
      src={url || fallback} alt="" loading={eager ? 'eager' : 'lazy'}
      onError={(event) => { if (event.currentTarget.getAttribute('src') !== fallback) event.currentTarget.src = fallback; }}
    />
  );
}

function Welcome({ onAddCourse }: Pick<DashboardProps, 'onAddCourse'>) {
  return (
    <main className="welcome">
      <button className="film-stack" aria-label="Choose a folder to start watching" onClick={onAddCourse}>
        <span className="film left" />
        <span className="film right" />
        <span className="film front">
          <span><Play fill="white" /></span>
          <i className="film-timeline" />
        </span>
      </button>
      <h1>Your library starts here</h1>
      <p>Choose a course folder and we’ll organize your videos, subtitles, and resources into lessons.</p>
      <button className="pill primary" onClick={onAddCourse}><FolderPlus size={20} /> Add course</button>
      <small><LockKeyhole size={14} /> Your files stay on this device</small>
    </main>
  );
}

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
  const [filter, setFilter] = useState<typeof filters[number]>('All');
  const [listView, setListView] = useState(() => localStorage.getItem('coursetube-layout') === 'list');
  const [menu, setMenu] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ course: CourseSummary; action: 'rename' | 'remove' } | null>(null);

  useEffect(() => {
    if (!menu) return;
    const outside = (e: PointerEvent) => { if (!(e.target as HTMLElement).closest('.course-options')) setMenu(null); };
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(null); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [menu]);

  if (loading) {
    return (
      <main className="shell library" aria-label="Loading courses" aria-busy="true">
        <div className="courses">{[1, 2, 3, 4].map((id) => <div key={id} className="cover animate-pulse" />)}</div>
      </main>
    );
  }
  if (!courses.length) return <Welcome onAddCourse={onAddCourse} />;

  const query = searchQuery.trim().toLowerCase();
  // Assign from oldest to newest before filtering so adding a folder or searching keeps existing covers.
  const covers = new Map(courses.map((course, i) => [course.id, getFallbackCover(courses.length - i - 1)]));
  const filtered = courses.filter((c) =>
    (filter === 'All' || status(c) === filter) &&
    (!query || c.title.toLowerCase().includes(query) || c.rootPath.toLowerCase().includes(query))
  );
  const recent = !query && filter === 'All' ? courses
    .filter(({ lastWatched: last }) => last && !last.completed && last.currentTime > 3 && last.currentTime < last.duration - 4)
    .sort((a, b) => b.lastWatched!.updatedAt.localeCompare(a.lastWatched!.updatedAt))[0] : null;
  const last = recent?.lastWatched;
  const watched = courses.reduce((sum, c) => sum + c.watchedCount, 0);
  const total = courses.reduce((sum, c) => sum + c.videoCount, 0);

  return (
    <main className="shell library">
      {recent && last && (
        <section className="resume">
          <CourseCover course={recent} fallback={covers.get(recent.id)!} eager />
          <div className="resume-info">
            <div className="flex items-center gap-2 text-[13px] font-semibold"><History size={17} /> Continue watching</div>
            <h2>{last.videoTitle}</h2>
            <p>{recent.title} · {last.sectionTitle}</p>
            <div className="resume-progress">
              <div className="progress-line"><span style={{ width: `${getVideoProgressPercent(last.currentTime, last.duration)}%` }} /></div>
              {formatTime(last.currentTime)} / {formatTime(last.duration)}
            </div>
            <div className="flex items-center gap-4">
              <button className="pill" onClick={() => onOpenCourse(recent.id, last.videoId)}><Play size={16} fill="currentColor" /> Resume</button>
              <span className="text-xs text-white/75">{formatRelativeTime(last.updatedAt)}</span>
            </div>
          </div>
        </section>
      )}
      <div className="library-heading">
        <div>
          <h1>My courses</h1>
          <p>{courses.length} {courses.length === 1 ? 'course' : 'courses'} · {watched} of {total} lessons watched</p>
        </div>
        <div className="chips" aria-label="Course filters" role="group">
          {filters.map((name) => (
            <button key={name} aria-pressed={filter === name} onClick={() => setFilter(name)}>{name}</button>
          ))}
        </div>
        <div className="layout-switch">
          {[LayoutGrid, List].map((Icon, i) => (
            <button
              className="icon-btn" title={i ? 'List view' : 'Grid view'} key={i} aria-pressed={listView === Boolean(i)}
              onClick={() => { setListView(Boolean(i)); localStorage.setItem('coursetube-layout', i ? 'list' : 'grid'); }}
            ><Icon size={17} /></button>
          ))}
        </div>
      </div>
      {!filtered.length && (
        <p className="py-14 text-center text-sm text-[var(--text-secondary)]" role="status">
          {query ? `No courses match “${searchQuery}”.` : 'No courses in this filter.'}
          {filter !== 'All' && <button className="ml-2 underline" onClick={() => setFilter('All')}>Show all</button>}
        </p>
      )}
      <div className={`courses ${listView ? 'list-view' : ''}`}>
        {filtered.map((course) => {
          const isDone = status(course) === 'Completed';
          const details = `${course.resourceCount} ${course.resourceCount === 1 ? 'resource' : 'resources'} · ${formatBytes(course.totalSize)}`;
          return (
            <article key={course.id} className={isDone ? 'complete' : ''}>
              <button className="course-link" onClick={() => onOpenCourse(course.id, course.lastWatched?.videoId)}>
                <span className="cover">
                  <CourseCover course={course} fallback={covers.get(course.id)!} />
                  <span className="play-cover"><Play fill="white" size={21} /></span>
                  <span className="lesson-badge"><ListVideo size={15} /> {course.videoCount} {course.videoCount === 1 ? 'lesson' : 'lessons'}</span>
                  <span className="progress-line"><span style={{ width: `${course.completionPct}%` }} /></span>
                </span>
                <span className="course-description">
                  <strong>{course.title}</strong>
                  <span className="course-stats">
                    {isDone ? <span><CheckCircle2 size={14} /> Completed</span> : `${course.watchedCount} of ${course.videoCount} watched`}
                    <span> · {course.sectionCount} {course.sectionCount === 1 ? 'module' : 'modules'}</span>
                  </span>
                  <span className="course-details">{details}</span>
                </span>
              </button>
              <div className="course-options">
                <button
                  className="icon-btn" aria-label={`Options for ${course.title}`} aria-haspopup="true"
                  aria-expanded={menu === course.id} onClick={() => setMenu(menu === course.id ? null : course.id)}
                ><EllipsisVertical size={19} /></button>
                {menu === course.id && (
                  <div className="glass popover">
                    <p className="px-3 py-2 text-xs leading-relaxed text-[var(--text-secondary)]">{details}</p>
                    <hr />
                    <button onClick={() => { setMenu(null); onRescanCourse(course.id); }}><RefreshCw /> Rescan folder</button>
                    <button onClick={() => { setMenu(null); setEdit({ course, action: 'rename' }); }}><Pencil /> Rename course</button>
                    <button className="danger" onClick={() => { setMenu(null); setEdit({ course, action: 'remove' }); }}><Trash2 /> Remove from library</button>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
      {edit && (
        <Dialog title={edit.action === 'rename' ? 'Rename course' : 'Remove course?'} onClose={() => setEdit(null)}>
          {edit.action === 'rename' ? (
            <form onSubmit={(e) => {
              e.preventDefault();
              const name = String(new FormData(e.currentTarget).get('name')).trim();
              if (!name) return;
              onRenameCourse(edit.course.id, name);
              setEdit(null);
            }}>
              <input className="text-field mt-4" name="name" required defaultValue={edit.course.title} aria-label="Course name" />
              <div className="dialog-actions">
                <button className="pill" type="button" onClick={() => setEdit(null)}>Cancel</button>
                <button className="pill contrast" type="submit">Save</button>
              </div>
            </form>
          ) : (
            <>
              <p className="dialog-copy">Remove “{edit.course.title}” from this library? The files on your device won’t change.</p>
              <div className="dialog-actions">
                <button className="pill" onClick={() => setEdit(null)}>Cancel</button>
                <button className="pill primary" onClick={() => { onDeleteCourse(edit.course.id); setEdit(null); }}>Remove</button>
              </div>
            </>
          )}
        </Dialog>
      )}
    </main>
  );
};
