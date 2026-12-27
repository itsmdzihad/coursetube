import express from 'express';
import cors from 'cors';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { loadStore, updateStore, ensureDataDirs } from './store.js';
import {
  scanCourseFolder,
  resolveSafeCourseFile,
  VIDEO_EXTENSIONS,
  naturalCompare,
} from './scanner.js';
import {
  streamFileWithRange,
  srtToVtt,
  getOrGenerateThumbnail,
  probeVideoDuration,
} from './media.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT) || 4321;

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));

function findCourse(store, courseId) {
  return store.courses.find((c) => c.id === courseId) || null;
}

function findVideoInCourse(course, videoId) {
  for (const sec of course.sections) {
    for (const v of sec.videos) {
      if (v.id === videoId) return v;
    }
  }
  return null;
}

function findResourceInCourse(course, resourceId) {
  for (const sec of course.sections) {
    for (const r of sec.resources) {
      if (r.id === resourceId) return r;
    }
  }
  return null;
}

function findSubtitleInCourse(course, subId) {
  for (const sec of course.sections) {
    for (const v of sec.videos) {
      for (const s of v.subtitles || []) {
        if (s.id === subId) return s;
      }
    }
  }
  return null;
}

function enrichCourseSummary(course, progress) {
  let watchedCount = 0;
  let totalDuration = 0;
  let watchedDuration = 0;
  let lastWatched = null;

  for (const sec of course.sections) {
    for (const v of sec.videos) {
      const p = progress[v.id];
      if (p) {
        if (p.completed) watchedCount += 1;
        if (p.duration && p.duration > 0) {
          totalDuration += p.duration;
          watchedDuration += p.completed ? p.duration : Math.min(p.currentTime || 0, p.duration);
        }
        if (p.updatedAt) {
          if (!lastWatched || p.updatedAt > lastWatched.updatedAt) {
            lastWatched = {
              videoId: v.id,
              videoTitle: v.title,
              sectionTitle: v.sectionShortTitle || v.sectionTitle,
              currentTime: p.currentTime || 0,
              duration: p.duration || 0,
              completed: Boolean(p.completed),
              updatedAt: p.updatedAt,
            };
          }
        }
      }
    }
  }

  return {
    id: course.id,
    title: course.customTitle || course.title,
    rootPath: course.rootPath,
    coverRelPath: course.coverRelPath,
    addedAt: course.addedAt,
    lastScannedAt: course.lastScannedAt,
    videoCount: course.videoCount,
    sectionCount: course.sectionCount,
    resourceCount: course.resourceCount,
    totalSize: course.totalSize,
    firstVideoId: course.firstVideoId,
    watchedCount,
    totalDuration,
    watchedDuration,
    lastWatched,
    completionPct: course.videoCount > 0 ? Math.round((watchedCount / course.videoCount) * 100) : 0,
  };
}

// ---------------------------------------------------------------------------
// Health & Quick FS Browser (so users can visually pick any local folder!)
// ---------------------------------------------------------------------------
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.get('/api/fs/roots', async (_req, res) => {
  const home = os.homedir();
  const candidates = [
    { label: 'Home', path: home },
    { label: 'Downloads', path: path.join(home, 'Downloads') },
    { label: 'Desktop', path: path.join(home, 'Desktop') },
    { label: 'Videos', path: path.join(home, 'Videos') },
    { label: 'Documents', path: path.join(home, 'Documents') },
    { label: '/mnt', path: '/mnt' },
    { label: '/media', path: '/media' },
    { label: 'Root (/)', path: '/' },
  ];

  // Also include immediate mount directories under /mnt and /media
  for (const mountParent of ['/mnt', '/media']) {
    try {
      const entries = await fs.readdir(mountParent, { withFileTypes: true });
      for (const e of entries) {
        if (e.isDirectory()) {
          candidates.push({
            label: `${e.name} (${mountParent})`,
            path: path.join(mountParent, e.name),
          });
        }
      }
    } catch {
      // ignore if missing
    }
  }

  const roots = [];
  const seen = new Set();
  for (const c of candidates) {
    if (seen.has(c.path)) continue;
    try {
      const st = await fs.stat(c.path);
      if (st.isDirectory()) {
        seen.add(c.path);
        roots.push(c);
      }
    } catch {
      // skip inaccessible
    }
  }

  res.json({ roots });
});

app.get('/api/fs/browse', async (req, res) => {
  const requested = typeof req.query.path === 'string' && req.query.path.trim()
    ? req.query.path.trim()
    : os.homedir();

  const resolved = path.resolve(requested);
  try {
    const stat = await fs.stat(resolved);
    if (!stat.isDirectory()) {
      res.status(400).json({ error: 'Selected path is not a folder' });
      return;
    }

    const entries = await fs.readdir(resolved, { withFileTypes: true });
    const directories = [];
    let directVideoCount = 0;

    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (entry.isDirectory()) {
        const full = path.join(resolved, entry.name);
        let hasVideos = false;
        let childCount = 0;
        try {
          const inner = await fs.readdir(full, { withFileTypes: true });
          childCount = inner.filter((x) => !x.name.startsWith('.')).length;
          hasVideos = inner.some(
            (x) => x.isFile() && VIDEO_EXTENSIONS.has(path.extname(x.name).toLowerCase())
          );
        } catch {
          // inaccessible child dir
        }
        directories.push({
          name: entry.name,
          path: full,
          childCount,
          hasVideos,
        });
      } else if (entry.isFile() && VIDEO_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
        directVideoCount += 1;
      }
    }

    directories.sort((a, b) => naturalCompare(a.name, b.name));
    const parentPath = path.dirname(resolved) !== resolved ? path.dirname(resolved) : null;

    res.json({
      currentPath: resolved,
      parentPath,
      directVideoCount,
      directories,
    });
  } catch (err) {
    res.status(400).json({ error: `Cannot open folder: ${err.message}` });
  }
});

// ---------------------------------------------------------------------------
// Courses API
// ---------------------------------------------------------------------------
app.get('/api/courses', async (_req, res) => {
  const store = await loadStore();
  const summaries = store.courses.map((c) => enrichCourseSummary(c, store.progress));
  res.json({
    courses: summaries,
    settings: store.settings,
  });
});

app.post('/api/courses', async (req, res) => {
  const { rootPath, customTitle } = req.body || {};
  if (!rootPath || typeof rootPath !== 'string' || !rootPath.trim()) {
    res.status(400).json({ error: 'Please provide a valid course folder path.' });
    return;
  }

  const resolved = path.resolve(rootPath.trim());
  try {
    const store = await loadStore();
    const existing = store.courses.find((c) => path.resolve(c.rootPath) === resolved) || null;
    const scanned = await scanCourseFolder(resolved, existing);
    if (customTitle && typeof customTitle === 'string' && customTitle.trim()) {
      scanned.customTitle = customTitle.trim();
      scanned.title = customTitle.trim();
    }

    if (scanned.videoCount === 0 && scanned.resourceCount === 0) {
      res.status(400).json({
        error: 'No videos or resource files found in this folder (or its subfolders).',
      });
      return;
    }

    await updateStore((s) => {
      const idx = s.courses.findIndex((c) => c.id === scanned.id);
      if (idx >= 0) {
        s.courses[idx] = scanned;
      } else {
        s.courses.unshift(scanned);
      }
    });

    const updatedStore = await loadStore();
    res.status(existing ? 200 : 201).json({
      course: scanned,
      summary: enrichCourseSummary(scanned, updatedStore.progress),
    });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Failed to scan course folder.' });
  }
});

app.get('/api/courses/:courseId', async (req, res) => {
  const store = await loadStore();
  const course = findCourse(store, req.params.courseId);
  if (!course) {
    res.status(404).json({ error: 'Course not found' });
    return;
  }

  const courseProgress = {};
  for (const sec of course.sections) {
    for (const v of sec.videos) {
      if (store.progress[v.id]) {
        courseProgress[v.id] = store.progress[v.id];
      }
    }
  }

  res.json({
    course,
    summary: enrichCourseSummary(course, store.progress),
    progress: courseProgress,
    settings: store.settings,
  });
});

app.post('/api/courses/:courseId/rescan', async (req, res) => {
  const store = await loadStore();
  const existing = findCourse(store, req.params.courseId);
  if (!existing) {
    res.status(404).json({ error: 'Course not found' });
    return;
  }

  try {
    const scanned = await scanCourseFolder(existing.rootPath, existing);
    await updateStore((s) => {
      const idx = s.courses.findIndex((c) => c.id === scanned.id);
      if (idx >= 0) s.courses[idx] = scanned;
    });
    const updatedStore = await loadStore();
    const courseProgress = {};
    for (const sec of scanned.sections) {
      for (const v of sec.videos) {
        if (updatedStore.progress[v.id]) {
          courseProgress[v.id] = updatedStore.progress[v.id];
        }
      }
    }
    res.json({
      course: scanned,
      summary: enrichCourseSummary(scanned, updatedStore.progress),
      progress: courseProgress,
    });
  } catch (err) {
    res.status(400).json({ error: err.message || 'Failed to rescan course' });
  }
});

app.patch('/api/courses/:courseId', async (req, res) => {
  const { title } = req.body || {};
  if (!title || typeof title !== 'string' || !title.trim()) {
    res.status(400).json({ error: 'Title is required' });
    return;
  }

  const updated = await updateStore((s) => {
    const course = findCourse(s, req.params.courseId);
    if (!course) return null;
    course.customTitle = title.trim();
    course.title = title.trim();
    return course;
  });

  if (!updated) {
    res.status(404).json({ error: 'Course not found' });
    return;
  }

  const store = await loadStore();
  res.json({ summary: enrichCourseSummary(updated, store.progress) });
});

app.delete('/api/courses/:courseId', async (req, res) => {
  const removed = await updateStore((s) => {
    const idx = s.courses.findIndex((c) => c.id === req.params.courseId);
    if (idx < 0) return false;
    s.courses.splice(idx, 1);
    return true;
  });
  if (!removed) {
    res.status(404).json({ error: 'Course not found' });
    return;
  }
  res.json({ ok: true });
});

// Reset all progress for a course or mark all watched
app.post('/api/courses/:courseId/bulk-progress', async (req, res) => {
  const { action } = req.body || {};
  const store = await loadStore();
  const course = findCourse(store, req.params.courseId);
  if (!course) {
    res.status(404).json({ error: 'Course not found' });
    return;
  }

  const now = new Date().toISOString();
  await updateStore((s) => {
    for (const sec of course.sections) {
      for (const v of sec.videos) {
        if (action === 'mark_all_watched') {
          const prev = s.progress[v.id] || {};
          s.progress[v.id] = {
            ...prev,
            completed: true,
            watchedAt: prev.watchedAt || now,
            updatedAt: now,
          };
        } else if (action === 'reset_all') {
          delete s.progress[v.id];
        }
      }
    }
  });

  const updatedStore = await loadStore();
  const courseProgress = {};
  for (const sec of course.sections) {
    for (const v of sec.videos) {
      if (updatedStore.progress[v.id]) {
        courseProgress[v.id] = updatedStore.progress[v.id];
      }
    }
  }

  res.json({
    summary: enrichCourseSummary(course, updatedStore.progress),
    progress: courseProgress,
  });
});

// ---------------------------------------------------------------------------
// Progress & Settings API
// ---------------------------------------------------------------------------
app.put('/api/progress/:videoId', async (req, res) => {
  const { videoId } = req.params;
  const { currentTime, duration, completed, notes } = req.body || {};
  const now = new Date().toISOString();

  const saved = await updateStore((s) => {
    const prev = s.progress[videoId] || {};
    const next = {
      ...prev,
      updatedAt: now,
    };

    if (typeof currentTime === 'number' && Number.isFinite(currentTime) && currentTime >= 0) {
      next.currentTime = currentTime;
    }
    if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
      next.duration = duration;
    }
    if (typeof completed === 'boolean') {
      next.completed = completed;
      next.watchedAt = completed ? (prev.watchedAt || now) : null;
    } else if (
      typeof next.currentTime === 'number' &&
      typeof next.duration === 'number' &&
      next.duration > 0 &&
      next.currentTime / next.duration >= 0.9
    ) {
      next.completed = true;
      next.watchedAt = prev.watchedAt || now;
    }

    if (typeof notes === 'string') {
      next.notes = notes;
    }

    s.progress[videoId] = next;
    return next;
  });

  res.json({ videoId, progress: saved });
});

// Lazy probe durations for a batch of videos in a course (uses ffprobe if available)
app.post('/api/courses/:courseId/probe-durations', async (req, res) => {
  const store = await loadStore();
  const course = findCourse(store, req.params.courseId);
  if (!course) {
    res.status(404).json({ error: 'Course not found' });
    return;
  }

  const videoIds = Array.isArray(req.body?.videoIds) ? req.body.videoIds.slice(0, 30) : [];
  const results = {};

  for (const vid of videoIds) {
    const existing = store.progress[vid];
    if (existing?.duration && existing.duration > 0) {
      results[vid] = existing.duration;
      continue;
    }
    const video = findVideoInCourse(course, vid);
    if (!video) continue;
    const fullPath = resolveSafeCourseFile(course.rootPath, video.relPath);
    if (!fullPath) continue;
    const dur = await probeVideoDuration(fullPath);
    if (dur) {
      results[vid] = dur;
    }
  }

  if (Object.keys(results).length > 0) {
    await updateStore((s) => {
      for (const [vid, dur] of Object.entries(results)) {
        const prev = s.progress[vid] || {};
        s.progress[vid] = { ...prev, duration: dur };
      }
    });
  }

  res.json({ durations: results });
});

app.put('/api/settings', async (req, res) => {
  const allowed = ['playbackRate', 'volume', 'muted', 'autoplay', 'theaterMode', 'theme', 'sortMode'];
  const patch = {};
  for (const key of allowed) {
    if (req.body && Object.prototype.hasOwnProperty.call(req.body, key)) {
      patch[key] = req.body[key];
    }
  }
  const settings = await updateStore((s) => {
    s.settings = { ...s.settings, ...patch };
    return s.settings;
  });
  res.json({ settings });
});

// ---------------------------------------------------------------------------
// Media Streaming, Subtitles, Thumbnails, Resources
// ---------------------------------------------------------------------------
app.get('/api/stream/:courseId/:videoId', async (req, res) => {
  const store = await loadStore();
  const course = findCourse(store, req.params.courseId);
  if (!course) {
    res.status(404).json({ error: 'Course not found' });
    return;
  }
  const video = findVideoInCourse(course, req.params.videoId);
  if (!video) {
    res.status(404).json({ error: 'Video not found' });
    return;
  }
  const fullPath = resolveSafeCourseFile(course.rootPath, video.relPath);
  if (!fullPath) {
    res.status(403).json({ error: 'Forbidden path' });
    return;
  }
  await streamFileWithRange(req, res, fullPath, { isVideo: true });
});

app.get('/api/thumbnail/:courseId/:videoId', async (req, res) => {
  const store = await loadStore();
  const course = findCourse(store, req.params.courseId);
  if (!course) {
    res.status(404).end();
    return;
  }
  const video = findVideoInCourse(course, req.params.videoId);
  if (!video) {
    res.status(404).end();
    return;
  }
  const fullPath = resolveSafeCourseFile(course.rootPath, video.relPath);
  if (!fullPath) {
    res.status(403).end();
    return;
  }
  const thumbPath = await getOrGenerateThumbnail(video.id, fullPath);
  if (!thumbPath) {
    res.status(404).end();
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(thumbPath);
});

app.get('/api/cover/:courseId', async (req, res) => {
  const store = await loadStore();
  const course = findCourse(store, req.params.courseId);
  if (!course) {
    res.status(404).end();
    return;
  }

  // Prefer explicit cover image if present
  if (course.coverRelPath) {
    const fullPath = resolveSafeCourseFile(course.rootPath, course.coverRelPath);
    if (fullPath) {
      await streamFileWithRange(req, res, fullPath);
      return;
    }
  }

  // Fallback to first video's generated thumbnail
  if (course.firstVideoId) {
    const video = findVideoInCourse(course, course.firstVideoId);
    if (video) {
      const fullPath = resolveSafeCourseFile(course.rootPath, video.relPath);
      if (fullPath) {
        const thumbPath = await getOrGenerateThumbnail(video.id, fullPath);
        if (thumbPath) {
          res.setHeader('Cache-Control', 'public, max-age=86400');
          res.sendFile(thumbPath);
          return;
        }
      }
    }
  }

  res.status(404).end();
});

app.get('/api/subtitle/:courseId/:subId', async (req, res) => {
  const store = await loadStore();
  const course = findCourse(store, req.params.courseId);
  if (!course) {
    res.status(404).end();
    return;
  }
  const sub = findSubtitleInCourse(course, req.params.subId);
  if (!sub) {
    res.status(404).end();
    return;
  }
  const fullPath = resolveSafeCourseFile(course.rootPath, sub.relPath);
  if (!fullPath) {
    res.status(403).end();
    return;
  }
  try {
    const raw = await fs.readFile(fullPath, 'utf8');
    const vtt = sub.ext.toLowerCase() === '.srt' ? srtToVtt(raw) : raw;
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');
    res.send(vtt);
  } catch {
    res.status(404).end();
  }
});

app.get('/api/resource/:courseId/:resourceId', async (req, res) => {
  const store = await loadStore();
  const course = findCourse(store, req.params.courseId);
  if (!course) {
    res.status(404).json({ error: 'Course not found' });
    return;
  }
  const resource = findResourceInCourse(course, req.params.resourceId);
  if (!resource) {
    res.status(404).json({ error: 'Resource not found' });
    return;
  }
  const fullPath = resolveSafeCourseFile(course.rootPath, resource.relPath);
  if (!fullPath) {
    res.status(403).json({ error: 'Forbidden path' });
    return;
  }
  const download = req.query.download === '1';
  await streamFileWithRange(req, res, fullPath, { download });
});

// Inline text preview endpoint for code/markdown/txt resources
app.get('/api/resource/:courseId/:resourceId/preview', async (req, res) => {
  const store = await loadStore();
  const course = findCourse(store, req.params.courseId);
  if (!course) {
    res.status(404).json({ error: 'Course not found' });
    return;
  }
  const resource = findResourceInCourse(course, req.params.resourceId);
  if (!resource) {
    res.status(404).json({ error: 'Resource not found' });
    return;
  }
  const fullPath = resolveSafeCourseFile(course.rootPath, resource.relPath);
  if (!fullPath) {
    res.status(403).json({ error: 'Forbidden path' });
    return;
  }
  try {
    const stat = await fs.stat(fullPath);
    if (stat.size > 1024 * 1024) {
      res.json({ truncated: true, content: '(File is larger than 1 MB — open or download it to view.)', size: stat.size });
      return;
    }
    const content = await fs.readFile(fullPath, 'utf8');
    res.json({ truncated: false, content, size: stat.size });
  } catch (err) {
    res.status(404).json({ error: err.message });
  }
});

// ---------------------------------------------------------------------------
// Serve Production Frontend Build
// ---------------------------------------------------------------------------
app.use(async (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  try {
    await fs.access(DIST_DIR);
    next();
  } catch {
    res.status(503).send('Frontend build not found. Run "npm run build" or use "npm run dev".');
  }
});

app.use(express.static(DIST_DIR));
app.get('/{*splat}', (req, res, next) => {
  if (req.path.startsWith('/api')) return next();
  res.sendFile(path.join(DIST_DIR, 'index.html'));
});

await ensureDataDirs();
await loadStore();

app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n  ▶ CourseTube local server running at http://localhost:${PORT}\n`);
});
