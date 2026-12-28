export interface TimingGap {
  at: number; // original timestamp of the first frame after the gap, in seconds
  shift: number; // cumulative empty time removed through this frame
}

export function toPlaybackTime(time: number, gaps: TimingGap[]) {
  let low = 0;
  let high = gaps.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (gaps[mid].at <= time) low = mid + 1;
    else high = mid;
  }
  const mapped = time - (low ? gaps[low - 1].shift : 0);
  // A subtitle or saved position can fall inside the empty interval.
  return low < gaps.length ? Math.min(mapped, gaps[low].at - gaps[low].shift) : mapped;
}

export function formatTime(seconds: number | undefined | null): string {
  if (!seconds || !Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatDurationHuman(seconds: number | undefined | null): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '—';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m`;
  return `${total}s`;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`;
}

export function formatRelativeTime(isoDate: string | undefined): string {
  if (!isoDate) return '';
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return 'Just now';
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  if (days < 30) return `${days}d ago`;
  return new Date(isoDate).toLocaleDateString();
}

const covers = ['ember', 'tide', 'alpine', 'solstice', 'lilac', 'dawn'];

export function getFallbackCover(index: number): string {
  return `/covers/${covers[index % covers.length]}.webp`;
}

export function getVideoProgressPercent(
  currentTime?: number,
  duration?: number,
  completed?: boolean
): number {
  if (completed) return 100;
  if (!currentTime || !duration || duration <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((currentTime / duration) * 100)));
}
