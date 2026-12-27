import type {
  AppSettings,
  Course,
  CourseSummary,
  FsBrowseResponse,
  FsRoot,
  VideoProgress,
} from './types';

async function requestJson<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options?.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export const api = {
  getCourses: () =>
    requestJson<{ courses: CourseSummary[]; settings: AppSettings }>('/api/courses'),

  addCourse: (rootPath: string, customTitle?: string) =>
    requestJson<{ course: Course; summary: CourseSummary }>('/api/courses', {
      method: 'POST',
      body: JSON.stringify({ rootPath, customTitle }),
    }),

  getCourse: (courseId: string) =>
    requestJson<{
      course: Course;
      summary: CourseSummary;
      progress: Record<string, VideoProgress>;
      settings: AppSettings;
    }>(`/api/courses/${encodeURIComponent(courseId)}`),

  rescanCourse: (courseId: string) =>
    requestJson<{
      course: Course;
      summary: CourseSummary;
      progress: Record<string, VideoProgress>;
    }>(`/api/courses/${encodeURIComponent(courseId)}/rescan`, { method: 'POST' }),

  renameCourse: (courseId: string, title: string) =>
    requestJson<{ summary: CourseSummary }>(`/api/courses/${encodeURIComponent(courseId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ title }),
    }),

  deleteCourse: (courseId: string) =>
    requestJson<{ ok: boolean }>(`/api/courses/${encodeURIComponent(courseId)}`, {
      method: 'DELETE',
    }),

  bulkProgress: (courseId: string, action: 'mark_all_watched' | 'reset_all') =>
    requestJson<{
      summary: CourseSummary;
      progress: Record<string, VideoProgress>;
    }>(`/api/courses/${encodeURIComponent(courseId)}/bulk-progress`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),

  saveProgress: (videoId: string, payload: Partial<VideoProgress>) =>
    requestJson<{ videoId: string; progress: VideoProgress }>(
      `/api/progress/${encodeURIComponent(videoId)}`,
      {
        method: 'PUT',
        body: JSON.stringify(payload),
      }
    ),

  probeDurations: (courseId: string, videoIds: string[]) =>
    requestJson<{ durations: Record<string, number> }>(
      `/api/courses/${encodeURIComponent(courseId)}/probe-durations`,
      {
        method: 'POST',
        body: JSON.stringify({ videoIds }),
      }
    ),

  saveSettings: (patch: Partial<AppSettings>) =>
    requestJson<{ settings: AppSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(patch),
    }),

  getFsRoots: () => requestJson<{ roots: FsRoot[] }>('/api/fs/roots'),

  browseFs: (dirPath?: string) =>
    requestJson<FsBrowseResponse>(
      `/api/fs/browse${dirPath ? `?path=${encodeURIComponent(dirPath)}` : ''}`
    ),

  previewResource: (courseId: string, resourceId: string) =>
    requestJson<{ truncated: boolean; content: string; size: number }>(
      `/api/resource/${encodeURIComponent(courseId)}/${encodeURIComponent(resourceId)}/preview`
    ),

  streamUrl: (courseId: string, videoId: string) =>
    `/api/stream/${encodeURIComponent(courseId)}/${encodeURIComponent(videoId)}`,

  thumbnailUrl: (courseId: string, videoId: string) =>
    `/api/thumbnail/${encodeURIComponent(courseId)}/${encodeURIComponent(videoId)}`,

  coverUrl: (courseId: string) =>
    `/api/cover/${encodeURIComponent(courseId)}`,

  subtitleUrl: (courseId: string, subId: string) =>
    `/api/subtitle/${encodeURIComponent(courseId)}/${encodeURIComponent(subId)}`,

  resourceUrl: (courseId: string, resourceId: string, download = false) =>
    `/api/resource/${encodeURIComponent(courseId)}/${encodeURIComponent(resourceId)}${download ? '?download=1' : ''}`,
};
