import { browserMode } from './browserMode';
import type { AppSettings, VideoProgress } from './types';

/**
 * Unified API powered by the native OS folder picker (File System Access API
 * with <input webkitdirectory> fallback) and persistent IndexedDB storage.
 * Works identically on Vercel, any static host, and localhost with zero setup.
 */
export const api = {
  pickCourseFolder: (customTitle?: string) =>
    browserMode.pickAndAddCourseWithDirectoryPicker(customTitle),

  addCourseFromFiles: (files: FileList, customTitle?: string) =>
    browserMode.addCourseFromFileList(files, customTitle),

  getCourses: () => browserMode.getCourses(),

  getCourse: (courseId: string) => browserMode.getCourse(courseId),

  reconnectCourse: (courseId: string) => browserMode.reconnectCourse(courseId),

  hasSavedHandle: (courseId: string) => browserMode.hasSavedHandle(courseId),

  rescanCourse: (courseId: string) => browserMode.rescanCourse(courseId),

  renameCourse: (courseId: string, title: string) =>
    browserMode.renameCourse(courseId, title),

  deleteCourse: (courseId: string) => browserMode.deleteCourse(courseId),

  bulkProgress: (courseId: string, action: 'mark_all_watched' | 'reset_all') =>
    browserMode.bulkProgress(courseId, action),

  saveProgress: (videoId: string, payload: Partial<VideoProgress>) =>
    browserMode.saveProgress(videoId, payload),

  saveSettings: (patch: Partial<AppSettings>) => browserMode.saveSettings(patch),

  getVideoFile: (courseId: string, videoId: string) =>
    browserMode.getVideoFile(courseId, videoId),

  getCoverUrlSync: (courseId: string, coverRelPath?: string | null) =>
    browserMode.getCoverUrlSync(courseId, coverRelPath),

  getSubtitleUrl: (courseId: string, subId: string) =>
    browserMode.getSubtitleUrl(courseId, subId),

  getResourceUrl: (courseId: string, resourceId: string) =>
    browserMode.getResourceUrl(courseId, resourceId),

  previewResource: (courseId: string, resourceId: string) =>
    browserMode.previewResource(courseId, resourceId),
};
