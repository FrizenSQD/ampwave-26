# AmpWave 26

[![CI](https://github.com/FrizenSQD/ampwave-26/actions/workflows/ci.yml/badge.svg)](https://github.com/FrizenSQD/ampwave-26/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-23e65d.svg)](./LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-00f0ff.svg)](./package.json)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.18.0-339933.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-Web%20Audio%20%2B%20Canvas-3178c6.svg)](./tsconfig.json)

**AmpWave 26** is a modern 2026 reimagining of the iconic **Winamp 2.x** desktop audio player — built as a **100% zero-dependency**, local-first Progressive Web App using strict TypeScript, the **Web Audio API**, and 60fps **HTML5 Canvas 2D** visualizers.

---

## Why AmpWave 26?

In 2026, most music players are bloated Electron wrappers tied to subscription accounts, algorithmic feeds, and cloud telemetry. People who maintain local FLAC/MP3/WAV collections — or who just miss the razor-sharp, tactile joy of a 1999 modular hi-fi deck — rarely have an instant, zero-install, privacy-first player that works offline in any modern browser.

**AmpWave 26** brings back the unmistakable 3-module Winamp 2.x ergonomics (**Main Deck**, **10-Band Graphical Equalizer**, **Playlist Editor**) while pairing it with modern browser capabilities:
- **Zero uploads, zero accounts, zero tracking** — local files stay strictly in browser memory via `URL.createObjectURL`.
- **Instant auditioning with zero external MP3s** — includes 3 full procedural Web Audio synthesizer demo tracks routed through the exact same real-time DSP chain as local audio files.
- **Zero `npm install` bloat** — compiles clean TypeScript directly to browser ES modules using Node's native `stripTypeScriptTypes`.

---

## Features

- **Authentic 3-Module Modular Deck** — Collapsible **Main Player**, **10-Band EQ**, and **Playlist Editor** with LCD elapsed/remaining clock, scrolling track marquee, bitrate/sample-rate telemetry badges, stereo indicator, live VU meter, volume, and stereo balance sliders.
- **Real-Time 10-Band ISO Graphical Equalizer** — Classic Winamp center frequencies (`60`, `170`, `310`, `600`, `1K`, `3K`, `6K`, `12K`, `14K`, `16K` Hz) with `±12 dB` range, preamp (`±12 dB`), instant bypass toggle, live response curve mini-display, `localStorage` persistence, and **8 built-in presets** (*Flat*, *Classic Rock*, *Techno*, *Synthwave 2026*, *Bass Boost*, *Vocal Presence*, *Club*, *Laptop Speakers*).
- **4 Real-Time 60fps Canvas 2D Visualizers**:
  1. `BARS` — Classic segmented LED spectrum analyzer with logarithmic FFT binning and gravity-driven falling peak-hold caps.
  2. `SCOPE` — Glowing phosphor time-domain oscilloscope.
  3. `RINGS` — Psychedelic Milkdrop-inspired reactive radial geometry driven by bass/mid/treble energy bands.
  4. `MIRROR` — Symmetric studio frequency horizon.
- **3 Built-In Procedural Web Audio Synth Demo Tracks**:
  1. *Neon Midnight — Synthwave 118 BPM*
  2. *Llama Whip — 1999 Chiptune Tribute*
  3. *Deep Focus — Ambient Lo-Fi*
- **Full Playlist Editor**:
  - Drag-and-drop local audio files (`MP3`, `WAV`, `FLAC`, `OGG`, `M4A`, `AAC`, `OPUS`, `WEBM`) anywhere onto the deck.
  - Drag-and-drop track row reordering and live case-insensitive search filtering.
  - **Extended M3U (`#EXTM3U` / `#EXTINF`)** and **JSON** playlist import & export.
  - Seedable Fisher-Yates **Shuffle** and 3-state **Repeat** (`OFF` / `ALL` / `ONE`).
- **3 Switchable Skins** — `Classic 1999` (metallic slate & green/amber/red LEDs), `Cyber 2026` (dark glass & neon cyan/magenta), and `Obsidian Studio` (matte minimalist hardware & warm amber optics) with synchronized Canvas 2D palettes.
- **Offline-Ready PWA** — Includes `manifest.webmanifest`, vector icon, and stale-while-revalidate Service Worker (`sw.js`).

---

## Installation & Quick Start

### Prerequisites
- **Node.js `>= 22.18.0`** (uses built-in `module.stripTypeScriptTypes` and `node:test` — **no `npm install` required**).

### Run Locally

```bash
git clone https://github.com/FrizenSQD/ampwave-26.git
cd ampwave-26

# Build dist/ (compiles src/**/*.ts -> dist/js/**/*.js and verifies every JS file with node --check)
npm run build

# Serve dist/ locally (defaults to http://127.0.0.1:4174)
npm run serve
```

Or build and launch in a single step:

```bash
npm start
```

Custom port / host:

```bash
node scripts/serve.mjs --port=8080
# or via environment variables:
PORT=8080 HOST=0.0.0.0 node scripts/serve.mjs
```

Open `http://127.0.0.1:4174` in your browser and press **Play (`X` or `Space`)** to audition the built-in procedural synth demos immediately, or drop local audio/M3U files onto the window.

### Static Deployment

Because `dist/` is a pure static bundle (HTML, CSS, vanilla ES modules, Service Worker, manifest), you can host `dist/` on GitHub Pages, Netlify, Cloudflare Pages, Nginx, or any static file server without a backend.

---

## Keyboard Shortcuts

AmpWave 26 preserves Winamp's iconic `Z X C V B` transport cluster alongside modern ergonomics:

| Shortcut | Action |
| :--- | :--- |
| `Space` | Play / Pause |
| `Z` / `X` / `C` / `V` / `B` | Previous / Play / Pause / Stop / Next |
| `↑` / `↓` | Volume ±5% |
| `←` / `→` | Seek ±5 seconds |
| `M` | Toggle Mute |
| `S` | Toggle Shuffle |
| `R` | Cycle Repeat Mode (`OFF` → `ALL` → `ONE`) |
| `E` | Show / Hide Equalizer Module |
| `Shift+V` or `G` | Cycle Visualizer Mode |
| `1` – `4` | Select Visualizer Mode (`BARS`, `SCOPE`, `RINGS`, `MIRROR`) |
| `?` | Toggle Keyboard Shortcuts Panel |

---

## Architecture Overview

### Unified Web Audio DSP Graph

Both local/URL `<audio>` streams and the built-in procedural step sequencer feed into the exact same Web Audio API processing graph:

```text
[ MediaElementAudioSourceNode | ProceduralSynthPlayer ]
                        │
                        ▼
               preampGain (GainNode, ±12 dB)
                        │
                        ▼
   10× BiquadFilterNode (60 Hz lowshelf → 8× peaking → 16 kHz highshelf)
                        │
                        ▼
               masterGain (Volume & Mute)
                        │
                        ▼
            stereoPanner (StereoPannerNode, -1 L .. +1 R)
                        │
                        ▼
            analyser (AnalyserNode, fftSize = 2048)
                        │
                        ▼
             AudioContext.destination
```

### Directory Structure

```text
ampwave-26/
├── public/                     # Static PWA assets copied into dist/
│   ├── index.html              # 3-module Winamp-inspired semantic deck UI
│   ├── styles.css              # CSS custom properties for all 3 skins & responsive layout
│   ├── icon.svg                # Vector app icon
│   ├── manifest.webmanifest    # PWA manifest
│   └── sw.js                   # Offline-first Service Worker
├── src/
│   ├── app.ts                  # Main DOM controller, drag-and-drop, shortcuts, render loop
│   └── core/
│       ├── audioEngine.ts      # Unified Web Audio API graph & playback controller
│       ├── equalizer.ts        # 10-band ISO EQ math, presets, curve points, persistence
│       ├── playlist.ts         # M3U/JSON parser & serializer, shuffle/repeat state machine
│       ├── skins.ts            # 3 visual themes & Canvas 2D palettes
│       ├── synthDemo.ts        # Procedural Web Audio synthesizer & 16-step sequencer
│       └── visualizer.ts       # 60fps Canvas 2D renderers, log FFT binning, peak-hold physics
├── scripts/
│   ├── build.mjs               # Zero-dependency TS stripper, specifier rewriter, node --check
│   └── serve.mjs               # Zero-dependency HTTP static server with traversal protection
├── tests/                      # Automated unit & integration tests (node:test)
│   ├── equalizer.test.ts
│   ├── playlist.test.ts
│   ├── visualizer.test.ts
│   ├── synthDemo.test.ts
│   ├── skins.test.ts
│   └── buildAndServe.test.ts
├── tsconfig.json               # Strict TypeScript configuration (erasableSyntaxOnly)
└── package.json
```

---

## Running Tests

The test suite uses Node's built-in `node:test` runner and executes TypeScript tests natively with zero external test frameworks:

```bash
npm test
# equivalent to:
node --test tests/*.test.ts
```

What is verified:
- **10-band ISO Equalizer** — Frequency table, dB clamping, linear/dB conversion, filter types, 8 presets, immutable state updates, response curve geometry, and resilient storage hydration.
- **Playlist Engine & Serialization** — Time/LCD formatting, filename metadata extraction, Extended M3U (`#EXTM3U` / `#EXTINF`) & JSON round-trips, seeded Fisher-Yates shuffle, repeat modes (`off`/`all`/`one`), and `currentIndex` invariants across edits.
- **Visualizer Physics & DSP** — Mode cycling, peak-hold latch + gravity decay, logarithmic FFT spectrum binning, and bass/mid/treble/overall energy bands.
- **Procedural Synth Sequencer** — MIDI-to-Hz equal temperament, scientific pitch notation parsing, step timing & BPM clamping, 16-step bar validation, and downbeat chord/drum scheduling.
- **Visual Skins** — Palette completeness, validation/fallback, cycling, and storage persistence.
- **Build & HTTP Server Integration** — `.ts` → `.js` import rewriting, full `dist/` generation, `node --check` on every JS file, native ES module import of `dist/js/core/*.js`, HTTP MIME types, `HEAD`, `404`/`405`, and path-traversal protection.

---

## License

Released under the **MIT License** — Copyright (c) 2026 Timur Tugarin. See [LICENSE](./LICENSE) for full details.
