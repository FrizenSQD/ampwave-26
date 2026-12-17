/**
 * AmpWave 26 — Interactive Web App Controller.
 * Connects the 3-module Winamp-inspired deck UI with the Web Audio Engine,
 * 10-band ISO Equalizer, 60fps Canvas Visualizer, Playlist Editor, and Skins.
 */

import { AudioEngine } from './core/audioEngine.ts';
import {
  EQ_BAND_FREQUENCIES,
  EQ_BAND_LABELS,
  applyPreset,
  loadEqState,
  resetEqState,
  saveEqState,
  setBandGain,
  setEqEnabled,
  setPreampGain,
} from './core/equalizer.ts';
import type { EqState, StorageLike } from './core/equalizer.ts';
import {
  PlaylistManager,
  exportPlaylistJson,
  formatDuration,
  formatLcdTime,
  generateTrackId,
  importPlaylistJson,
  m3uEntriesToTracks,
  parseM3U,
  serializeM3U,
  titleFromUri,
} from './core/playlist.ts';
import type { TrackItem } from './core/playlist.ts';
import { getSkinById, isSkinId, loadSavedSkin, saveSkin } from './core/skins.ts';
import type { SkinId } from './core/skins.ts';
import { getDemoPlaylistTracks } from './core/synthDemo.ts';
import { parseWavMetadata } from './core/wavMetadata.ts';
import {
  VISUALIZER_MODES,
  VisualizerRenderer,
  renderEqCurveCanvas,
} from './core/visualizer.ts';
import type { VisualizerMode } from './core/visualizer.ts';

function getById<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required DOM element: #${id}`);
  }
  return el as T;
}

function getSafeStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function formatDbShort(db: number): string {
  if (Math.abs(db) < 0.05) {
    return '0.0';
  }
  return `${db > 0 ? '+' : ''}${db.toFixed(1)}`;
}

function formatBalance(pan: number): string {
  const pct = Math.round(pan * 100);
  if (Math.abs(pct) <= 2) {
    return 'C';
  }
  return pct < 0 ? `L${Math.abs(pct)}` : `R${pct}`;
}

function isAudioFile(file: File): boolean {
  if (file.type.startsWith('audio/')) {
    return true;
  }
  return /\.(mp3|wav|ogg|flac|m4a|aac|opus|webm)$/i.test(file.name);
}

function isPlaylistFile(file: File): boolean {
  return /\.(m3u|m3u8|json)$/i.test(file.name);
}

function downloadTextFile(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

class AmpWaveApp {
  private readonly storage: StorageLike | null;
  private readonly playlist: PlaylistManager;
  private readonly engine: AudioEngine;
  private readonly visualizer: VisualizerRenderer;

  private eqState: EqState;
  private skinId: SkinId;
  private showRemainingTime: boolean;
  private isSeeking: boolean;
  private searchQuery: string;
  private dragTrackIndex: number | null;
  private fileDragDepth: number;

  // DOM References
  private readonly skinButtons: NodeListOf<HTMLButtonElement>;
  private readonly btnToggleKeys: HTMLButtonElement;
  private readonly shortcutsPanel: HTMLElement;
  private readonly statusToast: HTMLElement;

  private readonly moduleEq: HTMLElement;
  private readonly modulePlaylist: HTMLElement;
  private readonly btnToggleEq: HTMLButtonElement;
  private readonly btnTogglePl: HTMLButtonElement;

  private readonly playLed: HTMLElement;
  private readonly lcdClock: HTMLButtonElement;
  private readonly lcdClockMode: HTMLElement;
  private readonly vizCanvas: HTMLCanvasElement;
  private readonly vizModeButtons: NodeListOf<HTMLButtonElement>;
  private readonly marqueeText: HTMLElement;
  private readonly badgeKbps: HTMLElement;
  private readonly badgeKhz: HTMLElement;
  private readonly badgeSource: HTMLElement;
  private readonly badgeChannels: HTMLElement;
  private readonly vuFill: HTMLElement;

  private readonly btnMute: HTMLButtonElement;
  private readonly sliderVolume: HTMLInputElement;
  private readonly volReadout: HTMLElement;
  private readonly sliderBalance: HTMLInputElement;
  private readonly balReadout: HTMLElement;

  private readonly sliderSeek: HTMLInputElement;
  private readonly seekElapsed: HTMLElement;
  private readonly seekDuration: HTMLElement;

  private readonly btnPrev: HTMLButtonElement;
  private readonly btnPlay: HTMLButtonElement;
  private readonly btnPause: HTMLButtonElement;
  private readonly btnStop: HTMLButtonElement;
  private readonly btnNext: HTMLButtonElement;
  private readonly btnEject: HTMLButtonElement;
  private readonly btnShuffle: HTMLButtonElement;
  private readonly btnRepeat: HTMLButtonElement;

  private readonly btnEqOn: HTMLButtonElement;
  private readonly eqPresetSelect: HTMLSelectElement;
  private readonly btnEqReset: HTMLButtonElement;
  private readonly eqCurveCanvas: HTMLCanvasElement;
  private readonly eqReadout: HTMLElement;
  private readonly eqPreampSlider: HTMLInputElement;
  private readonly eqPreampVal: HTMLElement;
  private readonly eqBandsContainer: HTMLElement;
  private eqBandSliders: HTMLInputElement[];
  private eqBandLabels: HTMLElement[];

  private readonly plSearchInput: HTMLInputElement;
  private readonly plStats: HTMLElement;
  private readonly playlistList: HTMLUListElement;
  private readonly plEmptyHint: HTMLElement;
  private readonly btnPlAdd: HTMLButtonElement;
  private readonly btnPlImport: HTMLButtonElement;
  private readonly btnPlExportM3u: HTMLButtonElement;
  private readonly btnPlExportJson: HTMLButtonElement;
  private readonly btnPlDemos: HTMLButtonElement;
  private readonly btnPlClear: HTMLButtonElement;

  private readonly inputAudioFiles: HTMLInputElement;
  private readonly inputPlaylistFile: HTMLInputElement;
  private readonly dropOverlay: HTMLElement;

  constructor() {
    this.storage = getSafeStorage();
    this.skinId = loadSavedSkin(this.storage);
    this.eqState = loadEqState(this.storage);
    this.showRemainingTime = false;
    this.isSeeking = false;
    this.searchQuery = '';
    this.dragTrackIndex = null;
    this.fileDragDepth = 0;
    this.eqBandSliders = [];
    this.eqBandLabels = [];

    // Query DOM
    this.skinButtons = document.querySelectorAll<HTMLButtonElement>('#skin-switcher [data-skin-id]');
    this.btnToggleKeys = getById<HTMLButtonElement>('btn-toggle-keys');
    this.shortcutsPanel = getById<HTMLElement>('shortcuts-panel');
    this.statusToast = getById<HTMLElement>('status-toast');

    this.moduleEq = getById<HTMLElement>('module-eq');
    this.modulePlaylist = getById<HTMLElement>('module-playlist');
    this.btnToggleEq = getById<HTMLButtonElement>('btn-toggle-eq');
    this.btnTogglePl = getById<HTMLButtonElement>('btn-toggle-pl');

    this.playLed = getById<HTMLElement>('play-led');
    this.lcdClock = getById<HTMLButtonElement>('lcd-clock');
    this.lcdClockMode = getById<HTMLElement>('lcd-clock-mode');
    this.vizCanvas = getById<HTMLCanvasElement>('viz-canvas');
    this.vizModeButtons = document.querySelectorAll<HTMLButtonElement>('#viz-mode-buttons [data-viz-mode]');
    this.marqueeText = getById<HTMLElement>('marquee-text');
    this.badgeKbps = getById<HTMLElement>('badge-kbps');
    this.badgeKhz = getById<HTMLElement>('badge-khz');
    this.badgeSource = getById<HTMLElement>('badge-source');
    this.badgeChannels = getById<HTMLElement>('badge-channels');
    this.vuFill = getById<HTMLElement>('vu-fill');

    this.btnMute = getById<HTMLButtonElement>('btn-mute');
    this.sliderVolume = getById<HTMLInputElement>('slider-volume');
    this.volReadout = getById<HTMLElement>('vol-readout');
    this.sliderBalance = getById<HTMLInputElement>('slider-balance');
    this.balReadout = getById<HTMLElement>('bal-readout');

    this.sliderSeek = getById<HTMLInputElement>('slider-seek');
    this.seekElapsed = getById<HTMLElement>('seek-elapsed');
    this.seekDuration = getById<HTMLElement>('seek-duration');

    this.btnPrev = getById<HTMLButtonElement>('btn-prev');
    this.btnPlay = getById<HTMLButtonElement>('btn-play');
    this.btnPause = getById<HTMLButtonElement>('btn-pause');
    this.btnStop = getById<HTMLButtonElement>('btn-stop');
    this.btnNext = getById<HTMLButtonElement>('btn-next');
    this.btnEject = getById<HTMLButtonElement>('btn-eject');
    this.btnShuffle = getById<HTMLButtonElement>('btn-shuffle');
    this.btnRepeat = getById<HTMLButtonElement>('btn-repeat');

    this.btnEqOn = getById<HTMLButtonElement>('btn-eq-on');
    this.eqPresetSelect = getById<HTMLSelectElement>('eq-preset-select');
    this.btnEqReset = getById<HTMLButtonElement>('btn-eq-reset');
    this.eqCurveCanvas = getById<HTMLCanvasElement>('eq-curve-canvas');
    this.eqReadout = getById<HTMLElement>('eq-readout');
    this.eqPreampSlider = getById<HTMLInputElement>('eq-preamp-slider');
    this.eqPreampVal = getById<HTMLElement>('eq-preamp-val');
    this.eqBandsContainer = getById<HTMLElement>('eq-bands-container');

    this.plSearchInput = getById<HTMLInputElement>('pl-search-input');
    this.plStats = getById<HTMLElement>('pl-stats');
    this.playlistList = getById<HTMLUListElement>('playlist-list');
    this.plEmptyHint = getById<HTMLElement>('pl-empty-hint');
    this.btnPlAdd = getById<HTMLButtonElement>('btn-pl-add');
    this.btnPlImport = getById<HTMLButtonElement>('btn-pl-import');
    this.btnPlExportM3u = getById<HTMLButtonElement>('btn-pl-export-m3u');
    this.btnPlExportJson = getById<HTMLButtonElement>('btn-pl-export-json');
    this.btnPlDemos = getById<HTMLButtonElement>('btn-pl-demos');
    this.btnPlClear = getById<HTMLButtonElement>('btn-pl-clear');

    this.inputAudioFiles = getById<HTMLInputElement>('input-audio-files');
    this.inputPlaylistFile = getById<HTMLInputElement>('input-playlist-file');
    this.dropOverlay = getById<HTMLElement>('drop-overlay');

    // Core instances
    this.playlist = new PlaylistManager(getDemoPlaylistTracks());
    this.engine = new AudioEngine({
      onEnded: () => {
        void this.handleTrackEnded();
      },
      onDurationKnown: (trackId, durationSec) => {
        this.playlist.updateTrackDuration(trackId, durationSec);
        this.renderPlaylist();
        this.updateTrackDisplay();
      },
      onError: (msg) => {
        this.announce(msg);
        this.updateTransportVisuals();
      },
    });
    this.visualizer = new VisualizerRenderer(
      this.vizCanvas,
      getSkinById(this.skinId).palette,
      'bars',
      28,
    );

    this.buildEqSliders();
    this.applySkin(this.skinId, false);
    this.syncEqUi();
    this.engine.applyEqState(this.eqState);
    this.bindEvents();
    this.renderPlaylist();
    this.updateTrackDisplay();
    this.updateTransportVisuals();
    this.startRenderLoop();
    this.registerServiceWorker();
  }

  private buildEqSliders(): void {
    this.eqBandsContainer.innerHTML = '';
    this.eqBandSliders = [];
    this.eqBandLabels = [];

    EQ_BAND_FREQUENCIES.forEach((freq, idx) => {
      const col = document.createElement('div');
      col.className = 'eq-band-col';

      const dbTag = document.createElement('span');
      dbTag.className = 'eq-db-tag';
      dbTag.textContent = '0.0';

      const slot = document.createElement('div');
      slot.className = 'vslider-slot';

      const input = document.createElement('input');
      input.type = 'range';
      input.className = 'eq-vslider';
      input.min = '-12';
      input.max = '12';
      input.step = '0.5';
      input.value = String(this.eqState.bands[idx] ?? 0);
      input.setAttribute('aria-label', `${freq} Hz equalizer band`);
      input.title = `${freq} Hz (-12 to +12 dB). Double-click to reset.`;

      input.addEventListener('input', () => {
        const val = Number.parseFloat(input.value);
        this.eqState = setBandGain(this.eqState, idx, val);
        this.commitEqState(`${freq} Hz: ${formatDbShort(val)} dB`);
      });

      input.addEventListener('dblclick', () => {
        this.eqState = setBandGain(this.eqState, idx, 0);
        this.commitEqState(`${freq} Hz reset to 0.0 dB`);
      });

      slot.appendChild(input);

      const freqLabel = document.createElement('span');
      freqLabel.className = 'eq-freq-label';
      freqLabel.textContent = EQ_BAND_LABELS[idx] ?? String(freq);

      col.appendChild(dbTag);
      col.appendChild(slot);
      col.appendChild(freqLabel);
      this.eqBandsContainer.appendChild(col);

      this.eqBandSliders.push(input);
      this.eqBandLabels.push(dbTag);
    });
  }

  private bindEvents(): void {
    // Skin Switcher
    this.skinButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset['skinId'];
        if (isSkinId(target)) {
          this.applySkin(target, true);
        }
      });
    });

    // Shortcuts Drawer
    this.btnToggleKeys.addEventListener('click', () => this.toggleShortcutsPanel());

    // Module visibility toggles (EQ / PL)
    this.btnToggleEq.addEventListener('click', () => this.toggleEqPanel());
    this.btnTogglePl.addEventListener('click', () => this.togglePlaylistPanel());

    // LCD Elapsed / Remaining toggle
    this.lcdClock.addEventListener('click', () => {
      this.showRemainingTime = !this.showRemainingTime;
      this.lcdClockMode.textContent = this.showRemainingTime ? 'REM' : 'ELAP';
      this.updateClockDisplay();
    });

    // Visualizer click & mode buttons
    this.vizCanvas.addEventListener('click', () => this.cycleVisualizer());
    this.vizModeButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset['vizMode'] as VisualizerMode | undefined;
        if (mode) {
          this.setVisualizerMode(mode);
        }
      });
    });

    // Volume & Balance
    this.sliderVolume.addEventListener('input', () => {
      const pct = Number.parseInt(this.sliderVolume.value, 10);
      this.engine.setVolume(pct / 100);
      this.updateMixUi();
    });

    this.btnMute.addEventListener('click', () => {
      const muted = this.engine.toggleMute();
      this.updateMixUi();
      this.announce(muted ? 'Audio muted' : 'Audio unmuted');
    });

    this.sliderBalance.addEventListener('input', () => {
      const val = Number.parseInt(this.sliderBalance.value, 10);
      this.engine.setBalance(val / 100);
      this.updateMixUi();
    });

    this.sliderBalance.addEventListener('dblclick', () => {
      this.engine.setBalance(0);
      this.sliderBalance.value = '0';
      this.updateMixUi();
      this.announce('Stereo balance centered');
    });

    // Seek Bar
    this.sliderSeek.addEventListener('pointerdown', () => {
      this.isSeeking = true;
    });
    this.sliderSeek.addEventListener('pointerup', () => {
      this.isSeeking = false;
    });
    this.sliderSeek.addEventListener('input', () => {
      const duration = this.engine.getDuration();
      if (duration > 0) {
        const ratio = Number.parseFloat(this.sliderSeek.value) / 1000;
        const targetSec = ratio * duration;
        this.seekElapsed.textContent = formatDuration(targetSec);
        this.lcdClock.textContent = formatLcdTime(targetSec, this.showRemainingTime, duration);
      }
    });
    this.sliderSeek.addEventListener('change', () => {
      const duration = this.engine.getDuration();
      if (duration > 0) {
        const ratio = Number.parseFloat(this.sliderSeek.value) / 1000;
        this.engine.seek(ratio * duration);
      }
      this.isSeeking = false;
    });

    // Transport buttons
    this.btnPrev.addEventListener('click', () => void this.playPrevious());
    this.btnPlay.addEventListener('click', () => void this.playCurrentOrRestart());
    this.btnPause.addEventListener('click', () => void this.togglePlayPause());
    this.btnStop.addEventListener('click', () => this.stopPlayback());
    this.btnNext.addEventListener('click', () => void this.playNext(false));
    this.btnEject.addEventListener('click', () => this.inputAudioFiles.click());

    this.btnShuffle.addEventListener('click', () => {
      const enabled = this.playlist.toggleShuffle();
      this.updateTransportVisuals();
      this.announce(`Shuffle ${enabled ? 'enabled' : 'disabled'}`);
    });

    this.btnRepeat.addEventListener('click', () => {
      const mode = this.playlist.cycleRepeatMode();
      this.updateTransportVisuals();
      this.announce(`Repeat mode: ${mode.toUpperCase()}`);
    });

    // EQ controls
    this.btnEqOn.addEventListener('click', () => {
      this.eqState = setEqEnabled(this.eqState, !this.eqState.enabled);
      this.commitEqState(this.eqState.enabled ? 'Equalizer ON' : 'Equalizer BYPASSED');
    });

    this.eqPresetSelect.addEventListener('change', () => {
      const presetId = this.eqPresetSelect.value;
      if (presetId !== 'custom') {
        this.eqState = applyPreset(this.eqState, presetId);
        const label = this.eqPresetSelect.options[this.eqPresetSelect.selectedIndex]?.text ?? presetId;
        this.commitEqState(label);
      }
    });

    this.btnEqReset.addEventListener('click', () => {
      this.eqState = resetEqState(this.eqState);
      this.commitEqState('Equalizer reset to Flat (0 dB)');
    });

    this.eqPreampSlider.addEventListener('input', () => {
      const val = Number.parseFloat(this.eqPreampSlider.value);
      this.eqState = setPreampGain(this.eqState, val);
      this.commitEqState(`Preamp: ${formatDbShort(val)} dB`);
    });

    this.eqPreampSlider.addEventListener('dblclick', () => {
      this.eqState = setPreampGain(this.eqState, 0);
      this.commitEqState('Preamp reset to 0.0 dB');
    });

    // Playlist controls
    this.plSearchInput.addEventListener('input', () => {
      this.searchQuery = this.plSearchInput.value;
      this.renderPlaylist();
    });

    this.btnPlAdd.addEventListener('click', () => this.inputAudioFiles.click());
    this.btnPlImport.addEventListener('click', () => this.inputPlaylistFile.click());

    this.btnPlExportM3u.addEventListener('click', () => {
      const tracks = this.playlist.getTracks();
      if (tracks.length === 0) {
        this.announce('Playlist is empty — nothing to export.');
        return;
      }
      downloadTextFile('ampwave-26-playlist.m3u8', serializeM3U(tracks), 'audio/x-mpegurl');
      this.announce(`Exported ${tracks.length} tracks as Extended M3U`);
    });

    this.btnPlExportJson.addEventListener('click', () => {
      const tracks = this.playlist.getTracks();
      if (tracks.length === 0) {
        this.announce('Playlist is empty — nothing to export.');
        return;
      }
      downloadTextFile('ampwave-26-playlist.json', exportPlaylistJson(tracks), 'application/json');
      this.announce(`Exported ${tracks.length} tracks as JSON`);
    });

    this.btnPlDemos.addEventListener('click', () => {
      const demos = getDemoPlaylistTracks();
      this.playlist.replaceTracks(demos);
      this.engine.stop();
      this.renderPlaylist();
      this.updateTrackDisplay();
      this.updateTransportVisuals();
      this.announce('Restored 3 built-in procedural Web Audio demo tracks');
    });

    this.btnPlClear.addEventListener('click', () => {
      this.engine.stop();
      this.playlist.clear();
      this.renderPlaylist();
      this.updateTrackDisplay();
      this.updateTransportVisuals();
      this.announce('Playlist cleared');
    });

    // File pickers
    this.inputAudioFiles.addEventListener('change', () => {
      if (this.inputAudioFiles.files && this.inputAudioFiles.files.length > 0) {
        void this.handleDroppedFiles(Array.from(this.inputAudioFiles.files));
      }
      this.inputAudioFiles.value = '';
    });

    this.inputPlaylistFile.addEventListener('change', () => {
      if (this.inputPlaylistFile.files && this.inputPlaylistFile.files.length > 0) {
        void this.handleDroppedFiles(Array.from(this.inputPlaylistFile.files));
      }
      this.inputPlaylistFile.value = '';
    });

    // Global Drag & Drop for local audio & M3U/JSON files
    window.addEventListener('dragenter', (event) => {
      if (!event.dataTransfer || !event.dataTransfer.types.includes('Files')) {
        return;
      }
      event.preventDefault();
      this.fileDragDepth += 1;
      this.dropOverlay.hidden = false;
    });

    window.addEventListener('dragover', (event) => {
      if (!event.dataTransfer || !event.dataTransfer.types.includes('Files')) {
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    });

    window.addEventListener('dragleave', (event) => {
      if (!event.dataTransfer || !event.dataTransfer.types.includes('Files')) {
        return;
      }
      this.fileDragDepth = Math.max(0, this.fileDragDepth - 1);
      if (this.fileDragDepth === 0) {
        this.dropOverlay.hidden = true;
      }
    });

    window.addEventListener('drop', (event) => {
      if (!event.dataTransfer || !event.dataTransfer.types.includes('Files')) {
        return;
      }
      event.preventDefault();
      this.fileDragDepth = 0;
      this.dropOverlay.hidden = true;
      const files = Array.from(event.dataTransfer.files);
      if (files.length > 0) {
        void this.handleDroppedFiles(files);
      }
    });

    // Keyboard Shortcuts
    window.addEventListener('keydown', (event) => this.handleKeyDown(event));
  }

  private handleKeyDown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }

    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    const key = event.key;

    if (key === ' ') {
      event.preventDefault();
      void this.togglePlayPause();
      return;
    }

    if (key === '?') {
      event.preventDefault();
      this.toggleShortcutsPanel();
      return;
    }

    if (key === 'ArrowUp') {
      event.preventDefault();
      const nextVol = Math.min(1, this.engine.getVolume() + 0.05);
      this.engine.setVolume(nextVol);
      this.updateMixUi();
      this.announce(`Volume ${Math.round(nextVol * 100)}%`);
      return;
    }

    if (key === 'ArrowDown') {
      event.preventDefault();
      const nextVol = Math.max(0, this.engine.getVolume() - 0.05);
      this.engine.setVolume(nextVol);
      this.updateMixUi();
      this.announce(`Volume ${Math.round(nextVol * 100)}%`);
      return;
    }

    if (key === 'ArrowRight') {
      event.preventDefault();
      this.engine.seek(this.engine.getCurrentTime() + 5);
      this.announce('Seek +5s');
      return;
    }

    if (key === 'ArrowLeft') {
      event.preventDefault();
      this.engine.seek(Math.max(0, this.engine.getCurrentTime() - 5));
      this.announce('Seek -5s');
      return;
    }

    if (key === '1' || key === '2' || key === '3' || key === '4') {
      const idx = Number.parseInt(key, 10) - 1;
      const mode = VISUALIZER_MODES[idx]?.id;
      if (mode) {
        this.setVisualizerMode(mode);
      }
      return;
    }

    if (key === 'V' && event.shiftKey) {
      event.preventDefault();
      this.cycleVisualizer();
      return;
    }

    const lower = key.toLowerCase();
    switch (lower) {
      case 'z':
        event.preventDefault();
        void this.playPrevious();
        break;
      case 'x':
        event.preventDefault();
        void this.playCurrentOrRestart();
        break;
      case 'c':
        event.preventDefault();
        void this.togglePlayPause();
        break;
      case 'v':
        event.preventDefault();
        if (this.engine.getStatus() === 'stopped') {
          this.cycleVisualizer();
        } else {
          this.stopPlayback();
        }
        break;
      case 'b':
        event.preventDefault();
        void this.playNext(false);
        break;
      case 'm': {
        event.preventDefault();
        const muted = this.engine.toggleMute();
        this.updateMixUi();
        this.announce(muted ? 'Muted' : 'Unmuted');
        break;
      }
      case 's': {
        event.preventDefault();
        const enabled = this.playlist.toggleShuffle();
        this.updateTransportVisuals();
        this.announce(`Shuffle ${enabled ? 'ON' : 'OFF'}`);
        break;
      }
      case 'r': {
        event.preventDefault();
        const mode = this.playlist.cycleRepeatMode();
        this.updateTransportVisuals();
        this.announce(`Repeat: ${mode.toUpperCase()}`);
        break;
      }
      case 'e':
        event.preventDefault();
        this.toggleEqPanel();
        break;
      case 'g':
        event.preventDefault();
        this.cycleVisualizer();
        break;
      default:
        break;
    }
  }

  private async handleDroppedFiles(files: File[]): Promise<void> {
    const newTracks: TrackItem[] = [];
    let importedPlaylistCount = 0;

    for (const file of files) {
      if (isPlaylistFile(file)) {
        try {
          const text = await file.text();
          if (file.name.toLowerCase().endsWith('.json')) {
            const parsed = importPlaylistJson(text);
            newTracks.push(...parsed);
            importedPlaylistCount += parsed.length;
          } else {
            const entries = parseM3U(text);
            const parsed = m3uEntriesToTracks(entries);
            newTracks.push(...parsed);
            importedPlaylistCount += parsed.length;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          this.announce(`Failed to import ${file.name}: ${msg}`);
        }
      } else if (isAudioFile(file)) {
        const meta = titleFromUri(file.name);
        let wavMeta = null;
        try {
          const headBuffer = await file.slice(0, 65536).arrayBuffer();
          wavMeta = parseWavMetadata(headBuffer);
        } catch {
          wavMeta = null;
        }
        newTracks.push({
          id: generateTrackId('local'),
          title: meta.title,
          artist: meta.artist,
          durationSec: wavMeta?.durationSec ?? 0,
          source: 'local-file',
          uri: file.name,
          bitrateKbps: wavMeta?.bitrateKbps,
          sampleRateHz: wavMeta?.sampleRateHz,
          channels: wavMeta?.channels,
          file,
        });
      }
    }

    if (newTracks.length === 0) {
      this.announce('No supported audio or M3U/JSON playlist files found.');
      return;
    }

    const wasEmpty = this.playlist.getTracks().length === 0;
    const insertStartIndex = this.playlist.getTracks().length;
    this.playlist.addTracks(newTracks);
    this.renderPlaylist();

    if (wasEmpty || this.engine.getStatus() === 'stopped') {
      const selected = this.playlist.selectTrack(insertStartIndex);
      if (selected) {
        await this.loadAndPlayTrack(selected);
      }
    }

    const msg =
      importedPlaylistCount > 0
        ? `Added ${newTracks.length} track(s) (including ${importedPlaylistCount} from playlist)`
        : `Added ${newTracks.length} local audio file(s)`;
    this.announce(msg);
  }

  private async loadAndPlayTrack(track: TrackItem): Promise<void> {
    await this.engine.loadTrack(track, true);
    this.renderPlaylist();
    this.updateTrackDisplay();
    this.updateTransportVisuals();
  }

  private async playCurrentOrRestart(): Promise<void> {
    const current = this.playlist.getCurrentTrack();
    if (!current) {
      this.announce('Playlist is empty — add local audio files or click DEMOS.');
      return;
    }
    const active = this.engine.getActiveTrack();
    if (!active || active.id !== current.id) {
      await this.loadAndPlayTrack(current);
      return;
    }
    if (this.engine.getStatus() === 'playing') {
      this.engine.seek(0);
    } else {
      await this.engine.play();
    }
    this.updateTrackDisplay();
    this.updateTransportVisuals();
  }

  private async togglePlayPause(): Promise<void> {
    const current = this.playlist.getCurrentTrack();
    if (!current) {
      this.announce('Playlist is empty — add audio files or click DEMOS.');
      return;
    }

    const status = this.engine.getStatus();
    if (status === 'playing') {
      this.engine.pause();
      this.updateTransportVisuals();
      return;
    }

    const active = this.engine.getActiveTrack();
    if (!active || active.id !== current.id) {
      await this.loadAndPlayTrack(current);
    } else {
      await this.engine.play();
      this.updateTransportVisuals();
    }
  }

  private stopPlayback(): void {
    this.engine.stop();
    this.sliderSeek.value = '0';
    this.vuFill.style.width = '0%';
    this.updateClockDisplay();
    this.updateTransportVisuals();
  }

  private async playNext(autoAdvance: boolean): Promise<void> {
    const nextTrack = this.playlist.next(autoAdvance);
    if (!nextTrack) {
      this.stopPlayback();
      this.announce('Reached end of playlist');
      return;
    }
    await this.loadAndPlayTrack(nextTrack);
  }

  private async playPrevious(): Promise<void> {
    if (this.engine.getStatus() === 'playing' && this.engine.getCurrentTime() > 3) {
      this.engine.seek(0);
      return;
    }
    const prevTrack = this.playlist.previous();
    if (prevTrack) {
      await this.loadAndPlayTrack(prevTrack);
    }
  }

  private async handleTrackEnded(): Promise<void> {
    await this.playNext(true);
  }

  private applySkin(skinId: SkinId, persist: boolean): void {
    this.skinId = skinId;
    document.documentElement.setAttribute('data-skin', skinId);
    const skinDef = getSkinById(skinId);
    this.visualizer.setPalette(skinDef.palette);
    this.renderEqCurve();

    this.skinButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset['skinId'] === skinId);
    });

    if (persist) {
      saveSkin(skinId, this.storage);
      this.announce(`Skin: ${skinDef.name}`);
    }
  }

  private setVisualizerMode(mode: VisualizerMode): void {
    this.visualizer.setMode(mode);
    this.vizModeButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset['vizMode'] === mode);
    });
    const info = VISUALIZER_MODES.find((m) => m.id === mode);
    this.announce(`Visualizer: ${info?.label ?? mode}`);
  }

  private cycleVisualizer(): void {
    const next = this.visualizer.cycleMode();
    this.vizModeButtons.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset['vizMode'] === next);
    });
    const info = VISUALIZER_MODES.find((m) => m.id === next);
    this.announce(`Visualizer: ${info?.label ?? next}`);
  }

  private toggleEqPanel(): void {
    const nextHidden = !this.moduleEq.hidden;
    this.moduleEq.hidden = nextHidden;
    this.btnToggleEq.classList.toggle('active', !nextHidden);
    this.btnToggleEq.setAttribute('aria-pressed', String(!nextHidden));
    if (!nextHidden) {
      this.renderEqCurve();
    }
  }

  private togglePlaylistPanel(): void {
    const nextHidden = !this.modulePlaylist.hidden;
    this.modulePlaylist.hidden = nextHidden;
    this.btnTogglePl.classList.toggle('active', !nextHidden);
    this.btnTogglePl.setAttribute('aria-pressed', String(!nextHidden));
  }

  private toggleShortcutsPanel(): void {
    const nextHidden = !this.shortcutsPanel.hidden;
    this.shortcutsPanel.hidden = nextHidden;
    this.btnToggleKeys.classList.toggle('active', !nextHidden);
    this.btnToggleKeys.setAttribute('aria-expanded', String(!nextHidden));
  }

  private commitEqState(readoutText: string): void {
    this.engine.applyEqState(this.eqState);
    saveEqState(this.eqState, this.storage);
    this.syncEqUi();
    this.eqReadout.textContent = readoutText;
    this.announce(readoutText);
  }

  private syncEqUi(): void {
    this.btnEqOn.classList.toggle('active', this.eqState.enabled);
    this.btnEqOn.textContent = this.eqState.enabled ? 'ON' : 'OFF';
    this.btnEqOn.setAttribute('aria-pressed', String(this.eqState.enabled));
    this.eqPresetSelect.value = this.eqState.activePresetId;
    this.eqPreampSlider.value = String(this.eqState.preampDb);
    this.eqPreampVal.textContent = formatDbShort(this.eqState.preampDb);

    this.eqBandSliders.forEach((slider, idx) => {
      const val = this.eqState.bands[idx] ?? 0;
      slider.value = String(val);
      const tag = this.eqBandLabels[idx];
      if (tag) {
        tag.textContent = formatDbShort(val);
      }
    });

    this.renderEqCurve();
  }

  private renderEqCurve(): void {
    renderEqCurveCanvas(
      this.eqCurveCanvas,
      this.eqState.bands,
      this.eqState.preampDb,
      this.eqState.enabled,
      getSkinById(this.skinId).palette,
    );
  }

  private updateMixUi(): void {
    const pct = Math.round(this.engine.getVolume() * 100);
    this.sliderVolume.value = String(pct);
    this.volReadout.textContent = this.engine.isMuted() ? 'MUTE' : `${pct}%`;
    this.btnMute.setAttribute('aria-pressed', String(this.engine.isMuted()));
    this.btnMute.textContent = this.engine.isMuted() ? 'MUTE' : 'VOL';
    this.balReadout.textContent = formatBalance(this.engine.getBalance());
  }

  private updateTrackDisplay(): void {
    const track = this.playlist.getCurrentTrack();
    const index = this.playlist.getCurrentIndex();

    if (!track) {
      this.marqueeText.textContent = 'AmpWave 26 — Drop audio files or press DEMOS to play';
      this.marqueeText.classList.remove('scrolling');
      this.badgeKbps.textContent = '---';
      this.badgeKhz.textContent = '--';
      this.badgeSource.textContent = 'IDLE';
      this.seekDuration.textContent = '00:00';
      this.updateClockDisplay();
      return;
    }

    const durSec = this.engine.getActiveTrack()?.id === track.id ? this.engine.getDuration() : track.durationSec;
    const durText = durSec > 0 ? ` (${formatDuration(durSec)})` : '';
    const line = `${index + 1}. ${track.artist} — ${track.title}${durText}`;
    this.marqueeText.textContent = line;
    this.marqueeText.classList.toggle('scrolling', line.length > 34);

    this.badgeKbps.textContent = track.bitrateKbps ? String(track.bitrateKbps) : '---';
    this.badgeKhz.textContent = track.sampleRateHz
      ? String(Math.round(track.sampleRateHz / 1000))
      : track.source === 'synth'
        ? String(Math.round(this.engine.getSampleRateHz() / 1000))
        : '--';
    this.badgeSource.textContent =
      track.source === 'synth'
        ? 'SYNTH'
        : track.source === 'local-file'
          ? track.needsFileReattach && !track.file
            ? 'RELOAD'
            : 'LOCAL'
          : 'STREAM';
    if (track.channels === 1) {
      this.badgeChannels.textContent = 'MONO';
      this.badgeChannels.classList.add('active');
    } else if ((track.channels && track.channels >= 2) || track.source === 'synth') {
      this.badgeChannels.textContent = 'STEREO';
      this.badgeChannels.classList.add('active');
    } else {
      this.badgeChannels.textContent = '---';
      this.badgeChannels.classList.remove('active');
    }
    this.seekDuration.textContent = formatDuration(durSec);
    this.updateClockDisplay();
  }

  private updateTransportVisuals(): void {
    const status = this.engine.getStatus();
    this.playLed.className = `state-led ${status}`;
    this.playLed.textContent = status === 'playing' ? '▶' : status === 'paused' ? '⏸' : '■';

    const shuffle = this.playlist.isShuffleEnabled();
    this.btnShuffle.classList.toggle('active', shuffle);
    this.btnShuffle.setAttribute('aria-pressed', String(shuffle));

    const rpt = this.playlist.getRepeatMode();
    this.btnRepeat.classList.toggle('active', rpt !== 'off');
    this.btnRepeat.setAttribute('aria-pressed', String(rpt !== 'off'));
    this.btnRepeat.textContent = `RPT: ${rpt.toUpperCase()}`;
  }

  private updateClockDisplay(): void {
    const current = this.engine.getCurrentTime();
    const duration = this.engine.getDuration();

    this.lcdClock.textContent = formatLcdTime(current, this.showRemainingTime, duration);
    this.seekElapsed.textContent = formatDuration(current);
    this.seekDuration.textContent = formatDuration(duration);

    if (!this.isSeeking) {
      const ratio = duration > 0 ? Math.min(1, Math.max(0, current / duration)) : 0;
      this.sliderSeek.value = String(Math.round(ratio * 1000));
    }
  }

  private renderPlaylist(): void {
    const allTracks = this.playlist.getTracks();
    const visibleTracks = this.playlist.search(this.searchQuery);
    const activeId = this.playlist.getCurrentTrack()?.id ?? null;
    const isFiltering = this.searchQuery.trim().length > 0;

    this.plStats.textContent = `${allTracks.length} track${allTracks.length === 1 ? '' : 's'} • ${formatDuration(this.playlist.getTotalDurationSec())}`;
    this.playlistList.innerHTML = '';
    this.plEmptyHint.hidden = visibleTracks.length > 0;

    visibleTracks.forEach((track) => {
      const realIndex = allTracks.findIndex((t) => t.id === track.id);
      const li = document.createElement('li');
      li.className = `pl-row${track.id === activeId ? ' active' : ''}`;
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', String(track.id === activeId));
      li.draggable = !isFiltering;

      const handle = document.createElement('span');
      handle.className = 'pl-drag-handle';
      handle.textContent = isFiltering ? '•' : '⋮⋮';
      handle.title = isFiltering ? 'Clear filter to reorder tracks' : 'Drag to reorder';

      const idxSpan = document.createElement('span');
      idxSpan.className = 'pl-index';
      idxSpan.textContent = `${realIndex + 1}.`;

      const nameSpan = document.createElement('span');
      nameSpan.className = 'pl-name';
      nameSpan.textContent = `${track.artist} — ${track.title}`;
      nameSpan.title = `${track.artist} — ${track.title}`;

      const tagSpan = document.createElement('span');
      tagSpan.className = 'pl-tag';
      tagSpan.textContent = track.source === 'synth' ? 'SYN' : track.source === 'local-file' ? 'LOC' : 'URL';

      const durSpan = document.createElement('span');
      durSpan.className = 'pl-dur';
      durSpan.textContent = track.durationSec > 0 ? formatDuration(track.durationSec) : '--:--';

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'pl-remove';
      removeBtn.textContent = '×';
      removeBtn.title = 'Remove track';
      removeBtn.setAttribute('aria-label', `Remove ${track.title}`);
      removeBtn.addEventListener('click', (event) => {
        event.stopPropagation();
        const removingActive = track.id === activeId;
        this.playlist.removeTrack(realIndex);
        if (removingActive) {
          this.engine.stop();
        }
        this.renderPlaylist();
        this.updateTrackDisplay();
        this.updateTransportVisuals();
      });

      li.addEventListener('click', () => {
        this.playlist.selectTrack(realIndex);
        this.renderPlaylist();
        this.updateTrackDisplay();
      });

      li.addEventListener('dblclick', () => {
        const chosen = this.playlist.selectTrack(realIndex);
        if (chosen) {
          void this.loadAndPlayTrack(chosen);
        }
      });

      // Drag-and-drop row reordering
      if (!isFiltering) {
        li.addEventListener('dragstart', (event) => {
          this.dragTrackIndex = realIndex;
          li.classList.add('dragging');
          if (event.dataTransfer) {
            event.dataTransfer.effectAllowed = 'move';
            event.dataTransfer.setData('text/plain', String(realIndex));
          }
        });

        li.addEventListener('dragend', () => {
          this.dragTrackIndex = null;
          li.classList.remove('dragging');
          this.playlistList.querySelectorAll('.drag-over').forEach((el) => el.classList.remove('drag-over'));
        });

        li.addEventListener('dragover', (event) => {
          if (this.dragTrackIndex === null) {
            return;
          }
          event.preventDefault();
          li.classList.add('drag-over');
        });

        li.addEventListener('dragleave', () => {
          li.classList.remove('drag-over');
        });

        li.addEventListener('drop', (event) => {
          if (this.dragTrackIndex === null) {
            return;
          }
          event.preventDefault();
          li.classList.remove('drag-over');
          const from = this.dragTrackIndex;
          this.dragTrackIndex = null;
          if (from !== realIndex) {
            this.playlist.reorder(from, realIndex);
            this.renderPlaylist();
            this.updateTrackDisplay();
          }
        });
      }

      li.appendChild(handle);
      li.appendChild(idxSpan);
      li.appendChild(nameSpan);
      li.appendChild(tagSpan);
      li.appendChild(durSpan);
      li.appendChild(removeBtn);
      this.playlistList.appendChild(li);
    });
  }

  private startRenderLoop(): void {
    const tick = (timestampMs: number): void => {
      const isPlaying = this.engine.getStatus() === 'playing';
      const freq = this.engine.readFrequencyData();
      const time = this.engine.readTimeDomainData();

      this.visualizer.renderFrame(freq, time, isPlaying, timestampMs);

      if (isPlaying) {
        this.updateClockDisplay();
        const vuPct = Math.round(this.engine.computeVuLevel() * 100);
        this.vuFill.style.width = `${vuPct}%`;
      } else {
        this.vuFill.style.width = '0%';
      }

      requestAnimationFrame(tick);
    };

    requestAnimationFrame(tick);
  }

  private announce(message: string): void {
    this.statusToast.textContent = message;
  }

  private registerServiceWorker(): void {
    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Ignore service worker registration failures in restricted environments.
      });
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  new AmpWaveApp();
});
