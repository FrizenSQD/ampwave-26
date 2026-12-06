# Changelog

All notable changes to **AmpWave 26** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-06

### Added
- **3-Module Winamp 2.x Reimagined Interface**: Collapsible Main Deck, 10-Band Graphical Equalizer, and Playlist Editor with LCD elapsed/remaining timer, marquee track display, telemetry badges, live VU meter, volume, and stereo balance controls.
- **Unified Web Audio API DSP Engine** (`src/core/audioEngine.ts`): Single signal path (`preamp -> 10x ISO BiquadFilterNode -> masterGain -> StereoPannerNode -> AnalyserNode`) serving both local/URL audio files and built-in procedural synth demos.
- **10-Band ISO Graphic Equalizer** (`src/core/equalizer.ts`): Classic `60 Hz`–`16 kHz` bands (`±12 dB`), preamp, instant bypass, live Canvas frequency-response mini-graph, `localStorage` persistence, and 8 presets (*Flat*, *Classic Rock*, *Techno*, *Synthwave 2026*, *Bass Boost*, *Vocal Presence*, *Club*, *Laptop Speakers*).
- **60fps HTML5 Canvas 2D Visualizer Engine** (`src/core/visualizer.ts`): 4 real-time modes (*LED Spectrum* with gravity peak-hold caps, *Oscilloscope*, *Milkdrop Rings*, *Mirror Horizon*) powered by logarithmic FFT binning and energy band extraction.
- **3 Built-In Procedural Web Audio Synth Demo Tracks** (`src/core/synthDemo.ts`): *Neon Midnight — Synthwave 118 BPM*, *Llama Whip — 1999 Chiptune Tribute*, and *Deep Focus — Ambient Lo-Fi* for zero-setup instant playback.
- **Playlist Manager & Formats** (`src/core/playlist.ts`): Drag-and-drop local audio loading (`MP3`, `WAV`, `FLAC`, `OGG`, `M4A`, `AAC`, `OPUS`, `WEBM`), drag row reordering, instant search filter, Extended M3U (`#EXTM3U`/`#EXTINF`) and JSON import/export, Fisher-Yates shuffle, and `OFF`/`ALL`/`ONE` repeat modes.
- **3 Switchable Visual Skins** (`src/core/skins.ts`): *Classic 1999*, *Cyber 2026*, and *Obsidian Studio* with synchronized Canvas 2D palettes and persistence.
- **Zero-Dependency Build, Static Server & PWA**: Native Node.js TypeScript stripping (`scripts/build.mjs`), hardened local server (`scripts/serve.mjs`), Web App Manifest, Service Worker (`sw.js`), GitHub Actions CI workflow, and 38 automated tests via `node:test`.
