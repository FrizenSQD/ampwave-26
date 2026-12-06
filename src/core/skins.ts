/**
 * Switchable visual themes ("skins") inspired by Winamp's legendary skinning culture.
 * Includes CSS theme identifiers, Canvas 2D palettes for real-time visualizers & EQ curves,
 * and localStorage persistence.
 */

import type { StorageLike } from './equalizer.ts';

export type SkinId = 'classic-1999' | 'cyber-2026' | 'obsidian-studio';

export interface VisualizerPalette {
  readonly background: string;
  readonly grid: string;
  readonly barLow: string;
  readonly barMid: string;
  readonly barHigh: string;
  readonly peakCap: string;
  readonly scopeStroke: string;
  readonly scopeGlow: string;
  readonly ringPrimary: string;
  readonly ringSecondary: string;
  readonly ringAccent: string;
  readonly mirrorTop: string;
  readonly mirrorBottom: string;
  readonly eqCurve: string;
  readonly eqFill: string;
  readonly eqZeroLine: string;
}

export interface SkinDefinition {
  readonly id: SkinId;
  readonly name: string;
  readonly shortLabel: string;
  readonly tagline: string;
  readonly palette: VisualizerPalette;
}

export const DEFAULT_SKIN_ID: SkinId = 'classic-1999';
export const SKIN_STORAGE_KEY = 'ampwave26.skin.v1';

export const SKINS: readonly SkinDefinition[] = [
  {
    id: 'classic-1999',
    name: 'Classic 1999',
    shortLabel: '1999',
    tagline: 'Metallic slate chassis, phosphor LCD digits, and classic amber/red LED spectrum',
    palette: {
      background: '#050a07',
      grid: 'rgba(41, 255, 98, 0.10)',
      barLow: '#23e65d',
      barMid: '#f5b82e',
      barHigh: '#ff3b30',
      peakCap: '#d8ffe4',
      scopeStroke: '#29ff62',
      scopeGlow: 'rgba(41, 255, 98, 0.65)',
      ringPrimary: '#29ff62',
      ringSecondary: '#f5b82e',
      ringAccent: '#ff453a',
      mirrorTop: '#29ff62',
      mirrorBottom: '#0ea84a',
      eqCurve: '#32ff6a',
      eqFill: 'rgba(41, 255, 98, 0.18)',
      eqZeroLine: 'rgba(130, 170, 145, 0.25)',
    },
  },
  {
    id: 'cyber-2026',
    name: 'Cyber 2026',
    shortLabel: 'CYBER',
    tagline: 'Refined dark glass studio deck with electric cyan and magenta telemetry',
    palette: {
      background: '#060914',
      grid: 'rgba(0, 240, 255, 0.11)',
      barLow: '#00f0ff',
      barMid: '#7c5cff',
      barHigh: '#ff2e97',
      peakCap: '#ffffff',
      scopeStroke: '#00f0ff',
      scopeGlow: 'rgba(0, 240, 255, 0.72)',
      ringPrimary: '#00f0ff',
      ringSecondary: '#7c5cff',
      ringAccent: '#ff2e97',
      mirrorTop: '#00f0ff',
      mirrorBottom: '#ff2e97',
      eqCurve: '#00f0ff',
      eqFill: 'rgba(0, 240, 255, 0.16)',
      eqZeroLine: 'rgba(148, 179, 255, 0.22)',
    },
  },
  {
    id: 'obsidian-studio',
    name: 'Obsidian Studio',
    shortLabel: 'STUDIO',
    tagline: 'Minimalist Braun & Teenage Engineering matte hardware with warm amber optics',
    palette: {
      background: '#0f0f10',
      grid: 'rgba(255, 245, 230, 0.08)',
      barLow: '#e5ddd0',
      barMid: '#ff9533',
      barHigh: '#ff4d1a',
      peakCap: '#fff8ef',
      scopeStroke: '#ff7a1a',
      scopeGlow: 'rgba(255, 122, 26, 0.55)',
      ringPrimary: '#ff7a1a',
      ringSecondary: '#e5ddd0',
      ringAccent: '#ff3b1f',
      mirrorTop: '#ff7a1a',
      mirrorBottom: '#c9bfb0',
      eqCurve: '#ff7a1a',
      eqFill: 'rgba(255, 122, 26, 0.16)',
      eqZeroLine: 'rgba(229, 221, 208, 0.20)',
    },
  },
] as const;

export function isSkinId(value: unknown): value is SkinId {
  return value === 'classic-1999' || value === 'cyber-2026' || value === 'obsidian-studio';
}

export function getSkinById(id: string): SkinDefinition {
  const found = SKINS.find((skin) => skin.id === id);
  return found ?? SKINS[0]!;
}

export function nextSkinId(current: SkinId): SkinId {
  const idx = SKINS.findIndex((skin) => skin.id === current);
  const nextIdx = (idx + 1) % SKINS.length;
  return SKINS[nextIdx]!.id;
}

export function loadSavedSkin(storage: StorageLike | null): SkinId {
  if (!storage) {
    return DEFAULT_SKIN_ID;
  }
  try {
    const raw = storage.getItem(SKIN_STORAGE_KEY);
    return isSkinId(raw) ? raw : DEFAULT_SKIN_ID;
  } catch {
    return DEFAULT_SKIN_ID;
  }
}

export function saveSkin(id: SkinId, storage: StorageLike | null): void {
  if (!storage) {
    return;
  }
  try {
    storage.setItem(SKIN_STORAGE_KEY, id);
  } catch {
    // Ignore storage write errors in restricted contexts.
  }
}
