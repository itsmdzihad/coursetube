import React from 'react';
import {
  FolderPlus,
  Search,
  Sun,
  Moon,
  ChevronLeft,
  X,
  RefreshCw,
} from 'lucide-react';

interface NavbarProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onAddCourse: () => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  activeCourseTitle?: string | null;
  onGoHome: () => void;
  onRescanCourse?: () => void;
  rescanning?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  theme,
  onToggleTheme,
  onAddCourse,
  searchQuery,
  onSearchChange,
  activeCourseTitle,
  onGoHome,
  onRescanCourse,
  rescanning,
}) => {
  return (
    <header
      className="sticky top-0 z-40 h-14 border-b backdrop-blur-md transition-colors"
      style={{
        backgroundColor: 'var(--bg-overlay)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="mx-auto flex h-full max-w-[1920px] items-center justify-between gap-3 px-4">
        {/* Left: Logo / Back */}
        <div className="flex min-w-0 items-center gap-2.5">
          {activeCourseTitle && (
            <button
              onClick={onGoHome}
              title="Back to Dashboard"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors hover:bg-[var(--bg-hover)]"
              style={{ color: 'var(--text-primary)' }}
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}
          <button
            onClick={onGoHome}
            className="flex shrink-0 items-center gap-2 rounded-lg py-1 pr-2 transition-opacity hover:opacity-90"
          >
            <span className="flex h-7 w-9 items-center justify-center rounded-lg bg-[#ff0033] shadow-sm shadow-[#ff0033]/30">
              <svg viewBox="0 0 24 24" className="h-4 w-4 fill-white">
                <polygon points="9,6 19,12 9,18" />
              </svg>
            </span>
            <span className="text-[17px] font-bold tracking-tight">
              Course<span className="text-[#ff0033]">Tube</span>
            </span>
          </button>

          {activeCourseTitle && (
            <div className="hidden min-w-0 items-center gap-2 border-l pl-3 md:flex" style={{ borderColor: 'var(--border-subtle)' }}>
              <span className="truncate text-sm font-medium" style={{ color: 'var(--text-secondary)' }}>
                {activeCourseTitle}
              </span>
            </div>
          )}
        </div>

        {/* Center: Search */}
        <div className="flex max-w-xl flex-1 items-center justify-center">
          <div
            className="relative flex h-9 w-full items-center rounded-full border transition-colors focus-within:border-[#3ea6ff]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border-strong)',
            }}
          >
            <Search className="ml-3.5 h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={
                activeCourseTitle
                  ? 'Search videos or resources in this course...'
                  : 'Search courses...'
              }
              className="h-full w-full bg-transparent px-3 text-sm outline-none placeholder:text-[var(--text-muted)]"
              style={{ color: 'var(--text-primary)' }}
            />
            {searchQuery && (
              <button
                onClick={() => onSearchChange('')}
                className="mr-2 flex h-6 w-6 items-center justify-center rounded-full hover:bg-[var(--bg-hover)]"
                style={{ color: 'var(--text-secondary)' }}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex shrink-0 items-center gap-2">
          {onRescanCourse && (
            <button
              onClick={onRescanCourse}
              disabled={rescanning}
              title="Rescan folder for new videos or resources"
              className="flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors hover:bg-[var(--bg-hover)] disabled:opacity-50"
              style={{
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${rescanning ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Rescan</span>
            </button>
          )}

          <button
            onClick={onAddCourse}
            className="flex h-9 items-center gap-1.5 rounded-full bg-[#ff0033] px-3.5 text-xs font-semibold text-white shadow-sm transition-all hover:bg-[#e6002e] active:scale-[0.98] sm:text-sm"
          >
            <FolderPlus className="h-4 w-4" />
            <span className="hidden sm:inline">Add Course</span>
          </button>

          <button
            onClick={onToggleTheme}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            className="flex h-9 w-9 items-center justify-center rounded-full border transition-colors hover:bg-[var(--bg-hover)]"
            style={{
              borderColor: 'var(--border-subtle)',
              color: 'var(--text-primary)',
            }}
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4 text-slate-700" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
};
