# Animated ASCII Portrait

Turn any photograph into a **living, glowing, interactive portrait rendered with ASCII characters** on an HTML5 `<canvas>` — running 100% locally in your browser with zero uploads and zero servers.

Inspired by [aiwithaarzoo/animated-ASCII-portrait](https://github.com/aiwithaarzoo/animated-ASCII-portrait).

## Features

- **100% Private Local Processing**: Supports drag-and-drop and file selection for `JPG`, `JPEG`, `PNG`, and `WEBP` images (up to 25 MB). All pixel sampling and rendering happen strictly client-side in your browser.
- **Face-Preserving ASCII Engine**:
  - 2× supersampled image sampling with Sobel edge contour preservation and adaptive detail across facial features, hair, and background.
  - Local-contrast normalization and luminance-calibrated ramp (`" .,:;-~=+*!?%8#@0"`) to keep eyes, eyebrows, nose, lips, glasses, and facial proportions sharp and recognizable.
  - Preserves original photograph hues with subtle saturation boost and crisp dark-mode bloom.
  - Automatic border-connected background removal, edge feathering into a drifting ASCII fog backdrop, and 4×4 sub-pixel flyaway hair detection (`- / | \ ~`).
  - Automatic client-side multi-face & eye estimation on upload, plus guided **3-click Eye & Chin Calibration (`C`)** and **Landmark Guides (`D`)**.
- **Real-Time Living Animations**:
  - Cinematic camera pull-back and outward scrambling character decode reveal on load & replay (`R`).
  - Natural chest/shoulder breathing cycle anchored strictly below the chin so facial features never distort.
  - Realistic periodic blinking (with occasional double-blinks) and smooth cursor-following eye gaze.
  - Strand-segmented hair blowing naturally with adjustable wind direction & strength.
  - Cursor spotlight, rolling water-like light ripples on mouse movement, expanding shockwaves on click/tap, volumetric diagonal light beam, floating dust motes, and film grain.
- **Quality Controls, Framing & Compare Mode**:
  - **Face Detail** (`Low` / `Medium` / `High` / `Ultra`), **Character Density**, **Contrast**, **Brightness**, **Background Fade**, and **Animation Intensity**.
  - **Photo Zoom & Reposition**: Zoom (`1.0×`–`3.0×`), Drag-to-Reposition, and **Auto-Frame Face**.
  - **Before / After Compare (`B`)**: Interactive split-screen slider comparing the framed reference photo against the live 100% pure ASCII output.
  - Dark & Light (Paper) themes (`T`), **Save PNG (`S`)** high-resolution export, and **Hide UI (`H`)** full-screen mode.
  - Respects `prefers-reduced-motion: reduce`.

## Local Setup

```bash
npm install
npm run dev
```

Open `http://localhost:4173` in your browser.

### Run Tests & Production Build

```bash
npm test
npm run build
npm run preview
```

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `T` | Toggle Dark / Light theme |
| `B` | Toggle Before / After split comparison |
| `R` | Replay opening reveal animation |
| `S` | Save current portrait frame as PNG |
| `C` | Calibrate left eye, right eye, and chin (3 clicks) |
| `D` | Toggle green landmark guide overlay |
| `H` | Hide / restore floating controls |
| `Esc` | Cancel calibration or close settings popover |

## Deploy to Vercel

This project uses Vite and outputs a static bundle to `dist/` with `vercel.json` configured for clean URLs and security headers.

```bash
npx vercel --prod
```

Or import the GitHub repository directly in the [Vercel Dashboard](https://vercel.com/new):
- **Framework Preset**: Vite
- **Build Command**: `npm run build`
- **Output Directory**: `dist`

## Project Structure

```text
├── index.html                  # Semantic entry & floating studio UI
├── vercel.json                 # Vercel static config & security headers
├── package.json                # Scripts (dev, build, preview, test)
├── src/
│   ├── main.js                 # App wiring & lifecycle
│   ├── engine/
│   │   ├── asciiEngine.js      # Canvas ASCII portrait & animation engine
│   │   ├── faceEstimator.js    # Client-side face & eye heuristic estimator
│   │   ├── demoPortrait.js     # Procedural canvas studio demo portrait
│   │   └── mathUtils.js        # Math, calibration geometry & file validation
│   ├── ui/
│   │   ├── uploader.js         # Drag-and-drop & file picker validation
│   │   └── controls.js         # Floating dock, tune panel & wind compass
│   └── styles/
│       └── main.css            # Cinematic dark/light glassmorphic styles
└── tests/
    └── engine.test.js          # Unit tests (node:test)
```

## License

MIT
