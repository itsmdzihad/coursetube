export interface SubtitleItem {
  id: string;
  fileName: string;
  relPath: string;
  ext: string;
  label: string;
}

export type ResourceCategory =
  | 'pdf'
  | 'text'
  | 'html'
  | 'image'
  | 'archive'
  | 'slides'
  | 'doc'
  | 'spreadsheet'
  | 'audio'
  | 'code'
  | 'other';

export interface ResourceItem {
  id: string;
  courseId: string;
  fileName: string;
  title: string;
  relPath: string;
  ext: string;
  category: ResourceCategory;
  size: number;
  sectionRel: string;
  folderPath: string;
  matchedVideoId?: string;
}

export interface VideoItem {
  id: string;
  courseId: string;
  sectionId: string;
  sectionTitle: string;
  sectionShortTitle: string;
  title: string;
  fileName: string;
  relPath: string;
  ext: string;
  size: number;
  mtimeMs: number;
  subtitles: SubtitleItem[];
  resources: ResourceItem[];
  index: number;
}

export interface CourseSection {
  id: string;
  title: string;
  shortTitle: string;
  relPath: string;
  parentRelPath: string | null;
  depth: number;
  videos: VideoItem[];
  resources: ResourceItem[];
}

export interface Course {
  id: string;
  title: string;
  customTitle: string | null;
  rootPath: string;
  coverRelPath: string | null;
  addedAt: string;
  lastScannedAt: string;
  videoCount: number;
  sectionCount: number;
  resourceCount: number;
  totalSize: number;
  firstVideoId: string | null;
  sections: CourseSection[];
}

export interface LastWatchedInfo {
  videoId: string;
  videoTitle: string;
  sectionTitle: string;
  currentTime: number;
  duration: number;
  completed: boolean;
  updatedAt: string;
}

export interface CourseSummary {
  id: string;
  title: string;
  rootPath: string;
  coverRelPath: string | null;
  addedAt: string;
  lastScannedAt: string;
  videoCount: number;
  sectionCount: number;
  resourceCount: number;
  totalSize: number;
  firstVideoId: string | null;
  watchedCount: number;
  totalDuration: number;
  watchedDuration: number;
  lastWatched: LastWatchedInfo | null;
  completionPct: number;
}

export interface VideoProgress {
  currentTime?: number;
  duration?: number;
  completed?: boolean;
  watchedAt?: string | null;
  updatedAt?: string;
  notes?: string;
}

export interface AppSettings {
  playbackRate: number;
  volume: number;
  muted: boolean;
  autoplay: boolean;
  theaterMode: boolean;
  preservesPitch?: boolean;
  theme: 'dark' | 'light';
  sortMode: 'natural';
}

export interface FsRoot {
  label: string;
  path: string;
}

export interface FsDirectoryEntry {
  name: string;
  path: string;
  childCount: number;
  hasVideos: boolean;
}

export interface FsBrowseResponse {
  currentPath: string;
  parentPath: string | null;
  directVideoCount: number;
  directories: FsDirectoryEntry[];
}
