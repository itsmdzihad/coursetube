import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.resolve(__dirname, '..', 'data');
export const THUMB_DIR = path.join(DATA_DIR, 'thumbnails');
const STORE_PATH = path.join(DATA_DIR, 'store.json');

const DEFAULT_STORE = {
  courses: [],
  // progress keyed by videoId: { currentTime, duration, completed, watchedAt, updatedAt, notes?: string }
  progress: {},
  settings: {
    playbackRate: 1,
    volume: 1,
    muted: false,
    autoplay: true,
    theaterMode: false,
    theme: 'dark',
    sortMode: 'natural',
  },
};

let cache = null;
let writeQueue = Promise.resolve();

export async function ensureDataDirs() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await fs.mkdir(THUMB_DIR, { recursive: true });
}

export async function loadStore() {
  if (cache) return cache;
  await ensureDataDirs();
  try {
    const raw = await fs.readFile(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    cache = {
      courses: Array.isArray(parsed.courses) ? parsed.courses : [],
      progress: parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {},
      settings: { ...DEFAULT_STORE.settings, ...(parsed.settings || {}) },
    };
  } catch {
    cache = structuredClone(DEFAULT_STORE);
    await flushStore();
  }
  return cache;
}

export function flushStore() {
  const snapshot = JSON.stringify(cache, null, 2);
  writeQueue = writeQueue.then(async () => {
    await ensureDataDirs();
    const tmp = `${STORE_PATH}.tmp`;
    await fs.writeFile(tmp, snapshot, 'utf8');
    await fs.rename(tmp, STORE_PATH);
  }).catch((err) => {
    console.error('[store] write error:', err);
  });
  return writeQueue;
}

export async function updateStore(mutator) {
  const store = await loadStore();
  const result = await mutator(store);
  await flushStore();
  return result;
}
