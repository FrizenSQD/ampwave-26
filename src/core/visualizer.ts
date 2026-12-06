/**
 * Real-time 60fps HTML5 Canvas 2D audio visualizer engine + pure DSP binning
 * and peak-hold decay physics (100% unit-testable outside the browser).
 *
 * Modes:
 *  1. bars           — Classic Winamp segmented LED spectrum with falling peak-hold caps
 *  2. oscilloscope   — Crisp glowing phosphor time-domain waveform
 *  3. milkdrop-rings — Psychedelic radial reactive Milkdrop-inspired geometry
 *  4. mirror-wave    — Symmetric modern studio frequency horizon
 */

import { computeEqCurvePoints } from './equalizer.ts';
import type { VisualizerPalette } from './skins.ts';

export type VisualizerMode = 'bars' | 'oscilloscope' | 'milkdrop-rings' | 'mirror-wave';

export interface VisualizerModeInfo {
  readonly id: VisualizerMode;
  readonly label: string;
  readonly shortLabel: string;
}

export const VISUALIZER_MODES: readonly VisualizerModeInfo[] = [
  { id: 'bars', label: 'LED Spectrum', shortLabel: 'BARS' },
  { id: 'oscilloscope', label: 'Oscilloscope', shortLabel: 'SCOPE' },
  { id: 'milkdrop-rings', label: 'Milkdrop Rings', shortLabel: 'RINGS' },
  { id: 'mirror-wave', label: 'Mirror Horizon', shortLabel: 'MIRROR' },
] as const;

export interface PeakHoldConfig {
  readonly holdDurationSec: number;
  readonly gravity: number;
  readonly minDropVelocity: number;
}

export const DEFAULT_PEAK_HOLD_CONFIG: PeakHoldConfig = {
  holdDurationSec: 0.22,
  gravity: 2.8,
  minDropVelocity: 0.28,
};

export interface PeakHoldState {
  peaks: number[];
  velocities: number[];
  holdTimers: number[];
}

export interface EnergyBands {
  readonly bass: number;
  readonly mid: number;
  readonly treble: number;
  readonly overall: number;
}

export function nextVisualizerMode(current: VisualizerMode): VisualizerMode {
  const idx = VISUALIZER_MODES.findIndex((mode) => mode.id === current);
  const nextIdx = (idx + 1) % VISUALIZER_MODES.length;
  return VISUALIZER_MODES[nextIdx]!.id;
}

export function createPeakHoldState(barCount: number): PeakHoldState {
  const safeCount = Math.max(1, Math.floor(barCount));
  return {
    peaks: new Array<number>(safeCount).fill(0),
    velocities: new Array<number>(safeCount).fill(0),
    holdTimers: new Array<number>(safeCount).fill(0),
  };
}

/**
 * Step peak-hold physics forward by dtSec seconds.
 * Rising peaks snap immediately to the new level and latch for holdDurationSec,
 * then accelerate downward under gravity just like Winamp's spectrum analyzer.
 */
export function updatePeakHold(
  state: PeakHoldState,
  levels: readonly number[],
  dtSec: number,
  config: PeakHoldConfig = DEFAULT_PEAK_HOLD_CONFIG,
): PeakHoldState {
  const dt = Number.isFinite(dtSec) ? Math.min(0.1, Math.max(0, dtSec)) : 0;
  const count = levels.length;

  if (state.peaks.length !== count) {
    state.peaks = new Array<number>(count).fill(0);
    state.velocities = new Array<number>(count).fill(0);
    state.holdTimers = new Array<number>(count).fill(0);
  }

  for (let i = 0; i < count; i++) {
    const rawLevel = levels[i] ?? 0;
    const level = Number.isFinite(rawLevel) ? Math.min(1, Math.max(0, rawLevel)) : 0;
    const currentPeak = state.peaks[i] ?? 0;

    if (level >= currentPeak) {
      state.peaks[i] = level;
      state.velocities[i] = 0;
      state.holdTimers[i] = config.holdDurationSec;
    } else {
      const remainingHold = (state.holdTimers[i] ?? 0) - dt;
      if (remainingHold > 0) {
        state.holdTimers[i] = remainingHold;
      } else {
        state.holdTimers[i] = 0;
        const nextVelocity = Math.max(
          config.minDropVelocity,
          (state.velocities[i] ?? 0) + config.gravity * dt,
        );
        state.velocities[i] = nextVelocity;
        state.peaks[i] = Math.max(level, currentPeak - nextVelocity * dt);
      }
    }
  }

  return state;
}

/**
 * Logarithmically bin FFT magnitude data (0..255) into barCount normalized bands (0..1)
 * so bass, mids, and highs have balanced visual resolution like a real audio analyzer.
 */
export function binSpectrumLogarithmic(
  frequencyData: ArrayLike<number>,
  barCount: number,
): number[] {
  const count = Math.max(1, Math.floor(barCount));
  const dataLen = frequencyData.length;
  if (dataLen === 0) {
    return new Array<number>(count).fill(0);
  }

  // Use the audible lower ~78% of Nyquist bins where musical energy lives.
  const maxBin = Math.max(1, Math.floor(dataLen * 0.78));
  const minBin = 1;
  const ratio = maxBin / minBin;
  const result = new Array<number>(count).fill(0);

  let prevEnd = 0;
  for (let i = 0; i < count; i++) {
    const t0 = i / count;
    const t1 = (i + 1) / count;
    let start = Math.floor(minBin * Math.pow(ratio, t0)) - 1;
    let end = Math.ceil(minBin * Math.pow(ratio, t1)) - 1;

    start = Math.max(prevEnd, Math.min(dataLen - 1, Math.max(0, start)));
    end = Math.max(start + 1, Math.min(dataLen, end));
    prevEnd = Math.min(dataLen - 1, start);

    let peak = 0;
    let sum = 0;
    let samples = 0;
    for (let b = start; b < end; b++) {
      const val = frequencyData[b] ?? 0;
      const clamped = Number.isFinite(val) ? Math.min(255, Math.max(0, val)) : 0;
      if (clamped > peak) {
        peak = clamped;
      }
      sum += clamped;
      samples += 1;
    }

    const avg = samples > 0 ? sum / samples : 0;
    // Blend 65% peak + 35% average for snappy transients with smooth visual body.
    const blended = (peak * 0.65 + avg * 0.35) / 255;
    // Gentle treble lift so upper harmonics sparkle visibly.
    const tilt = 1 + (i / count) * 0.16;
    result[i] = Math.min(1, Math.max(0, blended * tilt));
  }

  return result;
}

/**
 * Compute bass, mid, treble, and overall energy in [0, 1] for reactive visuals.
 */
export function computeEnergyBands(frequencyData: ArrayLike<number>): EnergyBands {
  const len = frequencyData.length;
  if (len === 0) {
    return { bass: 0, mid: 0, treble: 0, overall: 0 };
  }

  const bassEnd = Math.max(1, Math.floor(len * 0.08));
  const midEnd = Math.max(bassEnd + 1, Math.floor(len * 0.35));
  const trebleEnd = Math.max(midEnd + 1, Math.floor(len * 0.75));

  const avgRange = (start: number, end: number): number => {
    let sum = 0;
    let count = 0;
    for (let i = start; i < end && i < len; i++) {
      const v = frequencyData[i] ?? 0;
      sum += Number.isFinite(v) ? Math.min(255, Math.max(0, v)) : 0;
      count += 1;
    }
    return count > 0 ? sum / (count * 255) : 0;
  };

  const bass = avgRange(0, bassEnd);
  const mid = avgRange(bassEnd, midEnd);
  const treble = avgRange(midEnd, trebleEnd);
  const overall = bass * 0.45 + mid * 0.35 + treble * 0.2;

  return { bass, mid, treble, overall };
}

/**
 * Render the classic Winamp EQ frequency response spline on a mini Canvas 2D.
 */
export function renderEqCurveCanvas(
  canvas: HTMLCanvasElement,
  bands: readonly number[],
  preampDb: number,
  enabled: boolean,
  palette: VisualizerPalette,
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return;
  }

  const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
  const cssW = canvas.clientWidth || canvas.width || 240;
  const cssH = canvas.clientHeight || canvas.height || 54;
  const targetW = Math.round(cssW * dpr);
  const targetH = Math.round(cssH * dpr);

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.save();
  ctx.scale(dpr, dpr);

  ctx.fillStyle = palette.background;
  ctx.fillRect(0, 0, cssW, cssH);

  // Subtle horizontal +0 dB reference line and +/-6 dB grid
  const midY = cssH / 2;
  ctx.strokeStyle = palette.eqZeroLine;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, midY);
  ctx.lineTo(cssW, midY);
  ctx.moveTo(0, cssH * 0.25);
  ctx.lineTo(cssW, cssH * 0.25);
  ctx.moveTo(0, cssH * 0.75);
  ctx.lineTo(cssW, cssH * 0.75);
  ctx.stroke();

  const activeBands = enabled ? bands : bands.map(() => 0);
  const activePreamp = enabled ? preampDb : 0;
  const points = computeEqCurvePoints(activeBands, activePreamp, cssW, cssH, 6);

  if (points.length >= 2) {
    // Draw smooth quadratic spline fill
    ctx.beginPath();
    ctx.moveTo(points[0]!.x, midY);
    ctx.lineTo(points[0]!.x, points[0]!.y);
    for (let i = 0; i < points.length - 1; i++) {
      const curr = points[i]!;
      const next = points[i + 1]!;
      const cx = (curr.x + next.x) / 2;
      const cy = (curr.y + next.y) / 2;
      ctx.quadraticCurveTo(curr.x, curr.y, cx, cy);
    }
    const last = points[points.length - 1]!;
    ctx.lineTo(last.x, last.y);
    ctx.lineTo(last.x, midY);
    ctx.closePath();
    ctx.fillStyle = enabled ? palette.eqFill : 'rgba(140, 150, 160, 0.12)';
    ctx.fill();

    // Stroke response line
    ctx.beginPath();
    ctx.moveTo(points[0]!.x, points[0]!.y);
    for (let i = 0; i < points.length - 1; i++) {
      const curr = points[i]!;
      const next = points[i + 1]!;
      const cx = (curr.x + next.x) / 2;
      const cy = (curr.y + next.y) / 2;
      ctx.quadraticCurveTo(curr.x, curr.y, cx, cy);
    }
    ctx.lineTo(last.x, last.y);
    ctx.strokeStyle = enabled ? palette.eqCurve : 'rgba(155, 165, 175, 0.55)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Draw control nodes
    ctx.fillStyle = enabled ? palette.peakCap : 'rgba(180, 190, 200, 0.5)';
    for (const pt of points) {
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.restore();
}

/**
 * Stateful 60fps HTML5 Canvas 2D Visualizer Engine.
 */
export class VisualizerRenderer {
  private readonly canvas: HTMLCanvasElement;
  private mode: VisualizerMode;
  private palette: VisualizerPalette;
  private readonly barCount: number;
  private peakState: PeakHoldState;
  private smoothLevels: number[];
  private phase: number;
  private lastTimestamp: number;

  constructor(
    canvas: HTMLCanvasElement,
    palette: VisualizerPalette,
    mode: VisualizerMode = 'bars',
    barCount = 28,
  ) {
    this.canvas = canvas;
    this.palette = palette;
    this.mode = mode;
    this.barCount = barCount;
    this.peakState = createPeakHoldState(barCount);
    this.smoothLevels = new Array<number>(barCount).fill(0);
    this.phase = 0;
    this.lastTimestamp = 0;
  }

  public getMode(): VisualizerMode {
    return this.mode;
  }

  public setMode(mode: VisualizerMode): void {
    this.mode = mode;
  }

  public cycleMode(): VisualizerMode {
    this.mode = nextVisualizerMode(this.mode);
    return this.mode;
  }

  public setPalette(palette: VisualizerPalette): void {
    this.palette = palette;
  }

  public renderFrame(
    frequencyData: Uint8Array,
    timeDomainData: Uint8Array,
    isPlaying: boolean,
    timestampMs: number,
  ): void {
    const ctx = this.canvas.getContext('2d');
    if (!ctx) {
      return;
    }

    const dtSec =
      this.lastTimestamp > 0 ? Math.min(0.08, Math.max(0.001, (timestampMs - this.lastTimestamp) / 1000)) : 1 / 60;
    this.lastTimestamp = timestampMs;
    this.phase += dtSec * (isPlaying ? 1.8 : 0.45);

    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const width = this.canvas.clientWidth || this.canvas.width || 300;
    const height = this.canvas.clientHeight || this.canvas.height || 88;
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);

    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    const rawLevels = isPlaying
      ? binSpectrumLogarithmic(frequencyData, this.barCount)
      : new Array<number>(this.barCount).fill(0);

    // Smooth visual attack/release so bars feel crisp yet fluid at 60fps.
    for (let i = 0; i < this.barCount; i++) {
      const target = rawLevels[i] ?? 0;
      const current = this.smoothLevels[i] ?? 0;
      const factor = target > current ? 0.55 : 0.22;
      this.smoothLevels[i] = current + (target - current) * factor;
    }

    updatePeakHold(this.peakState, this.smoothLevels, dtSec);

    ctx.save();
    ctx.scale(dpr, dpr);

    if (this.mode === 'bars') {
      this.drawBars(ctx, width, height);
    } else if (this.mode === 'oscilloscope') {
      this.drawOscilloscope(ctx, width, height, timeDomainData, isPlaying);
    } else if (this.mode === 'milkdrop-rings') {
      this.drawMilkdropRings(ctx, width, height, frequencyData, isPlaying);
    } else {
      this.drawMirrorWave(ctx, width, height);
    }

    ctx.restore();
  }

  private drawBackdropGrid(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    ctx.fillStyle = this.palette.background;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = this.palette.grid;
    ctx.lineWidth = 1;
    const stepY = Math.max(12, Math.floor(height / 5));
    ctx.beginPath();
    for (let y = stepY; y < height; y += stepY) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();
  }

  private drawBars(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    this.drawBackdropGrid(ctx, width, height);

    const padX = 6;
    const padY = 6;
    const usableW = Math.max(10, width - padX * 2);
    const usableH = Math.max(10, height - padY * 2);
    const gapX = 2;
    const barW = Math.max(2, (usableW - gapX * (this.barCount - 1)) / this.barCount);
    const segments = Math.max(10, Math.floor(usableH / 5));
    const segGap = 1.5;
    const segH = Math.max(1.5, (usableH - segGap * (segments - 1)) / segments);

    for (let i = 0; i < this.barCount; i++) {
      const level = this.smoothLevels[i] ?? 0;
      const peak = this.peakState.peaks[i] ?? 0;
      const litCount = Math.round(level * segments);
      const x = padX + i * (barW + gapX);

      for (let s = 0; s < litCount; s++) {
        const ratio = s / Math.max(1, segments - 1);
        const y = height - padY - (s + 1) * segH - s * segGap;
        if (ratio >= 0.78) {
          ctx.fillStyle = this.palette.barHigh;
        } else if (ratio >= 0.48) {
          ctx.fillStyle = this.palette.barMid;
        } else {
          ctx.fillStyle = this.palette.barLow;
        }
        ctx.fillRect(x, y, barW, segH);
      }

      // Draw falling peak-hold cap
      if (peak > 0.02) {
        const peakSeg = Math.min(segments - 1, Math.floor(peak * segments));
        const peakY = height - padY - (peakSeg + 1) * segH - peakSeg * segGap;
        ctx.fillStyle = this.palette.peakCap;
        ctx.fillRect(x, peakY, barW, Math.max(2, segH * 0.85));
      }
    }
  }

  private drawOscilloscope(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    timeDomainData: Uint8Array,
    isPlaying: boolean,
  ): void {
    this.drawBackdropGrid(ctx, width, height);

    const midY = height / 2;
    // Center hairline
    ctx.strokeStyle = this.palette.eqZeroLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();

    ctx.save();
    ctx.strokeStyle = this.palette.scopeStroke;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.shadowColor = this.palette.scopeGlow;
    ctx.shadowBlur = 8;

    ctx.beginPath();
    const len = timeDomainData.length;

    if (!isPlaying || len === 0) {
      // Subtle living idle sine pulse
      const steps = 64;
      for (let i = 0; i <= steps; i++) {
        const x = (i / steps) * width;
        const y = midY + Math.sin(this.phase * 2.2 + i * 0.25) * 2.2;
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
    } else {
      // Trigger on rising zero-crossing for classic stable oscilloscope trace
      let triggerIndex = 0;
      const searchLimit = Math.min(len - 2, Math.floor(len / 2));
      for (let i = 1; i < searchLimit; i++) {
        if ((timeDomainData[i - 1] ?? 128) < 128 && (timeDomainData[i] ?? 128) >= 128) {
          triggerIndex = i;
          break;
        }
      }

      const drawSamples = Math.min(256, len - triggerIndex);
      const amplitude = height * 0.44;
      for (let i = 0; i < drawSamples; i++) {
        const sample = ((timeDomainData[triggerIndex + i] ?? 128) - 128) / 128;
        const x = (i / Math.max(1, drawSamples - 1)) * width;
        const y = midY + sample * amplitude;
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
    }

    ctx.stroke();
    ctx.restore();
  }

  private drawMilkdropRings(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    frequencyData: Uint8Array,
    isPlaying: boolean,
  ): void {
    // Semi-transparent trail for hypnotic Milkdrop persistence
    ctx.fillStyle = this.palette.background;
    ctx.globalAlpha = 0.34;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 1;

    const energy = isPlaying
      ? computeEnergyBands(frequencyData)
      : { bass: 0.06, mid: 0.04, treble: 0.03, overall: 0.05 };

    const cx = width / 2;
    const cy = height / 2;
    const maxRadius = Math.min(width, height) * 0.44;
    const ringCount = 4;
    const colors = [
      this.palette.ringPrimary,
      this.palette.ringSecondary,
      this.palette.ringAccent,
      this.palette.peakCap,
    ];

    ctx.save();
    for (let r = 0; r < ringCount; r++) {
      const baseRadius = maxRadius * (0.26 + r * 0.22) * (1 + energy.bass * 0.34);
      const vertices = 36;
      const direction = r % 2 === 0 ? 1 : -1;
      const rotation = this.phase * (0.65 + r * 0.25) * direction;
      const strokeColor = colors[r % colors.length]!;

      ctx.beginPath();
      for (let v = 0; v <= vertices; v++) {
        const angle = (v / vertices) * Math.PI * 2 + rotation;
        const barIdx = (v + r * 5) % this.barCount;
        const mag = this.smoothLevels[barIdx] ?? 0;
        const harmonic = Math.sin(angle * (3 + r) + this.phase * 2.1) * (2.5 + energy.mid * 7);
        const radius = Math.max(4, baseRadius + mag * maxRadius * 0.36 + harmonic);
        const x = cx + Math.cos(angle) * radius * 1.45;
        const y = cy + Math.sin(angle) * radius;
        if (v === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.closePath();
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = r === 0 ? 2 : 1.35;
      ctx.shadowColor = strokeColor;
      ctx.shadowBlur = 8;
      ctx.stroke();
    }

    // Center pulsing core orb
    const coreRadius = 3 + energy.bass * 9;
    ctx.beginPath();
    ctx.arc(cx, cy, coreRadius, 0, Math.PI * 2);
    ctx.fillStyle = this.palette.ringAccent;
    ctx.shadowColor = this.palette.ringAccent;
    ctx.shadowBlur = 12;
    ctx.fill();
    ctx.restore();
  }

  private drawMirrorWave(ctx: CanvasRenderingContext2D, width: number, height: number): void {
    this.drawBackdropGrid(ctx, width, height);

    const midY = height / 2;
    const padX = 6;
    const usableW = Math.max(10, width - padX * 2);
    const maxAmp = height * 0.44;
    const stepX = usableW / Math.max(1, this.barCount - 1);

    const topGrad = ctx.createLinearGradient(0, midY - maxAmp, 0, midY);
    topGrad.addColorStop(0, this.palette.barHigh);
    topGrad.addColorStop(0.55, this.palette.mirrorTop);
    topGrad.addColorStop(1, this.palette.eqFill);

    const bottomGrad = ctx.createLinearGradient(0, midY, 0, midY + maxAmp);
    bottomGrad.addColorStop(0, this.palette.eqFill);
    bottomGrad.addColorStop(0.55, this.palette.mirrorBottom);
    bottomGrad.addColorStop(1, this.palette.barHigh);

    // Top mirror silhouette
    ctx.beginPath();
    ctx.moveTo(padX, midY);
    for (let i = 0; i < this.barCount; i++) {
      const x = padX + i * stepX;
      const y = midY - Math.max(1.5, (this.smoothLevels[i] ?? 0) * maxAmp);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(padX + usableW, midY);
    ctx.closePath();
    ctx.fillStyle = topGrad;
    ctx.fill();

    // Bottom symmetric reflection
    ctx.beginPath();
    ctx.moveTo(padX, midY);
    for (let i = 0; i < this.barCount; i++) {
      const x = padX + i * stepX;
      const y = midY + Math.max(1.5, (this.smoothLevels[i] ?? 0) * maxAmp * 0.85);
      ctx.lineTo(x, y);
    }
    ctx.lineTo(padX + usableW, midY);
    ctx.closePath();
    ctx.fillStyle = bottomGrad;
    ctx.fill();

    // Horizon line & crisp peak dots
    ctx.strokeStyle = this.palette.peakCap;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.moveTo(padX, midY);
    ctx.lineTo(padX + usableW, midY);
    ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.fillStyle = this.palette.peakCap;
    for (let i = 0; i < this.barCount; i++) {
      const peak = this.peakState.peaks[i] ?? 0;
      if (peak > 0.04) {
        const x = padX + i * stepX;
        const y = midY - peak * maxAmp;
        ctx.fillRect(x - 1.5, y - 1, 3, 2);
      }
    }
  }
}
