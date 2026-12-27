# CourseTube — Local Course Player

A YouTube-style local course player web application built with **React 19 + TypeScript + Tailwind CSS v4 + Vite** and a lightweight **Node.js + Express** local streaming server.

## Features

- **Dark Mode Default** (YouTube Dark `#0f0f0f` theme with optional Light Mode toggle in header, persisted across reloads)
- **Visual Folder Picker**: Browse your local folders (or paste a path) — automatically detects deeply nested modules, parallel video folders, subtitles (`.vtt` / `.srt` auto-converted), and `Resources` folders/files
- **Natural Numeric Sorting**: `Lesson 2` always comes before `Lesson 10`
- **YouTube-Style Video Player**:
  - Instant seeking with HTTP `206 Partial Content` streaming
  - Playback speed from `0.5x` up to `3x` (including `2x`)
  - Previous / Next video buttons + Auto-play Next countdown
  - Volume slider, Mute, Fullscreen, Picture-in-Picture, Theater Mode
  - Subtitle/CC selector (supports `.vtt` and `.srt`)
  - Full keyboard shortcuts (`Space`/`K`, `←`/`→`, `J`/`L`, `M`, `F`, `T`, `C`, `<`/`>`, `Shift+N`/`P`, `0`–`9`)
- **Auto-Resume Playback**: Automatically resumes every video from the exact second you paused or closed the tab
- **Watched Tracking**: Color-marked completed videos (emerald checkmark & tint), red/green progress bars under thumbnails, and course completion bars on the dashboard
- **Resources & Notes**: Inline preview for PDFs, Markdown, text, code, images, HTML, and audio + per-video notes saved locally to `data/store.json`
- **Auto Thumbnails & Durations**: Uses `ffmpeg`/`ffprobe` (when installed) to lazily cache thumbnails and durations

## Run

```bash
cd course-player
npm install
npm run build
npm start
```

Open **http://localhost:4321** in your browser.

For development with hot reload:

```bash
npm run dev
```

Open **http://localhost:5173**.
