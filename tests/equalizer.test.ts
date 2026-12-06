import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  EQ_BAND_FREQUENCIES,
  EQ_BAND_LABELS,
  EQ_MAX_DB,
  EQ_MIN_DB,
  EQ_PRESETS,
  applyPreset,
  clampDb,
  computeEqCurvePoints,
  createDefaultEqState,
  dbToLinearGain,
  getFilterTypeForBand,
  getPresetById,
  linearGainToDb,
  loadEqState,
  resetEqState,
  saveEqState,
  setBandGain,
  setEqEnabled,
  setPreampGain,
} from '../src/core/equalizer.ts';
import type { StorageLike } from '../src/core/equalizer.ts';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
  };
}

describe('10-band ISO Equalizer', () => {
  it('defines authentic 10-band Winamp 2.x frequencies and labels', () => {
    assert.equal(EQ_BAND_FREQUENCIES.length, 10);
    assert.equal(EQ_BAND_LABELS.length, 10);
    assert.deepEqual(EQ_BAND_FREQUENCIES, [60, 170, 310, 600, 1000, 3000, 6000, 12000, 14000, 16000]);
    assert.equal(EQ_BAND_LABELS[0], '60');
    assert.equal(EQ_BAND_LABELS[4], '1K');
    assert.equal(EQ_BAND_LABELS[9], '16K');
  });

  it('clamps dB values to [-12, +12] and handles non-finite inputs', () => {
    assert.equal(clampDb(-25), EQ_MIN_DB);
    assert.equal(clampDb(25), EQ_MAX_DB);
    assert.equal(clampDb(3.46), 3.5);
    assert.equal(clampDb(-4.14), -4.1);
    assert.equal(clampDb(Number.NaN), 0);
    assert.equal(clampDb(Number.POSITIVE_INFINITY), 0);
  });

  it('converts between decibels and linear amplitude gain accurately', () => {
    assert.equal(dbToLinearGain(0), 1);
    assert.ok(Math.abs(dbToLinearGain(6) - Math.pow(10, 6 / 20)) < 1e-9);
    assert.ok(Math.abs(dbToLinearGain(-6) - Math.pow(10, -6 / 20)) < 1e-9);
    assert.equal(dbToLinearGain(40), dbToLinearGain(12));

    assert.equal(linearGainToDb(1), 0);
    assert.equal(linearGainToDb(dbToLinearGain(7.5)), 7.5);
    assert.equal(linearGainToDb(dbToLinearGain(-9.2)), -9.2);
    assert.equal(linearGainToDb(0), EQ_MIN_DB);
    assert.equal(linearGainToDb(-2), EQ_MIN_DB);
    assert.equal(linearGainToDb(Number.NaN), EQ_MIN_DB);
  });

  it('assigns lowshelf to band 0, highshelf to band 9, and peaking to middle bands', () => {
    assert.equal(getFilterTypeForBand(0), 'lowshelf');
    for (let i = 1; i <= 8; i++) {
      assert.equal(getFilterTypeForBand(i), 'peaking');
    }
    assert.equal(getFilterTypeForBand(9), 'highshelf');
  });

  it('provides 8 valid built-in presets within the dB range', () => {
    assert.equal(EQ_PRESETS.length, 8);
    for (const preset of EQ_PRESETS) {
      assert.equal(preset.bands.length, 10, `Preset ${preset.id} must have 10 bands`);
      assert.ok(preset.preampDb >= EQ_MIN_DB && preset.preampDb <= EQ_MAX_DB);
      for (const db of preset.bands) {
        assert.ok(db >= EQ_MIN_DB && db <= EQ_MAX_DB);
      }
      assert.deepEqual(getPresetById(preset.id), preset);
    }
    assert.equal(getPresetById('nonexistent'), undefined);
  });

  it('updates state immutably for presets, bands, preamp, bypass, and reset', () => {
    const initial = createDefaultEqState();
    assert.equal(initial.enabled, true);
    assert.equal(initial.activePresetId, 'flat');
    assert.deepEqual(initial.bands, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

    const synthwave = applyPreset(initial, 'synthwave-2026');
    assert.equal(synthwave.activePresetId, 'synthwave-2026');
    assert.equal(synthwave.preampDb, 0.5);
    assert.equal(synthwave.bands[0], 5.5);
    assert.equal(initial.activePresetId, 'flat'); // original unchanged

    // Unknown preset keeps existing state reference
    assert.equal(applyPreset(synthwave, 'does-not-exist'), synthwave);

    const tweaked = setBandGain(synthwave, 2, 18);
    assert.equal(tweaked.bands[2], 12);
    assert.equal(tweaked.activePresetId, 'custom');
    assert.equal(synthwave.bands[2], 1.5);

    // Out-of-bounds band index is ignored safely
    assert.equal(setBandGain(tweaked, -1, 5), tweaked);
    assert.equal(setBandGain(tweaked, 10, 5), tweaked);
    assert.equal(setBandGain(tweaked, 1.5, 5), tweaked);

    const preamped = setPreampGain(synthwave, -15);
    assert.equal(preamped.preampDb, -12);
    assert.equal(preamped.activePresetId, 'custom');

    const bypassed = setEqEnabled(preamped, false);
    assert.equal(bypassed.enabled, false);
    assert.deepEqual(bypassed.bands, preamped.bands);

    const reset = resetEqState(bypassed);
    assert.equal(reset.activePresetId, 'flat');
    assert.equal(reset.preampDb, 0);
    assert.deepEqual(reset.bands, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    assert.equal(reset.enabled, false); // preserves enabled toggle
  });

  it('computes normalized EQ visual response curve points', () => {
    const width = 200;
    const height = 50;
    const padding = 5;

    const flatPoints = computeEqCurvePoints([0, 0, 0, 0, 0, 0, 0, 0, 0, 0], 0, width, height, padding);
    assert.equal(flatPoints.length, 10);
    assert.equal(flatPoints[0]!.x, padding);
    assert.equal(flatPoints[9]!.x, width - padding);
    for (const pt of flatPoints) {
      assert.ok(Math.abs(pt.y - height / 2) < 1e-6);
    }

    // +12 dB should map to top (y = padding), -12 dB to bottom (y = height - padding)
    const extremePoints = computeEqCurvePoints([12, -12], 0, width, height, padding);
    assert.ok(Math.abs(extremePoints[0]!.y - padding) < 1e-6);
    assert.ok(Math.abs(extremePoints[1]!.y - (height - padding)) < 1e-6);
  });

  it('persists and restores EQ state from storage and tolerates corrupted payloads', () => {
    const storage = createMemoryStorage();
    const state = setBandGain(applyPreset(createDefaultEqState(), 'techno'), 0, 9.5);
    saveEqState(state, storage);

    const restored = loadEqState(storage);
    assert.deepEqual(restored, state);

    // Null storage returns default
    assert.deepEqual(loadEqState(null), createDefaultEqState());

    // Corrupted JSON falls back cleanly
    const brokenJson = createMemoryStorage({ 'ampwave26.eq.v1': '{not-valid-json' });
    assert.deepEqual(loadEqState(brokenJson), createDefaultEqState());

    // Wrong band count falls back cleanly
    const wrongBands = createMemoryStorage({
      'ampwave26.eq.v1': JSON.stringify({ enabled: true, preampDb: 0, bands: [1, 2, 3], activePresetId: 'custom' }),
    });
    assert.deepEqual(loadEqState(wrongBands), createDefaultEqState());
  });
});
