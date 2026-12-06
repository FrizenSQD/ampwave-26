import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_PEAK_HOLD_CONFIG,
  VISUALIZER_MODES,
  binSpectrumLogarithmic,
  computeEnergyBands,
  createPeakHoldState,
  nextVisualizerMode,
  updatePeakHold,
} from '../src/core/visualizer.ts';

describe('Visualizer Modes & Peak-Hold Physics', () => {
  it('defines 4 visualizer modes and cycles through all of them in order', () => {
    assert.equal(VISUALIZER_MODES.length, 4);
    assert.equal(nextVisualizerMode('bars'), 'oscilloscope');
    assert.equal(nextVisualizerMode('oscilloscope'), 'milkdrop-rings');
    assert.equal(nextVisualizerMode('milkdrop-rings'), 'mirror-wave');
    assert.equal(nextVisualizerMode('mirror-wave'), 'bars');
  });

  it('snaps peaks upward immediately, latches during holdDurationSec, then falls with gravity', () => {
    const state = createPeakHoldState(3);
    const config = { holdDurationSec: 0.2, gravity: 3.0, minDropVelocity: 0.3 };

    // Instant upward snap
    updatePeakHold(state, [0.9, 0.5, 0.2], 0.016, config);
    assert.deepEqual(state.peaks, [0.9, 0.5, 0.2]);
    assert.deepEqual(state.velocities, [0, 0, 0]);
    assert.deepEqual(state.holdTimers, [0.2, 0.2, 0.2]);

    // Signal drops to 0, but peak stays latched during hold timer (0.08s + 0.08s = 0.16s < 0.2s)
    updatePeakHold(state, [0, 0, 0], 0.08, config);
    updatePeakHold(state, [0, 0, 0], 0.08, config);
    assert.equal(state.peaks[0], 0.9);
    assert.ok(state.holdTimers[0]! > 0);

    // Hold expires and gravity begins pulling the peak cap downward
    updatePeakHold(state, [0, 0, 0], 0.06, config);
    const afterFirstDrop = state.peaks[0]!;
    assert.ok(afterFirstDrop < 0.9, 'Peak should fall once hold timer expires');
    assert.ok(state.velocities[0]! >= config.minDropVelocity);

    // Subsequent step accelerates faster under gravity
    const prevVelocity = state.velocities[0]!;
    updatePeakHold(state, [0, 0, 0], 0.06, config);
    assert.ok(state.velocities[0]! > prevVelocity);
    assert.ok(state.peaks[0]! < afterFirstDrop);

    // Peak never drops below current level
    updatePeakHold(state, [0.6, 0, 0], 0.1, config);
    assert.ok(state.peaks[0]! >= 0.6);
  });

  it('auto-resizes peak state when bar count changes and sanitizes out-of-range inputs', () => {
    const state = createPeakHoldState(2);
    updatePeakHold(state, [1.8, -0.5, Number.NaN, 0.4], 0.016, DEFAULT_PEAK_HOLD_CONFIG);

    assert.equal(state.peaks.length, 4);
    assert.equal(state.peaks[0], 1);
    assert.equal(state.peaks[1], 0);
    assert.equal(state.peaks[2], 0);
    assert.equal(state.peaks[3], 0.4);
  });
});

describe('Logarithmic Spectrum Binning & Energy Bands', () => {
  it('bins empty FFT data to zeros and preserves barCount length', () => {
    const binned = binSpectrumLogarithmic([], 28);
    assert.equal(binned.length, 28);
    assert.ok(binned.every((v) => v === 0));
  });

  it('concentrates low-frequency FFT energy into bass bars and high-frequency energy into treble bars', () => {
    const fftSize = 1024;
    const bassOnly = new Uint8Array(fftSize);
    for (let i = 0; i < 16; i++) {
      bassOnly[i] = 240;
    }

    const bassBars = binSpectrumLogarithmic(bassOnly, 28);
    assert.equal(bassBars.length, 28);
    assert.ok(bassBars[0]! > 0.8, 'First bar should respond strongly to bass energy');
    assert.equal(bassBars[27], 0, 'Top treble bar should stay silent for bass-only signal');

    const trebleOnly = new Uint8Array(fftSize);
    for (let i = 500; i < 760; i++) {
      trebleOnly[i] = 220;
    }
    const trebleBars = binSpectrumLogarithmic(trebleOnly, 28);
    assert.equal(trebleBars[0], 0);
    assert.ok(trebleBars[27]! > 0.85, 'Top treble bar should respond strongly to upper harmonics');
    assert.ok(trebleBars.every((v) => v >= 0 && v <= 1));
  });

  it('computes normalized bass, mid, treble, and weighted overall energy bands', () => {
    assert.deepEqual(computeEnergyBands([]), { bass: 0, mid: 0, treble: 0, overall: 0 });

    const fullScale = new Uint8Array(200).fill(255);
    const maxEnergy = computeEnergyBands(fullScale);
    assert.equal(maxEnergy.bass, 1);
    assert.equal(maxEnergy.mid, 1);
    assert.equal(maxEnergy.treble, 1);
    assert.ok(Math.abs(maxEnergy.overall - 1) < 1e-9);

    // Isolate mids only (bins 8%..35%)
    const midsOnly = new Uint8Array(200);
    for (let i = 16; i < 70; i++) {
      midsOnly[i] = 255;
    }
    const midEnergy = computeEnergyBands(midsOnly);
    assert.equal(midEnergy.bass, 0);
    assert.equal(midEnergy.mid, 1);
    assert.equal(midEnergy.treble, 0);
    assert.ok(Math.abs(midEnergy.overall - 0.35) < 1e-9);
  });
});
