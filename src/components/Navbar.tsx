import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, CircleHelp, FolderOpen, ListVideo, Moon, Plus, RefreshCw, Search, ShieldCheck, Sun, X } from 'lucide-react';
import { Dialog } from './Dialog';

interface NavbarProps {
  empty: boolean;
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
  empty,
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
  const search = useRef<HTMLInputElement>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const inCourse = Boolean(activeCourseTitle);
  const themeLabel = theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode';
  const searchLabel = inCourse ? 'Search lessons and resources' : 'Search courses';

  useEffect(() => setSearchOpen(false), [inCourse]);
  useEffect(() => {
    if (searchOpen) search.current?.focus();
  }, [searchOpen]);
  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      if (event.key !== '/' || !search.current || event.ctrlKey || event.metaKey || event.altKey ||
          document.querySelector('dialog[open], :fullscreen') ||
          (event.target as HTMLElement)?.closest?.('input, textarea, [contenteditable]')) return;
      event.preventDefault();
      setSearchOpen(true);
      search.current.focus();
    };
    window.addEventListener('keydown', focusSearch);
    return () => window.removeEventListener('keydown', focusSearch);
  }, []);

  const closeSearch = () => {
    onSearchChange('');
    setSearchOpen(false);
    search.current?.blur();
  };

  return (
    <header className="top-bar">
      <nav className={`shell navbar ${searchOpen ? 'search-open' : ''}`} aria-label="Main">
        <div className="brand-group">
          {inCourse && (
            <button className="icon-btn" title="Back to library" aria-label="Back to library" onClick={onGoHome}>
              <ArrowLeft size={20} />
            </button>
          )}
          <button className="wordmark" onClick={onGoHome} aria-label="CourseTube home">
            <span className="brand-mark"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5.5Q7 3.5 9 4.6L20 11Q21.7 12 20 13L9 19.4Q7 20.5 7 18.5Z" /></svg></span>
            <span>CourseTube</span>
          </button>
        </div>
        {!empty && (
          <div className="search-box">
            <Search size={18} />
            <input
              ref={search} placeholder={searchLabel} aria-label={searchLabel}
              value={searchQuery} onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Escape') closeSearch(); }}
            />
            {!searchQuery && <kbd>/</kbd>}
            <button className={`icon-btn ${searchQuery ? '' : 'mobile-only'}`} aria-label="Close search" onClick={closeSearch}>
              <X size={17} />
            </button>
          </div>
        )}
        <div className="nav-actions">
          {empty ? (
            <button className="pill help-btn" aria-label="How it works" onClick={() => setHelpOpen(true)}>
              <CircleHelp size={18} /><span>How it works</span>
            </button>
          ) : (
            <>
              <button className="mobile-only icon-btn" aria-label={searchLabel} onClick={() => setSearchOpen(true)}><Search size={20} /></button>
              {onRescanCourse && (
                <button className="icon-btn" disabled={rescanning} onClick={onRescanCourse} title="Rescan folder" aria-label="Rescan folder">
                  <RefreshCw className={rescanning ? 'animate-spin' : ''} size={17} />
                </button>
              )}
              <button className="pill add-btn" aria-label="Add course" title="Add course" onClick={onAddCourse}>
                <Plus size={20} /><span>Add course</span>
              </button>
            </>
          )}
          <button className="icon-btn theme-button" title={themeLabel} aria-label={themeLabel} onClick={onToggleTheme}>
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={18} />}
          </button>
        </div>
      </nav>
      {helpOpen && (
        <Dialog title="How it works" onClose={() => setHelpOpen(false)}>
          <div className="help-steps">
            <p><FolderOpen /><span><b>Choose a course folder</b>Select the folder containing your videos. Subfolders become modules.</span></p>
            <p><ListVideo /><span><b>Watch at your pace</b>Open a lesson, adjust the speed, or take notes. CourseTube remembers where you stopped.</span></p>
            <p><ShieldCheck /><span><b>Keep your files local</b>Nothing gets uploaded. Progress and notes stay in this browser. If asked, reconnect the same folder.</span></p>
          </div>
          <button className="pill primary w-full" onClick={() => { setHelpOpen(false); onAddCourse(); }}>Choose folder</button>
        </Dialog>
      )}
    </header>
  );
};
