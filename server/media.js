import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { THUMB_DIR, ensureDataDirs } from './store.js';

const execFileAsync = promisify(execFile);

const MIME_TYPES = {
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.ogv': 'video/ogg',
  '.ogg': 'video/ogg',
  '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska',
  '.avi': 'video/x-msvideo',
  '.ts': 'video/mp2t',
  '.flv': 'video/x-flv',
  '.wmv': 'video/x-ms-wmv',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.markdown': 'text/plain; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jsx': 'text/plain; charset=utf-8',
  '.ts_code': 'text/plain; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.py': 'text/plain; charset=utf-8',
  '.ipynb': 'application/json; charset=utf-8',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.zip': 'application/zip',
};

export function getMimeType(filePath, isVideo = false) {
  const ext = path.extname(filePath).toLowerCase();
  if (!isVideo && ext === '.ts') return 'text/plain; charset=utf-8';
  return MIME_TYPES[ext] || 'application/octet-stream';
}

export async function streamFileWithRange(req, res, filePath, options = {}) {
  let stat;
  try {
    stat = await fs.stat(filePath);
  } catch {
    res.status(404).json({ error: 'File not found on disk' });
    return;
  }

  const fileSize = stat.size;
  const mime = getMimeType(filePath, options.isVideo);
  const range = req.headers.range;

  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'public, max-age=3600');

  if (options.download) {
    const fileName = path.basename(filePath);
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`);
  } else {
    const fileName = path.basename(filePath);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`);
  }

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : Math.min(start + 10 * 1024 * 1024 - 1, fileSize - 1);

    if (Number.isNaN(start) || start >= fileSize || end >= fileSize || start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
      return;
    }

    const chunkSize = end - start + 1;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
    res.setHeader('Content-Length', String(chunkSize));

    const stream = createReadStream(filePath, { start, end });
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
    });
    stream.pipe(res);
    req.on('close', () => stream.destroy());
    return;
  }

  res.status(200);
  res.setHeader('Content-Length', String(fileSize));
  const stream = createReadStream(filePath);
  stream.on('error', () => {
    if (!res.headersSent) res.status(500).end();
  });
  stream.pipe(res);
  req.on('close', () => stream.destroy());
}

/**
 * Convert SRT subtitle content into valid WebVTT on the fly.
 */
export function srtToVtt(srtText) {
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

let ffmpegAvailable = null;
let ffprobeAvailable = null;
const inflightThumbs = new Map();

async function checkBinary(name) {
  try {
    await execFileAsync(name, ['-version']);
    return true;
  } catch {
    return false;
  }
}

export async function getOrGenerateThumbnail(videoId, videoPath) {
  await ensureDataDirs();
  const thumbPath = path.join(THUMB_DIR, `${videoId}.jpg`);

  try {
    await fs.access(thumbPath);
    return thumbPath;
  } catch {
    // Generate below
  }

  if (ffmpegAvailable === null) ffmpegAvailable = await checkBinary('ffmpeg');
  if (!ffmpegAvailable) return null;

  if (inflightThumbs.has(videoId)) {
    return inflightThumbs.get(videoId);
  }

  const job = (async () => {
    try {
      // Grab a frame around 8 seconds in (or fallback to 1s if short video)
      const duration = await probeVideoDuration(videoPath);
      const seekSec = duration && duration > 15 ? Math.min(Math.round(duration * 0.12), 45) : duration && duration > 2 ? 1 : 0;

      await execFileAsync('ffmpeg', [
        '-y',
        '-ss', String(seekSec),
        '-i', videoPath,
        '-frames:v', '1',
        '-vf', 'scale=480:-2',
        '-q:v', '5',
        thumbPath,
      ], { timeout: 15000 });

      await fs.access(thumbPath);
      return thumbPath;
    } catch {
      return null;
    } finally {
      inflightThumbs.delete(videoId);
    }
  })();

  inflightThumbs.set(videoId, job);
  return job;
}

export async function probeVideoDuration(videoPath) {
  if (ffprobeAvailable === null) ffprobeAvailable = await checkBinary('ffprobe');
  if (!ffprobeAvailable) return null;

  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      videoPath,
    ], { timeout: 8000 });
    const val = parseFloat(stdout.trim());
    return Number.isFinite(val) && val > 0 ? val : null;
  } catch {
    return null;
  }
}
