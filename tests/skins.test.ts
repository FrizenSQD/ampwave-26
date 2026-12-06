import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEFAULT_SKIN_ID,
  SKINS,
  SKIN_STORAGE_KEY,
  getSkinById,
  isSkinId,
  loadSavedSkin,
  nextSkinId,
  saveSkin,
} from '../src/core/skins.ts';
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

describe('Visual Skins & Palette Definitions', () => {
  it('defines 3 distinct skins with complete Canvas 2D palettes', () => {
    assert.equal(SKINS.length, 3);
    const ids = SKINS.map((s) => s.id);
    assert.deepEqual(ids, ['classic-1999', 'cyber-2026', 'obsidian-studio']);

    for (const skin of SKINS) {
      assert.ok(skin.name.length > 0);
      assert.ok(skin.shortLabel.length > 0);
      assert.ok(skin.palette.background.startsWith('#'));
      assert.ok(skin.palette.barLow.length > 0);
      assert.ok(skin.palette.barMid.length > 0);
      assert.ok(skin.palette.barHigh.length > 0);
      assert.ok(skin.palette.peakCap.length > 0);
      assert.ok(skin.palette.eqCurve.length > 0);
    }
  });

  it('validates skin IDs, falls back gracefully, and cycles in order', () => {
    assert.equal(isSkinId('classic-1999'), true);
    assert.equal(isSkinId('cyber-2026'), true);
    assert.equal(isSkinId('obsidian-studio'), true);
    assert.equal(isSkinId('winamp-2099'), false);
    assert.equal(isSkinId(null), false);

    assert.equal(getSkinById('cyber-2026').id, 'cyber-2026');
    assert.equal(getSkinById('unknown-skin').id, DEFAULT_SKIN_ID);

    assert.equal(nextSkinId('classic-1999'), 'cyber-2026');
    assert.equal(nextSkinId('cyber-2026'), 'obsidian-studio');
    assert.equal(nextSkinId('obsidian-studio'), 'classic-1999');
  });

  it('saves and loads persisted skin IDs safely', () => {
    const storage = createMemoryStorage();
    assert.equal(loadSavedSkin(storage), DEFAULT_SKIN_ID);
    assert.equal(loadSavedSkin(null), DEFAULT_SKIN_ID);

    saveSkin('obsidian-studio', storage);
    assert.equal(storage.getItem(SKIN_STORAGE_KEY), 'obsidian-studio');
    assert.equal(loadSavedSkin(storage), 'obsidian-studio');

    const corrupted = createMemoryStorage({ [SKIN_STORAGE_KEY]: 'invalid-skin' });
    assert.equal(loadSavedSkin(corrupted), DEFAULT_SKIN_ID);
  });
});
