# CourseTube — Local Course Player

A YouTube-style local course player web application built with **React 19 + TypeScript + Tailwind CSS v4 + Vite**. Works directly in the browser on **Vercel** or locally with zero backend required!

## Features

- **Works on Vercel & Localhost**: Uses the **native OS folder picker** (File System Access API with `<input webkitdirectory>` fallback) — zero uploads, zero 404s, instant playback directly from disk
- **Dark Mode Default**: YouTube Dark (`#0f0f0f`) theme by default with a Light/Dark toggle in the header
- **Custom Course Names**: Set a custom course name when adding a folder and rename anytime from the Dashboard card menu or Player sidebar
- **Smart Recursive Scanner**: Auto-detects nested modules, parallel folders, `Resources` folders, and `.vtt`/`.srt` subtitles (`.srt` converted to WebVTT in-browser!)
- **Natural Numeric Sorting**: `Lesson 2` always comes before `Lesson 10`
- **YouTube-Style Video Player**:
  - Playback speed from `0.5x` up to `3x` (including `2x`)
  - Automatic sync repair for H.264/AAC MKV lessons with repeated timestamp gaps. A browser worker checks the first 30 seconds and, if needed, prepares a temporary MP4 without re-encoding or changing the source file. Large lessons can take a few seconds to open.
  - Next / Previous video buttons + Auto-play Next countdown
  - Volume slider, Mute, Fullscreen, Theater Mode, Picture-in-Picture, Subtitles/CC
  - Full keyboard shortcuts (`Space`/`K`, `←`/`→`, `J`/`L`, `M`, `F`, `T`, `C`, `<`/`>`, `Shift+N`/`P`, `0`–`9`)
- **Auto-Resume & Watched Tracking**: Persisted locally in **IndexedDB** (`coursetube-browser-db`) — resumes from the exact second you paused, with emerald checkmarks & progress bars on completed lessons
- **Resources & Notes**: Inline preview for PDFs, Markdown, text, code, images, HTML, and audio + per-video notes

## Run Locally

```bash
npm install
npm run dev
```

Or build for production:

```bash
npm run build
```

An optional local Express server is also included under `server/` (`npm start`) if you want server-side streaming/thumbnails.
