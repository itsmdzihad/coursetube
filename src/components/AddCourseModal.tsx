import React, { useEffect, useState } from 'react';
import {
  Folder,
  FolderOpen,
  Film,
  ArrowUp,
  X,
  HardDrive,
  Loader2,
  Check,
  AlertCircle,
} from 'lucide-react';
import { api } from '../api';
import type { CourseSummary, FsDirectoryEntry, FsRoot } from '../types';

interface AddCourseModalProps {
  open: boolean;
  onClose: () => void;
  onAdded: (summary: CourseSummary) => void;
}

export const AddCourseModal: React.FC<AddCourseModalProps> = ({ open, onClose, onAdded }) => {
  const [roots, setRoots] = useState<FsRoot[]>([]);
  const [currentPath, setCurrentPath] = useState<string>('');
  const [parentPath, setParentPath] = useState<string | null>(null);
  const [directories, setDirectories] = useState<FsDirectoryEntry[]>([]);
  const [directVideoCount, setDirectVideoCount] = useState<number>(0);
  const [pathInput, setPathInput] = useState<string>('');
  const [customTitle, setCustomTitle] = useState<string>('');
  const [browsing, setBrowsing] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const loadDirectory = async (dirPath?: string) => {
    setBrowsing(true);
    setError(null);
    try {
      const data = await api.browseFs(dirPath);
      setCurrentPath(data.currentPath);
      setPathInput(data.currentPath);
      setParentPath(data.parentPath);
      setDirectories(data.directories);
      setDirectVideoCount(data.directVideoCount);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open folder.');
    } finally {
      setBrowsing(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setError(null);
    setCustomTitle('');
    api.getFsRoots()
      .then((res) => {
        setRoots(res.roots);
        const start = res.roots[0]?.path;
        loadDirectory(start);
      })
      .catch(() => loadDirectory());
  }, [open]);

  if (!open) return null;

  const handleSelectFolder = async (folderPath?: string) => {
    const target = (folderPath ?? pathInput).trim();
    if (!target) {
      setError('Please select or enter a folder path.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await api.addCourse(target, customTitle.trim() || undefined);
      onAdded(result.summary);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add course.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div
        className="animate-modal-in flex max-h-[88vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border-strong)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-5 py-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#ff0033]/15 text-[#ff0033]">
              <FolderOpen className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold">Add Course Folder</h2>
              <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
                Pick your local course folder — nested modules, videos, subtitles & resources are auto-detected.
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={submitting}
            className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Quick Path Bar */}
        <div
          className="border-b px-5 py-3"
          style={{
            backgroundColor: 'var(--bg-app)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadDirectory(pathInput);
            }}
            className="flex gap-2"
          >
            <button
              type="button"
              onClick={() => parentPath && loadDirectory(parentPath)}
              disabled={!parentPath || browsing}
              title="Go up one folder"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-40"
              style={{ borderColor: 'var(--border-strong)' }}
            >
              <ArrowUp className="h-4 w-4" />
            </button>
            <input
              type="text"
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder="/path/to/AI Engineering"
              className="h-9 flex-1 rounded-lg border px-3 font-mono text-xs outline-none focus:border-[#ff0033]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
            <button
              type="submit"
              disabled={browsing}
              className="h-9 rounded-lg border px-3 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border-strong)' }}
            >
              Open
            </button>
          </form>

          {/* Quick Shortcuts */}
          {roots.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {roots.map((root) => {
                const isActive = currentPath === root.path;
                return (
                  <button
                    key={root.path}
                    type="button"
                    onClick={() => loadDirectory(root.path)}
                    className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      isActive
                        ? 'bg-[#ff0033] text-white'
                        : 'hover:bg-[var(--bg-hover)]'
                    }`}
                    style={
                      !isActive
                        ? {
                            backgroundColor: 'var(--bg-elevated)',
                            color: 'var(--text-secondary)',
                          }
                        : undefined
                    }
                  >
                    <HardDrive className="h-3 w-3" />
                    {root.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Folder List */}
        <div className="min-h-[240px] flex-1 overflow-y-auto px-3 py-2">
          {browsing ? (
            <div className="flex h-48 flex-col items-center justify-center gap-2" style={{ color: 'var(--text-secondary)' }}>
              <Loader2 className="h-6 w-6 animate-spin text-[#ff0033]" />
              <span className="text-xs">Loading folders...</span>
            </div>
          ) : directories.length === 0 ? (
            <div className="flex h-48 flex-col items-center justify-center gap-2 px-4 text-center" style={{ color: 'var(--text-secondary)' }}>
              <Folder className="h-10 w-10 opacity-30" />
              <p className="text-sm font-medium">No subfolders here</p>
              {directVideoCount > 0 ? (
                <p className="text-xs text-emerald-400">
                  Found {directVideoCount} video file{directVideoCount > 1 ? 's' : ''} directly in this folder! Click &ldquo;Add This Folder&rdquo; below.
                </p>
              ) : (
                <p className="text-xs opacity-70">Go up or pick another shortcut above.</p>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {directories.map((dir) => (
                <div
                  key={dir.path}
                  className="group flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 transition-colors hover:bg-[var(--bg-hover)]"
                >
                  <button
                    type="button"
                    onClick={() => loadDirectory(dir.path)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <Folder
                      className={`h-5 w-5 shrink-0 ${
                        dir.hasVideos ? 'text-[#ff0033]' : 'text-amber-400/80'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{dir.name}</p>
                      <p className="flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                        <span>{dir.childCount} item{dir.childCount !== 1 ? 's' : ''}</span>
                        {dir.hasVideos && (
                          <span className="inline-flex items-center gap-0.5 text-emerald-400">
                            • <Film className="h-2.5 w-2.5" /> videos
                          </span>
                        )}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSelectFolder(dir.path)}
                    disabled={submitting}
                    title={`Add "${dir.name}" as a course`}
                    className="shrink-0 rounded-lg bg-[#ff0033]/15 px-2.5 py-1 text-[11px] font-semibold text-[#ff0033] opacity-0 transition-opacity hover:bg-[#ff0033] hover:text-white group-hover:opacity-100"
                  >
                    Select
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Error banner */}
        {error && (
          <div className="mx-5 mb-2 flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-400">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Footer */}
        <div
          className="flex flex-col gap-3 border-t px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
          style={{
            backgroundColor: 'var(--bg-elevated)',
            borderColor: 'var(--border-subtle)',
          }}
        >
          <div className="flex min-w-0 flex-1 flex-col gap-1">
            <input
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="Optional custom course name (defaults to folder name)"
              className="h-9 rounded-lg border px-3 text-xs outline-none focus:border-[#ff0033]"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
            {directVideoCount > 0 && (
              <span className="text-[11px] text-emerald-400">
                {directVideoCount} video{directVideoCount !== 1 ? 's' : ''} directly inside current folder
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="h-9 rounded-full px-4 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-secondary)' }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleSelectFolder(currentPath)}
              disabled={submitting || !currentPath}
              className="flex h-9 items-center gap-2 rounded-full bg-[#ff0033] px-5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-[#e6002e] disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Scanning Course...
                </>
              ) : (
                <>
                  <Check className="h-3.5 w-3.5" />
                  Add This Folder
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
