import type {
  AppSettings,
  Course,
  CourseSection,
  CourseSummary,
  LastWatchedInfo,
  ResourceCategory,
  ResourceItem,
  SubtitleItem,
  VideoItem,
  VideoProgress,
} from './types';

// ---------------------------------------------------------------------------
// Constants & Helpers (mirroring server/scanner.js for identical UX)
// ---------------------------------------------------------------------------
const VIDEO_EXTENSIONS = new Set([
  '.mp4', '.mkv', '.webm', '.mov', '.m4v', '.avi', '.ogv', '.ogg', '.ts', '.flv', '.wmv',
]);
const SUBTITLE_EXTENSIONS = new Set(['.vtt', '.srt']);
const RESOURCE_FOLDER_NAMES = new Set([
  'resource', 'resources', 'asset', 'assets', 'material', 'materials',
  'slide', 'slides', 'file', 'files', 'doc', 'docs', 'document', 'documents',
  'note', 'notes', 'attachment', 'attachments', 'source', 'sources',
  'code', 'codes', 'download', 'downloads', 'reference', 'references',
  'extra', 'extras', 'reading', 'readings', 'handout', 'handouts',
  'workbook', 'workbooks', 'exercise', 'exercises', 'project', 'projects',
  'starter', 'solution', 'solutions', 'dataset', 'datasets', 'notebook', 'notebooks',
]);
const IGNORED_NAMES = new Set([
  '.git', 'node_modules', '.DS_Store', 'Thumbs.db', 'desktop.ini', '__MACOSX',
]);

const naturalCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const naturalCompare = (a: string, b: string) => naturalCollator.compare(a, b);

const DB_NAME = 'coursetube-browser-db';
const DB_VERSION = 1;
const STORE_COURSES = 'courses';
const STORE_HANDLES = 'handles';
const STORE_PROGRESS = 'progress';
const STORE_SETTINGS = 'settings';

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

// In-memory File cache for the active session (supports both showDirectoryPicker & <input webkitdirectory>)
const sessionFiles = new Map<string, Map<string, File>>(); // courseId -> Map<relPath, File>
const blobUrlCache = new Map<string, string>(); // `${courseId}:${kind}:${relPath}` -> blobUrl

function getExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

function getBaseName(p: string): string {
  const parts = p.split('/').filter(Boolean);
  return parts[parts.length - 1] || p;
}

function getDirName(p: string): string {
  const idx = p.lastIndexOf('/');
  return idx >= 0 ? p.slice(0, idx) : '';
}

function cleanDisplayTitle(rawName: string): string {
  return rawName.replace(/\.[^.]+$/, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
}

function getLeadingNumber(name: string): number | null {
  const match = name.match(/^\s*(\d+)(?:[.\-_)\s]|$)/);
  return match ? Number(match[1]) : null;
}

function getBaseStemForMatch(filename: string): string {
  const withoutExt = filename.replace(/\.[^.]+$/, '');
  return withoutExt
    .replace(/[._-](en|eng|bn|ben|hi|es|fr|de|ar|pt|ru|zh|ja|ko|en-us|en-gb|auto|cc)$/i, '')
    .toLowerCase()
    .trim();
}

function inferSubtitleLabel(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, '');
  const langMatch = base.match(/[._-](en|eng|bn|ben|hi|es|fr|de|ar|pt|ru|zh|ja|ko|en-us|en-gb)$/i);
  if (!langMatch) return 'English / Default';
  const code = langMatch[1].toLowerCase();
  const labels: Record<string, string> = {
    en: 'English', eng: 'English', 'en-us': 'English (US)', 'en-gb': 'English (UK)',
    bn: 'বাংলা', ben: 'বাংলা', hi: 'Hindi', es: 'Spanish', fr: 'French',
    de: 'German', ar: 'Arabic', pt: 'Portuguese', ru: 'Russian', zh: 'Chinese',
    ja: 'Japanese', ko: 'Korean',
  };
  return labels[code] || code.toUpperCase();
}

function getResourceCategory(ext: string): ResourceCategory {
  const e = ext.toLowerCase();
  if (e === '.pdf') return 'pdf';
  if (['.md', '.markdown', '.txt', '.log', '.rst'].includes(e)) return 'text';
  if (['.html', '.htm'].includes(e)) return 'html';
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.bmp', '.avif'].includes(e)) return 'image';
  if (['.zip', '.rar', '.7z', '.tar', '.gz'].includes(e)) return 'archive';
  if (['.ppt', '.pptx', '.key', '.odp'].includes(e)) return 'slides';
  if (['.doc', '.docx', '.odt', '.rtf'].includes(e)) return 'doc';
  if (['.xls', '.xlsx', '.csv', '.tsv', '.ods'].includes(e)) return 'spreadsheet';
  if (['.mp3', '.wav', '.m4a', '.aac', '.flac'].includes(e)) return 'audio';
  if ([
    '.js', '.jsx', '.ts', '.tsx', '.py', '.ipynb', '.json', '.yaml', '.yml',
    '.xml', '.css', '.scss', '.sql', '.sh', '.bash', '.go', '.rs', '.java',
    '.c', '.cpp', '.h', '.hpp', '.cs', '.php', '.rb', '.toml', '.env', '.ini',
  ].includes(e)) return 'code';
  return 'other';
}

function isResourceFolderName(folderName: string): boolean {
  const lower = folderName.toLowerCase().trim();
  if (RESOURCE_FOLDER_NAMES.has(lower)) return true;
  return /\b(resources?|materials?|slides?|attachments?|handouts?|downloads?|source\s*code|workbooks?)\b/i.test(lower);
}

function stableId(prefix: string, input: string): string {
  // Fast deterministic FNV-1a 64-bit-ish hex string (sync, works everywhere)
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${prefix}_${(h2 >>> 0).toString(16).padStart(8, '0')}${(h1 >>> 0).toString(16).padStart(8, '0')}`;
}

function srtToVtt(srtText: string): string {
  const normalized = srtText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  const vttBody = normalized.replace(
    /(\d{2}:\d{2}:\d{2}),(\d{3})\s*-->\s*(\d{2}:\d{2}:\d{2}),(\d{3})/g,
    '$1.$2 --> $3.$4'
  );
  return `WEBVTT\n\n${vttBody.trim()}\n`;
}

// ---------------------------------------------------------------------------
// IndexedDB Wrapper
// ---------------------------------------------------------------------------
let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_COURSES)) db.createObjectStore(STORE_COURSES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_HANDLES)) db.createObjectStore(STORE_HANDLES);
      if (!db.objectStoreNames.contains(STORE_PROGRESS)) db.createObjectStore(STORE_PROGRESS);
      if (!db.objectStoreNames.contains(STORE_SETTINGS)) db.createObjectStore(STORE_SETTINGS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function idbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T>(storeName: string, value: T, key?: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const req = key !== undefined ? store.put(value, key) : store.put(value);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    const req = tx.objectStore(storeName).delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result || []) as T[]);
    req.onerror = () => reject(req.error);
  });
}

async function idbGetAllEntries<T>(storeName: string): Promise<Record<string, T>> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const out: Record<string, T> = {};
    const req = store.openCursor();
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        out[String(cursor.key)] = cursor.value as T;
        cursor.continue();
      } else {
        resolve(out);
      }
    };
    req.onerror = () => reject(req.error);
  });
}

// ---------------------------------------------------------------------------
// File System Access API Handle Traversal & Permission Helpers
// ---------------------------------------------------------------------------
export interface CollectedFileEntry {
  relPath: string; // normalized forward-slash path relative to course root
  file: File;
}

type DirectoryHandleWithExtras = FileSystemDirectoryHandle & {
  entries: () => AsyncIterable<[string, FileSystemHandle]>;
  queryPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<PermissionState>;
};

export function supportsDirectoryPicker(): boolean {
  return typeof window !== 'undefined' && typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function';
}

async function ensureHandlePermission(
  handle: DirectoryHandleWithExtras,
  promptUser: boolean
): Promise<boolean> {
  if (!handle.queryPermission) return true;
  try {
    const perm = await handle.queryPermission({ mode: 'read' });
    if (perm === 'granted') return true;
    if (!promptUser || !handle.requestPermission) return false;
    const req = await handle.requestPermission({ mode: 'read' });
    return req === 'granted';
  } catch {
    return false;
  }
}

async function walkDirectoryHandle(
  handle: DirectoryHandleWithExtras,
  prefix = ''
): Promise<CollectedFileEntry[]> {
  const results: CollectedFileEntry[] = [];
  for await (const [name, entry] of handle.entries()) {
    if (IGNORED_NAMES.has(name) || name.startsWith('.')) continue;
    const relPath = prefix ? `${prefix}/${name}` : name;
    if (entry.kind === 'directory') {
      const sub = await walkDirectoryHandle(entry as DirectoryHandleWithExtras, relPath);
      results.push(...sub);
    } else if (entry.kind === 'file') {
      try {
        const file = await (entry as FileSystemFileHandle).getFile();
        results.push({ relPath, file });
      } catch {
        // skip unreadable file
      }
    }
  }
  return results;
}

// ---------------------------------------------------------------------------
// Course Builder from Flat Collected File Entries
// ---------------------------------------------------------------------------
interface InternalVideo extends VideoItem {
  leadingNumber: number | null;
}
interface InternalResource extends ResourceItem {
  leadingNumber: number | null;
  stem: string;
}

function buildCourseFromEntries(
  courseRootName: string,
  entries: CollectedFileEntry[],
  existingCourse: Course | null = null,
  customTitle?: string
): { course: Course; fileMap: Map<string, File> } {
  const courseId = existingCourse?.id || stableId('course', `local:${courseRootName}`);
  const title =
    (customTitle && customTitle.trim()) ||
    existingCourse?.customTitle ||
    cleanDisplayTitle(courseRootName);

  const fileMap = new Map<string, File>();
  const allVideos: InternalVideo[] = [];
  const allResources: InternalResource[] = [];
  const allSubtitles: Array<SubtitleItem & { dirRel: string; stem: string }> = [];
  const sectionMap = new Map<
    string,
    {
      id: string;
      title: string;
      shortTitle: string;
      relPath: string;
      parentRelPath: string | null;
      depth: number;
      videos: InternalVideo[];
      resources: InternalResource[];
    }
  >();

  // Sort entries naturally so modules and lessons are ordered properly
  const sorted = [...entries].sort((a, b) => naturalCompare(a.relPath, b.relPath));

  // First pass: identify which folders are resource folders (without videos inside)
  const dirHasVideos = new Set<string>();
  for (const e of sorted) {
    const ext = getExt(e.file.name);
    if (VIDEO_EXTENSIONS.has(ext)) {
      let dir = getDirName(e.relPath);
      while (true) {
        dirHasVideos.add(dir);
        if (!dir) break;
        dir = getDirName(dir);
      }
    }
  }

  function resolveSectionRel(fileRelPath: string): { sectionRel: string; inResourceDir: boolean } {
    const dir = getDirName(fileRelPath);
    if (!dir) return { sectionRel: '', inResourceDir: false };
    const parts = dir.split('/');
    // If any ancestor segment is a resource folder AND that folder subtree has no videos,
    // attach those resources to the parent module section!
    for (let i = 0; i < parts.length; i++) {
      if (isResourceFolderName(parts[i])) {
        const resDirRel = parts.slice(0, i + 1).join('/');
        if (!dirHasVideos.has(resDirRel)) {
          return {
            sectionRel: parts.slice(0, i).join('/'),
            inResourceDir: true,
          };
        }
      }
    }
    return { sectionRel: dir, inResourceDir: false };
  }

  function ensureSection(sectionRel: string) {
    const key = sectionRel || '__root__';
    if (!sectionMap.has(key)) {
      const parts = sectionRel ? sectionRel.split('/') : [];
      sectionMap.set(key, {
        id: stableId('sec', `${courseId}:${key}`),
        title: key === '__root__' ? 'Course Overview' : parts.map(cleanDisplayTitle).join(' / '),
        shortTitle: key === '__root__' ? 'Course Overview' : cleanDisplayTitle(parts[parts.length - 1]),
        relPath: key === '__root__' ? '' : sectionRel,
        parentRelPath: key === '__root__' ? null : getDirName(sectionRel),
        depth: parts.length,
        videos: [],
        resources: [],
      });
    }
    return sectionMap.get(key)!;
  }

  for (const entry of sorted) {
    const { relPath, file } = entry;
    fileMap.set(relPath, file);
    const ext = getExt(file.name);
    const { sectionRel, inResourceDir } = resolveSectionRel(relPath);

    if (VIDEO_EXTENSIONS.has(ext) && !inResourceDir) {
      const sec = ensureSection(sectionRel);
      const vid: InternalVideo = {
        id: stableId('vid', `${courseId}:${relPath}`),
        courseId,
        sectionId: sec.id,
        sectionTitle: sec.title,
        sectionShortTitle: sec.shortTitle,
        title: cleanDisplayTitle(file.name),
        fileName: file.name,
        relPath,
        ext,
        size: file.size,
        mtimeMs: file.lastModified,
        subtitles: [],
        resources: [],
        index: allVideos.length,
        leadingNumber: getLeadingNumber(file.name),
      };
      sec.videos.push(vid);
      allVideos.push(vid);
    } else if (SUBTITLE_EXTENSIONS.has(ext)) {
      allSubtitles.push({
        id: stableId('sub', `${courseId}:${relPath}`),
        fileName: file.name,
        relPath,
        ext,
        label: inferSubtitleLabel(file.name),
        dirRel: sectionRel,
        stem: getBaseStemForMatch(file.name),
      });
    } else if (!file.name.toLowerCase().endsWith('.ini') && !file.name.toLowerCase().endsWith('.tmp')) {
      const sec = ensureSection(sectionRel);
      const res: InternalResource = {
        id: stableId('res', `${courseId}:${relPath}`),
        courseId,
        fileName: file.name,
        title: file.name,
        relPath,
        ext,
        category: getResourceCategory(ext),
        size: file.size,
        sectionRel,
        folderPath: getDirName(relPath),
        leadingNumber: getLeadingNumber(file.name),
        stem: getBaseStemForMatch(file.name),
      };
      sec.resources.push(res);
      allResources.push(res);
    }
  }

  // Match subtitles to videos
  for (const video of allVideos) {
    const videoDir = getDirName(video.relPath);
    const videoStem = getBaseStemForMatch(video.fileName);
    video.subtitles = allSubtitles
      .filter((sub) => {
        const subDir = getDirName(sub.relPath);
        const sameOrChild = subDir === videoDir || subDir.startsWith(`${videoDir}/`);
        if (!sameOrChild && sub.dirRel !== videoDir) return false;
        return sub.stem === videoStem || sub.fileName.toLowerCase().startsWith(videoStem);
      })
      .map(({ id, fileName, relPath, ext, label }) => ({ id, fileName, relPath, ext, label }));
  }

  // Match resources to specific videos
  for (const sec of sectionMap.values()) {
    for (const res of sec.resources) {
      if (sec.videos.length === 0) continue;
      const exact = sec.videos.find((v) => {
        const vStem = getBaseStemForMatch(v.fileName);
        return (
          vStem &&
          res.stem &&
          (res.stem === vStem ||
            res.stem.startsWith(`${vStem} `) ||
            res.stem.startsWith(`${vStem}-`) ||
            res.stem.startsWith(`${vStem}_`))
        );
      });
      if (exact) {
        const { leadingNumber: _ln, stem: _st, ...cleanRes } = res;
        exact.resources.push(cleanRes);
        res.matchedVideoId = exact.id;
        continue;
      }
      if (res.leadingNumber !== null) {
        const matches = sec.videos.filter((v) => v.leadingNumber === res.leadingNumber);
        if (matches.length === 1) {
          const { leadingNumber: _ln, stem: _st, ...cleanRes } = res;
          matches[0].resources.push(cleanRes);
          res.matchedVideoId = matches[0].id;
        }
      }
    }
  }

  const sections: CourseSection[] = Array.from(sectionMap.values())
    .filter((s) => s.videos.length > 0 || s.resources.length > 0)
    .map((s) => ({
      id: s.id,
      title: s.title,
      shortTitle: s.shortTitle,
      relPath: s.relPath,
      parentRelPath: s.parentRelPath,
      depth: s.depth,
      videos: s.videos.map(({ leadingNumber: _ln, ...v }) => v),
      resources: s.resources.map(({ leadingNumber: _ln, stem: _st, ...r }) => r),
    }));

  // Global index renumbering
  let idx = 0;
  let firstVideoId: string | null = null;
  let totalSize = 0;
  for (const sec of sections) {
    for (const v of sec.videos) {
      v.index = idx++;
      if (!firstVideoId) firstVideoId = v.id;
      totalSize += v.size;
    }
  }

  const coverCandidate = allResources.find((r) => {
    if (r.category !== 'image') return false;
    const base = getBaseName(r.fileName).replace(/\.[^.]+$/, '').toLowerCase();
    return (
      ['cover', 'thumbnail', 'thumb', 'poster', 'banner', 'course'].includes(base) &&
      r.relPath.split('/').length <= 2
    );
  });

  const course: Course = {
    id: courseId,
    title,
    customTitle: (customTitle && customTitle.trim()) || existingCourse?.customTitle || null,
    rootPath: `Local Folder: ${courseRootName}`,
    coverRelPath: coverCandidate?.relPath || null,
    addedAt: existingCourse?.addedAt || new Date().toISOString(),
    lastScannedAt: new Date().toISOString(),
    videoCount: idx,
    sectionCount: sections.filter((s) => s.videos.length > 0).length,
    resourceCount: allResources.length,
    totalSize,
    firstVideoId,
    sections,
  };

  return { course, fileMap };
}

function summarizeCourse(course: Course, progress: Record<string, VideoProgress>): CourseSummary {
  let watchedCount = 0;
  let totalDuration = 0;
  let watchedDuration = 0;
  let lastWatched: LastWatchedInfo | null = null;

  for (const sec of course.sections) {
    for (const v of sec.videos) {
      const p = progress[v.id];
      if (!p) continue;
      if (p.completed) watchedCount += 1;
      if (p.duration && p.duration > 0) {
        totalDuration += p.duration;
        watchedDuration += p.completed ? p.duration : Math.min(p.currentTime || 0, p.duration);
      }
      if (p.updatedAt && (!lastWatched || p.updatedAt > lastWatched.updatedAt)) {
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

function findVideo(course: Course, videoId: string): VideoItem | null {
  for (const s of course.sections) {
    const found = s.videos.find((v) => v.id === videoId);
    if (found) return found;
  }
  return null;
}

function findResource(course: Course, resourceId: string): ResourceItem | null {
  for (const s of course.sections) {
    const found = s.resources.find((r) => r.id === resourceId);
    if (found) return found;
  }
  return null;
}

function findSubtitle(course: Course, subId: string): SubtitleItem | null {
  for (const s of course.sections) {
    for (const v of s.videos) {
      const found = (v.subtitles || []).find((sub) => sub.id === subId);
      if (found) return found;
    }
  }
  return null;
}

function getOrCreateBlobUrl(key: string, file: File): string {
  const existing = blobUrlCache.get(key);
  if (existing) return existing;
  const url = URL.createObjectURL(file);
  blobUrlCache.set(key, url);
  return url;
}

async function hydrateSessionFilesForCourse(courseId: string, promptUser: boolean): Promise<boolean> {
  if (sessionFiles.has(courseId)) return true;
  const handle = await idbGet<DirectoryHandleWithExtras>(STORE_HANDLES, courseId);
  if (!handle) return false;
  const granted = await ensureHandlePermission(handle, promptUser);
  if (!granted) return false;

  const entries = await walkDirectoryHandle(handle);
  const map = new Map<string, File>();
  for (const e of entries) map.set(e.relPath, e.file);
  sessionFiles.set(courseId, map);
  return true;
}

// ---------------------------------------------------------------------------
// Public Browser Mode API
// ---------------------------------------------------------------------------
export const browserMode = {
  async pickAndAddCourseWithDirectoryPicker(customTitle?: string): Promise<{ course: Course; summary: CourseSummary }> {
    const picker = (window as unknown as {
      showDirectoryPicker: (opts?: { mode?: 'read' }) => Promise<DirectoryHandleWithExtras>;
    }).showDirectoryPicker;
    const handle = await picker({ mode: 'read' });
    const entries = await walkDirectoryHandle(handle);
    const existingCourses = await idbGetAll<Course>(STORE_COURSES);
    const courseId = stableId('course', `local:${handle.name}`);
    const existing = existingCourses.find((c) => c.id === courseId) || null;
    const { course, fileMap } = buildCourseFromEntries(handle.name, entries, existing, customTitle);

    if (course.videoCount === 0 && course.resourceCount === 0) {
      throw new Error('No videos or resource files found in this folder (or its subfolders).');
    }

    sessionFiles.set(course.id, fileMap);
    await idbPut(STORE_COURSES, course);
    await idbPut(STORE_HANDLES, handle, course.id);

    const progress = await idbGetAllEntries<VideoProgress>(STORE_PROGRESS);
    return { course, summary: summarizeCourse(course, progress) };
  },

  async addCourseFromFileList(fileList: FileList, customTitle?: string): Promise<{ course: Course; summary: CourseSummary }> {
    const files = Array.from(fileList);
    if (files.length === 0) {
      throw new Error('No files selected.');
    }

    // Derive root folder name from webkitRelativePath
    const firstRel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || files[0].name;
    const rootName = firstRel.includes('/') ? firstRel.split('/')[0] : 'Local Course';

    const entries: CollectedFileEntry[] = [];
    for (const file of files) {
      const fullRel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      const parts = fullRel.split('/');
      const stripped = parts.length > 1 ? parts.slice(1).join('/') : fullRel;
      if (!stripped || stripped.split('/').some((seg) => IGNORED_NAMES.has(seg) || seg.startsWith('.'))) {
        continue;
      }
      entries.push({ relPath: stripped, file });
    }

    const existingCourses = await idbGetAll<Course>(STORE_COURSES);
    const courseId = stableId('course', `local:${rootName}`);
    const existing = existingCourses.find((c) => c.id === courseId) || null;
    const { course, fileMap } = buildCourseFromEntries(rootName, entries, existing, customTitle);

    if (course.videoCount === 0 && course.resourceCount === 0) {
      throw new Error('No videos or resource files found in this folder (or its subfolders).');
    }

    sessionFiles.set(course.id, fileMap);
    await idbPut(STORE_COURSES, course);

    const progress = await idbGetAllEntries<VideoProgress>(STORE_PROGRESS);
    return { course, summary: summarizeCourse(course, progress) };
  },

  async getCourses(): Promise<{ courses: CourseSummary[]; settings: AppSettings }> {
    const [courses, progress, storedSettings] = await Promise.all([
      idbGetAll<Course>(STORE_COURSES),
      idbGetAllEntries<VideoProgress>(STORE_PROGRESS),
      idbGet<AppSettings>(STORE_SETTINGS, 'app'),
    ]);
    courses.sort((a, b) => (b.addedAt || '').localeCompare(a.addedAt || ''));
    return {
      courses: courses.map((c) => summarizeCourse(c, progress)),
      settings: { ...DEFAULT_SETTINGS, ...(storedSettings || {}) },
    };
  },

  async getCourse(courseId: string): Promise<{
    course: Course;
    summary: CourseSummary;
    progress: Record<string, VideoProgress>;
    settings: AppSettings;
    needsReconnect?: boolean;
  }> {
    const course = await idbGet<Course>(STORE_COURSES, courseId);
    if (!course) throw new Error('Course not found');

    // Attempt to silently hydrate files if permission is already granted
    const ready = await hydrateSessionFilesForCourse(courseId, false);
    const [allProgress, storedSettings] = await Promise.all([
      idbGetAllEntries<VideoProgress>(STORE_PROGRESS),
      idbGet<AppSettings>(STORE_SETTINGS, 'app'),
    ]);

    const courseProgress: Record<string, VideoProgress> = {};
    for (const sec of course.sections) {
      for (const v of sec.videos) {
        if (allProgress[v.id]) courseProgress[v.id] = allProgress[v.id];
      }
    }

    return {
      course,
      summary: summarizeCourse(course, allProgress),
      progress: courseProgress,
      settings: { ...DEFAULT_SETTINGS, ...(storedSettings || {}) },
      needsReconnect: !ready,
    };
  },

  async reconnectCourse(courseId: string): Promise<boolean> {
    const ok = await hydrateSessionFilesForCourse(courseId, true);
    return ok;
  },

  async hasCourseFiles(courseId: string): Promise<boolean> {
    if (sessionFiles.has(courseId)) return true;
    return hydrateSessionFilesForCourse(courseId, false);
  },

  async hasSavedHandle(courseId: string): Promise<boolean> {
    const handle = await idbGet<DirectoryHandleWithExtras>(STORE_HANDLES, courseId);
    return Boolean(handle);
  },

  async rescanCourse(courseId: string): Promise<{
    course: Course;
    summary: CourseSummary;
    progress: Record<string, VideoProgress>;
  }> {
    const existing = await idbGet<Course>(STORE_COURSES, courseId);
    if (!existing) throw new Error('Course not found');

    const handle = await idbGet<DirectoryHandleWithExtras>(STORE_HANDLES, courseId);
    if (!handle) {
      throw new Error('Please re-select this folder using "Add Course" to rescan (browser security requirement).');
    }
    const granted = await ensureHandlePermission(handle, true);
    if (!granted) {
      throw new Error('Folder access permission was denied.');
    }

    const entries = await walkDirectoryHandle(handle);
    const { course, fileMap } = buildCourseFromEntries(handle.name, entries, existing);
    sessionFiles.set(courseId, fileMap);
    await idbPut(STORE_COURSES, course);

    const allProgress = await idbGetAllEntries<VideoProgress>(STORE_PROGRESS);
    const courseProgress: Record<string, VideoProgress> = {};
    for (const sec of course.sections) {
      for (const v of sec.videos) {
        if (allProgress[v.id]) courseProgress[v.id] = allProgress[v.id];
      }
    }
    return { course, summary: summarizeCourse(course, allProgress), progress: courseProgress };
  },

  async renameCourse(courseId: string, title: string): Promise<{ summary: CourseSummary }> {
    const course = await idbGet<Course>(STORE_COURSES, courseId);
    if (!course) throw new Error('Course not found');
    course.customTitle = title.trim();
    course.title = title.trim();
    await idbPut(STORE_COURSES, course);
    const progress = await idbGetAllEntries<VideoProgress>(STORE_PROGRESS);
    return { summary: summarizeCourse(course, progress) };
  },

  async deleteCourse(courseId: string): Promise<{ ok: boolean }> {
    sessionFiles.delete(courseId);
    for (const [k, url] of blobUrlCache.entries()) {
      if (k.startsWith(`${courseId}:`)) {
        URL.revokeObjectURL(url);
        blobUrlCache.delete(k);
      }
    }
    await idbDelete(STORE_COURSES, courseId);
    await idbDelete(STORE_HANDLES, courseId);
    return { ok: true };
  },

  async bulkProgress(
    courseId: string,
    action: 'mark_all_watched' | 'reset_all'
  ): Promise<{ summary: CourseSummary; progress: Record<string, VideoProgress> }> {
    const course = await idbGet<Course>(STORE_COURSES, courseId);
    if (!course) throw new Error('Course not found');
    const now = new Date().toISOString();

    for (const sec of course.sections) {
      for (const v of sec.videos) {
        if (action === 'mark_all_watched') {
          const prev = (await idbGet<VideoProgress>(STORE_PROGRESS, v.id)) || {};
          await idbPut(
            STORE_PROGRESS,
            { ...prev, completed: true, watchedAt: prev.watchedAt || now, updatedAt: now },
            v.id
          );
        } else {
          await idbDelete(STORE_PROGRESS, v.id);
        }
      }
    }

    const allProgress = await idbGetAllEntries<VideoProgress>(STORE_PROGRESS);
    const courseProgress: Record<string, VideoProgress> = {};
    for (const sec of course.sections) {
      for (const v of sec.videos) {
        if (allProgress[v.id]) courseProgress[v.id] = allProgress[v.id];
      }
    }
    return { summary: summarizeCourse(course, allProgress), progress: courseProgress };
  },

  async saveProgress(videoId: string, payload: Partial<VideoProgress>): Promise<{ videoId: string; progress: VideoProgress }> {
    const prev = (await idbGet<VideoProgress>(STORE_PROGRESS, videoId)) || {};
    const now = new Date().toISOString();
    const next: VideoProgress = { ...prev, updatedAt: now };

    if (typeof payload.currentTime === 'number' && Number.isFinite(payload.currentTime) && payload.currentTime >= 0) {
      next.currentTime = payload.currentTime;
    }
    if (typeof payload.duration === 'number' && Number.isFinite(payload.duration) && payload.duration > 0) {
      next.duration = payload.duration;
    }
    if (typeof payload.completed === 'boolean') {
      next.completed = payload.completed;
      next.watchedAt = payload.completed ? (prev.watchedAt || now) : null;
    } else if (
      typeof next.currentTime === 'number' &&
      typeof next.duration === 'number' &&
      next.duration > 0 &&
      next.currentTime / next.duration >= 0.9
    ) {
      next.completed = true;
      next.watchedAt = prev.watchedAt || now;
    }
    if (typeof payload.notes === 'string') {
      next.notes = payload.notes;
    }

    await idbPut(STORE_PROGRESS, next, videoId);
    return { videoId, progress: next };
  },

  async saveSettings(patch: Partial<AppSettings>): Promise<{ settings: AppSettings }> {
    const prev = (await idbGet<AppSettings>(STORE_SETTINGS, 'app')) || DEFAULT_SETTINGS;
    const next = { ...DEFAULT_SETTINGS, ...prev, ...patch };
    await idbPut(STORE_SETTINGS, next, 'app');
    return { settings: next };
  },

  async getStreamUrl(courseId: string, videoId: string): Promise<string | null> {
    const course = await idbGet<Course>(STORE_COURSES, courseId);
    if (!course) return null;
    const video = findVideo(course, videoId);
    if (!video) return null;
    const fileMap = sessionFiles.get(courseId);
    const file = fileMap?.get(video.relPath);
    if (!file) return null;
    return getOrCreateBlobUrl(`${courseId}:vid:${video.relPath}`, file);
  },

  getCoverUrlSync(courseId: string, coverRelPath?: string | null): string | null {
    if (!coverRelPath) return null;
    const file = sessionFiles.get(courseId)?.get(coverRelPath);
    if (!file) return null;
    return getOrCreateBlobUrl(`${courseId}:cover:${coverRelPath}`, file);
  },

  async getSubtitleUrl(courseId: string, subId: string): Promise<string | null> {
    const course = await idbGet<Course>(STORE_COURSES, courseId);
    if (!course) return null;
    const sub = findSubtitle(course, subId);
    if (!sub) return null;
    const file = sessionFiles.get(courseId)?.get(sub.relPath);
    if (!file) return null;

    const cacheKey = `${courseId}:sub:${sub.relPath}`;
    const cached = blobUrlCache.get(cacheKey);
    if (cached) return cached;

    if (sub.ext.toLowerCase() === '.srt') {
      const raw = await file.text();
      const vtt = srtToVtt(raw);
      const blob = new Blob([vtt], { type: 'text/vtt' });
      const url = URL.createObjectURL(blob);
      blobUrlCache.set(cacheKey, url);
      return url;
    }

    return getOrCreateBlobUrl(cacheKey, file);
  },

  async getResourceUrl(courseId: string, resourceId: string): Promise<string | null> {
    const course = await idbGet<Course>(STORE_COURSES, courseId);
    if (!course) return null;
    const res = findResource(course, resourceId);
    if (!res) return null;
    const file = sessionFiles.get(courseId)?.get(res.relPath);
    if (!file) return null;
    return getOrCreateBlobUrl(`${courseId}:res:${res.relPath}`, file);
  },

  async previewResource(courseId: string, resourceId: string): Promise<{ truncated: boolean; content: string; size: number }> {
    const course = await idbGet<Course>(STORE_COURSES, courseId);
    if (!course) throw new Error('Course not found');
    const res = findResource(course, resourceId);
    if (!res) throw new Error('Resource not found');
    const file = sessionFiles.get(courseId)?.get(res.relPath);
    if (!file) throw new Error('Folder needs to be reconnected to read this file.');
    if (file.size > 1024 * 1024) {
      return {
        truncated: true,
        content: '(File is larger than 1 MB — open or download it to view.)',
        size: file.size,
      };
    }
    return { truncated: false, content: await file.text(), size: file.size };
  },
};
