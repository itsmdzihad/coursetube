import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';

export const VIDEO_EXTENSIONS = new Set([
  '.mp4', '.mkv', '.webm', '.mov', '.m4v', '.avi', '.ogv', '.ogg', '.ts', '.flv', '.wmv',
]);

export const SUBTITLE_EXTENSIONS = new Set(['.vtt', '.srt']);

export const RESOURCE_FOLDER_NAMES = new Set([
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

const naturalCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

export function naturalCompare(a, b) {
  return naturalCollator.compare(a, b);
}

export function makeStableId(prefix, input) {
  const hash = crypto.createHash('sha1').update(input).digest('hex').slice(0, 14);
  return `${prefix}_${hash}`;
}

function cleanDisplayTitle(rawName) {
  // Strip file extension if passed a filename
  const name = rawName.replace(/\.[^.]+$/, '');
  return name.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
}

function getLeadingNumber(name) {
  const match = name.match(/^\s*(\d+)(?:[.\-_)\s]|$)/);
  return match ? Number(match[1]) : null;
}

function getBaseStemForMatch(filename) {
  // Strip extension and common language suffixes like .en, .bn, _en, etc.
  const withoutExt = filename.replace(/\.[^.]+$/, '');
  return withoutExt.replace(/[._-](en|eng|bn|ben|hi|es|fr|de|ar|pt|ru|zh|ja|ko|en-us|en-gb|auto|cc)$/i, '').toLowerCase().trim();
}

function getResourceCategory(ext) {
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

function isResourceFolderName(folderName) {
  const lower = folderName.toLowerCase().trim();
  if (RESOURCE_FOLDER_NAMES.has(lower)) return true;
  // Also match names like "01 - Resources", "Lecture Resources", "Class Notes", "Source Code"
  return /\b(resources?|materials?|slides?|attachments?|handouts?|downloads?|source\s*code|workbooks?)\b/i.test(lower);
}

/**
 * Check whether a directory contains any video files directly or inside nested folders.
 */
async function safeReadDir(dirPath) {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    return entries
      .filter((e) => !IGNORED_NAMES.has(e.name) && !e.name.startsWith('.'))
      .sort((a, b) => naturalCompare(a.name, b.name));
  } catch {
    return [];
  }
}

async function collectFilesRecursively(dirPath, maxDepth = 6, depth = 0) {
  if (depth > maxDepth) return [];
  const entries = await safeReadDir(dirPath);
  const results = [];
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      const nested = await collectFilesRecursively(full, maxDepth, depth + 1);
      results.push(...nested);
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

/**
 * Scan a course root folder and produce a structured course object:
 * - Supports arbitrary nesting depth (Course / Section / Sub-section / video.mp4)
 * - Parallel folders and standalone root videos
 * - Automatic detection of Resource folders and per-video / per-section resource files
 * - Automatic subtitle matching (.vtt / .srt)
 */
export async function scanCourseFolder(rootPath, existingCourse = null) {
  const resolvedRoot = path.resolve(rootPath);
  const stat = await fs.stat(resolvedRoot);
  if (!stat.isDirectory()) {
    throw new Error(`Not a directory: ${resolvedRoot}`);
  }

  const courseId = existingCourse?.id || makeStableId('course', resolvedRoot);
  const courseTitle = existingCourse?.customTitle || cleanDisplayTitle(path.basename(resolvedRoot));

  const allVideos = [];
  const allSubtitles = [];
  const allResources = [];
  const sectionMap = new Map(); // relDir -> section metadata

  async function ensureSection(sectionRelPath, labelPath) {
    const key = sectionRelPath || '__root__';
    if (!sectionMap.has(key)) {
      sectionMap.set(key, {
        id: makeStableId('sec', `${courseId}:${key}`),
        title: key === '__root__' ? 'Course Overview' : labelPath.split(' / ').map(cleanDisplayTitle).join(' / '),
        shortTitle: key === '__root__' ? 'Course Overview' : cleanDisplayTitle(path.basename(sectionRelPath)),
        relPath: key === '__root__' ? '' : sectionRelPath,
        parentRelPath: key === '__root__' ? null : path.dirname(sectionRelPath) === '.' ? '' : path.dirname(sectionRelPath),
        depth: key === '__root__' ? 0 : sectionRelPath.split(path.sep).length,
        order: sectionMap.size,
        videos: [],
        resources: [],
      });
    }
    return sectionMap.get(key);
  }

  async function walk(currentDir, currentSectionRel, currentLabelPath, inResourceFolder = false) {
    const entries = await safeReadDir(currentDir);
    const subdirs = entries.filter((e) => e.isDirectory());
    const files = entries.filter((e) => e.isFile());

    // Partition files in this directory
    const localVideos = [];
    const localSubs = [];
    const localResources = [];

    for (const file of files) {
      const fullPath = path.join(currentDir, file.name);
      const ext = path.extname(file.name).toLowerCase();
      let fileStat;
      try {
        fileStat = await fs.stat(fullPath);
      } catch {
        continue;
      }

      if (VIDEO_EXTENSIONS.has(ext) && !inResourceFolder) {
        localVideos.push({ name: file.name, fullPath, ext, size: fileStat.size, mtimeMs: fileStat.mtimeMs });
      } else if (SUBTITLE_EXTENSIONS.has(ext)) {
        localSubs.push({ name: file.name, fullPath, ext, size: fileStat.size });
      } else if (!file.name.toLowerCase().endsWith('.ini') && !file.name.toLowerCase().endsWith('.tmp')) {
        // Treat images named like cover/thumbnail/poster as potential cover art, still keep in resources unless root cover
        localResources.push({ name: file.name, fullPath, ext, size: fileStat.size });
      }
    }

    // If this folder has videos, ensure its section exists
    if (localVideos.length > 0) {
      const section = await ensureSection(currentSectionRel, currentLabelPath);
      for (const v of localVideos) {
        const relPath = path.relative(resolvedRoot, v.fullPath);
        const videoObj = {
          id: makeStableId('vid', `${courseId}:${relPath}`),
          courseId,
          sectionId: section.id,
          sectionTitle: section.title,
          sectionShortTitle: section.shortTitle,
          title: cleanDisplayTitle(v.name),
          fileName: v.name,
          relPath,
          absPath: v.fullPath,
          ext: v.ext,
          size: v.size,
          mtimeMs: v.mtimeMs,
          leadingNumber: getLeadingNumber(v.name),
          subtitles: [],
          resources: [],
          order: allVideos.length,
        };
        section.videos.push(videoObj);
        allVideos.push(videoObj);
      }
    }

    for (const s of localSubs) {
      const relPath = path.relative(resolvedRoot, s.fullPath);
      const subObj = {
        id: makeStableId('sub', `${courseId}:${relPath}`),
        fileName: s.name,
        relPath,
        absPath: s.fullPath,
        ext: s.ext,
        dirRel: currentSectionRel,
        stem: getBaseStemForMatch(s.name),
        label: inferSubtitleLabel(s.name),
      };
      allSubtitles.push(subObj);
    }

    for (const r of localResources) {
      const relPath = path.relative(resolvedRoot, r.fullPath);
      const resObj = {
        id: makeStableId('res', `${courseId}:${relPath}`),
        courseId,
        fileName: r.name,
        title: r.name,
        relPath,
        absPath: r.fullPath,
        ext: r.ext,
        category: getResourceCategory(r.ext),
        size: r.size,
        sectionRel: currentSectionRel,
        folderPath: path.relative(resolvedRoot, currentDir),
        inResourceFolder,
        leadingNumber: getLeadingNumber(r.name),
        stem: getBaseStemForMatch(r.name),
      };
      allResources.push(resObj);
      const section = await ensureSection(currentSectionRel, currentLabelPath);
      section.resources.push(resObj);
    }

    // Recurse into subdirectories
    for (const sub of subdirs) {
      const subFull = path.join(currentDir, sub.name);
      const subRel = path.relative(resolvedRoot, subFull);
      const looksLikeResourceDir = inResourceFolder || isResourceFolderName(sub.name);

      if (looksLikeResourceDir) {
        // Keep resources attached to their parent section so video-adjacent Resource folders appear right with that module!
        // Still check if a "Resources" folder surprisingly contains videos — if it does, treat it as a normal folder!
        const peekFiles = await collectFilesRecursively(subFull, 2);
        const hasVideosInside = peekFiles.some((f) => VIDEO_EXTENSIONS.has(path.extname(f).toLowerCase()));
        if (hasVideosInside && !inResourceFolder) {
          const nextLabel = currentLabelPath ? `${currentLabelPath} / ${sub.name}` : sub.name;
          await walk(subFull, subRel, nextLabel, false);
        } else {
          await walk(subFull, currentSectionRel, currentLabelPath, true);
        }
      } else {
        const nextLabel = currentLabelPath ? `${currentLabelPath} / ${sub.name}` : sub.name;
        await walk(subFull, subRel, nextLabel, false);
      }
    }
  }

  await walk(resolvedRoot, '', '', false);

  // Match subtitles to videos
  for (const video of allVideos) {
    const videoDir = path.dirname(video.relPath) === '.' ? '' : path.dirname(video.relPath);
    const videoStem = getBaseStemForMatch(video.fileName);

    const matchedSubs = allSubtitles.filter((sub) => {
      const subDir = path.dirname(sub.relPath) === '.' ? '' : path.dirname(sub.relPath);
      const sameOrChildDir = subDir === videoDir || subDir.startsWith(`${videoDir}${path.sep}`);
      if (!sameOrChildDir && sub.dirRel !== videoDir) return false;
      return sub.stem === videoStem || sub.fileName.toLowerCase().startsWith(videoStem);
    });

    video.subtitles = matchedSubs.map((s) => ({
      id: s.id,
      fileName: s.fileName,
      relPath: s.relPath,
      ext: s.ext,
      label: s.label,
    }));
  }

  // Match resources to specific videos when their stem or leading number matches in the same section
  for (const section of sectionMap.values()) {
    for (const res of section.resources) {
      if (section.videos.length === 0) continue;
      const exactMatch = section.videos.find((v) => {
        const vStem = getBaseStemForMatch(v.fileName);
        return vStem && res.stem && (res.stem === vStem || res.stem.startsWith(`${vStem} `) || res.stem.startsWith(`${vStem}-`) || res.stem.startsWith(`${vStem}_`));
      });
      if (exactMatch) {
        exactMatch.resources.push(stripInternalResourceFields(res));
        res.matchedVideoId = exactMatch.id;
        continue;
      }
      if (res.leadingNumber !== null) {
        const numMatches = section.videos.filter((v) => v.leadingNumber === res.leadingNumber);
        if (numMatches.length === 1) {
          numMatches[0].resources.push(stripInternalResourceFields(res));
          res.matchedVideoId = numMatches[0].id;
        }
      }
    }
  }

  // Build ordered sections list (only sections with videos OR resources)
  const sections = Array.from(sectionMap.values())
    .filter((s) => s.videos.length > 0 || s.resources.length > 0)
    .map((s) => ({
      id: s.id,
      title: s.title,
      shortTitle: s.shortTitle,
      relPath: s.relPath,
      parentRelPath: s.parentRelPath,
      depth: s.depth,
      videos: s.videos.map(stripInternalVideoFields),
      resources: s.resources.map(stripInternalResourceFields),
    }));

  // Compute global playlist order
  const flatVideos = [];
  for (const sec of sections) {
    for (const v of sec.videos) {
      v.index = flatVideos.length;
      flatVideos.push(v);
    }
  }

  // Pick a course cover image if one exists in root (cover.jpg, thumbnail.png, etc.)
  let coverRelPath = null;
  const coverCandidate = allResources.find((r) => {
    if (r.category !== 'image') return false;
    const lower = path.basename(r.fileName, r.ext).toLowerCase();
    return ['cover', 'thumbnail', 'thumb', 'poster', 'banner', 'course'].includes(lower) &&
      (path.dirname(r.relPath) === '.' || path.dirname(r.relPath).split(path.sep).length <= 1);
  });
  if (coverCandidate) {
    coverRelPath = coverCandidate.relPath;
  }

  const totalSize = flatVideos.reduce((acc, v) => acc + v.size, 0);

  return {
    id: courseId,
    title: courseTitle,
    customTitle: existingCourse?.customTitle || null,
    rootPath: resolvedRoot,
    coverRelPath,
    addedAt: existingCourse?.addedAt || new Date().toISOString(),
    lastScannedAt: new Date().toISOString(),
    videoCount: flatVideos.length,
    sectionCount: sections.filter((s) => s.videos.length > 0).length,
    resourceCount: allResources.length,
    totalSize,
    sections,
    // Keep lightweight index map for lookups inside server
    firstVideoId: flatVideos[0]?.id || null,
  };
}

function inferSubtitleLabel(fileName) {
  const base = fileName.replace(/\.[^.]+$/, '');
  const langMatch = base.match(/[._-](en|eng|bn|ben|hi|es|fr|de|ar|pt|ru|zh|ja|ko|en-us|en-gb)$/i);
  if (!langMatch) return 'English / Default';
  const code = langMatch[1].toLowerCase();
  const labels = {
    en: 'English', eng: 'English', 'en-us': 'English (US)', 'en-gb': 'English (UK)',
    bn: 'বাংলা', ben: 'বাংলা', hi: 'Hindi', es: 'Spanish', fr: 'French',
    de: 'German', ar: 'Arabic', pt: 'Portuguese', ru: 'Russian', zh: 'Chinese',
    ja: 'Japanese', ko: 'Korean',
  };
  return labels[code] || code.toUpperCase();
}

function stripInternalVideoFields(v) {
  const { absPath, leadingNumber, order, ...rest } = v;
  return rest;
}

function stripInternalResourceFields(r) {
  const { absPath, leadingNumber, stem, inResourceFolder, ...rest } = r;
  return rest;
}

/**
 * Safely resolve a relative path inside a course root, preventing path traversal.
 */
export function resolveSafeCourseFile(courseRoot, relPath) {
  const root = path.resolve(courseRoot);
  const target = path.resolve(root, relPath);
  if (target === root || target.startsWith(root + path.sep)) {
    return target;
  }
  return null;
}
