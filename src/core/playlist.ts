/**
 * Playlist domain model, M3U / #EXTM3U / #EXTINF parser & serializer,
 * JSON playlist import/export, Fisher-Yates shuffle, repeat modes,
 * search filtering, drag-reorder helpers, and playback state machine.
 */

export type TrackSource = 'synth' | 'local-file' | 'url';
export type RepeatMode = 'off' | 'all' | 'one';

export interface TrackItem {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly durationSec: number;
  readonly source: TrackSource;
  readonly uri: string;
  readonly synthId?: string;
  readonly bitrateKbps?: number;
  readonly sampleRateHz?: number;
  readonly channels?: number;
  readonly needsFileReattach?: boolean;
  readonly file?: File;
}

export interface ParsedM3UEntry {
  readonly title: string;
  readonly artist: string;
  readonly durationSec: number;
  readonly uri: string;
}

export interface PlaylistSnapshot {
  readonly tracks: readonly TrackItem[];
  readonly currentIndex: number;
  readonly repeatMode: RepeatMode;
  readonly shuffle: boolean;
}

let trackCounter = 0;

export function generateTrackId(prefix = 'trk'): string {
  trackCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${trackCounter.toString(36)}`;
}

/**
 * Format seconds into classic MM:SS (or H:MM:SS for tracks >= 1 hour).
 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '00:00';
  }
  const rounded = Math.floor(seconds);
  const hours = Math.floor(rounded / 3600);
  const mins = Math.floor((rounded % 3600) / 60);
  const secs = rounded % 60;

  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Format Winamp LCD clock either elapsed (01:24) or remaining (-02:11).
 */
export function formatLcdTime(
  currentSec: number,
  showRemaining: boolean,
  durationSec: number,
): string {
  if (showRemaining && Number.isFinite(durationSec) && durationSec > 0) {
    const remaining = Math.max(0, durationSec - Math.max(0, currentSec));
    return `-${formatDuration(remaining)}`;
  }
  return formatDuration(currentSec);
}

/**
 * Derive artist and title from an #EXTINF display label or filename.
 */
export function splitArtistAndTitle(rawLabel: string): { artist: string; title: string } {
  const cleaned = rawLabel.trim();
  if (!cleaned) {
    return { artist: 'Unknown Artist', title: 'Untitled Track' };
  }
  const separatorIndex = cleaned.indexOf(' - ');
  if (separatorIndex > 0) {
    const artist = cleaned.slice(0, separatorIndex).trim();
    const title = cleaned.slice(separatorIndex + 3).trim();
    if (artist && title) {
      return { artist, title };
    }
  }
  return { artist: 'Unknown Artist', title: cleaned };
}

/**
 * Extract readable track metadata from a filename or URI when #EXTINF is absent.
 */
export function titleFromUri(uri: string): { artist: string; title: string } {
  const trimmed = uri.trim();
  const normalized = trimmed.replaceAll('\\', '/');
  const lastSegment = normalized.split('/').pop() ?? trimmed;
  let decoded = lastSegment;
  try {
    decoded = decodeURIComponent(lastSegment);
  } catch {
    decoded = lastSegment;
  }
  const withoutQuery = decoded.split('?')[0] ?? decoded;
  const withoutExt = withoutQuery.replace(/\.[a-z0-9]{2,5}$/i, '');
  const cleanName = withoutExt.replace(/[_]+/g, ' ').trim();
  return splitArtistAndTitle(cleanName || 'Untitled Track');
}

/**
 * Parse M3U / Extended M3U (#EXTM3U / #EXTINF) text into structured entries.
 * Ignores blank lines, BOMs, and arbitrary comment directives.
 */
export function parseM3U(content: string): ParsedM3UEntry[] {
  const normalized = content.replace(/^\uFEFF/, '');
  const lines = normalized.split(/\r?\n/);
  const entries: ParsedM3UEntry[] = [];

  let pendingMeta: { durationSec: number; artist: string; title: string } | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }

    if (line.toUpperCase().startsWith('#EXTINF:')) {
      const payload = line.slice('#EXTINF:'.length);
      const commaIdx = payload.indexOf(',');
      let durationSec = 0;
      let label = '';

      if (commaIdx === -1) {
        const parsedNum = Number.parseFloat(payload.trim());
        durationSec = Number.isFinite(parsedNum) && parsedNum > 0 ? Math.round(parsedNum) : 0;
      } else {
        const parsedNum = Number.parseFloat(payload.slice(0, commaIdx).trim());
        durationSec = Number.isFinite(parsedNum) && parsedNum > 0 ? Math.round(parsedNum) : 0;
        label = payload.slice(commaIdx + 1).trim();
      }

      const { artist, title } = splitArtistAndTitle(label);
      pendingMeta = { durationSec, artist, title };
      continue;
    }

    if (line.startsWith('#')) {
      // Ignore #EXTM3U, #EXT-X-*, and plain comments.
      continue;
    }

    if (pendingMeta) {
      const fallback = titleFromUri(line);
      entries.push({
        uri: line,
        durationSec: pendingMeta.durationSec,
        artist: pendingMeta.title === 'Untitled Track' ? fallback.artist : pendingMeta.artist,
        title: pendingMeta.title === 'Untitled Track' ? fallback.title : pendingMeta.title,
      });
      pendingMeta = null;
    } else {
      const derived = titleFromUri(line);
      entries.push({
        uri: line,
        durationSec: 0,
        artist: derived.artist,
        title: derived.title,
      });
    }
  }

  return entries;
}

/**
 * Convert parsed M3U entries into playable TrackItem records.
 */
export function m3uEntriesToTracks(entries: readonly ParsedM3UEntry[]): TrackItem[] {
  return entries.map((entry) => {
    const isSynth = entry.uri.startsWith('synth://');
    const synthId = isSynth ? entry.uri.slice('synth://'.length).trim() : undefined;
    return {
      id: generateTrackId('m3u'),
      title: entry.title,
      artist: entry.artist,
      durationSec: entry.durationSec,
      source: isSynth ? 'synth' : 'url',
      uri: entry.uri,
      synthId,
      bitrateKbps: isSynth ? 320 : 192,
      sampleRateHz: 48000,
    };
  });
}

/**
 * Serialize TrackItems into standard #EXTM3U / #EXTINF format.
 */
export function serializeM3U(tracks: readonly TrackItem[]): string {
  const lines: string[] = ['#EXTM3U'];
  for (const track of tracks) {
    const duration =
      Number.isFinite(track.durationSec) && track.durationSec > 0
        ? Math.round(track.durationSec)
        : -1;
    const label =
      track.artist && track.artist !== 'Unknown Artist'
        ? `${track.artist} - ${track.title}`
        : track.title;
    lines.push(`#EXTINF:${duration},${label}`);
    lines.push(track.uri);
  }
  return `${lines.join('\n')}\n`;
}

interface SerializedPlaylistFile {
  readonly format: 'ampwave-26-playlist';
  readonly version: 1;
  readonly exportedAt: string;
  readonly tracks: readonly {
    readonly id: string;
    readonly title: string;
    readonly artist: string;
    readonly durationSec: number;
    readonly source: TrackSource;
    readonly uri: string;
    readonly synthId?: string;
    readonly bitrateKbps?: number;
    readonly sampleRateHz?: number;
  }[];
}

export function exportPlaylistJson(tracks: readonly TrackItem[]): string {
  const payload: SerializedPlaylistFile = {
    format: 'ampwave-26-playlist',
    version: 1,
    exportedAt: new Date().toISOString(),
    tracks: tracks.map((track) => ({
      id: track.id,
      title: track.title,
      artist: track.artist,
      durationSec: Math.max(0, Math.round(track.durationSec)),
      source: track.source,
      uri: track.uri,
      ...(track.synthId ? { synthId: track.synthId } : {}),
      ...(track.bitrateKbps ? { bitrateKbps: track.bitrateKbps } : {}),
      ...(track.sampleRateHz ? { sampleRateHz: track.sampleRateHz } : {}),
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function importPlaylistJson(rawJson: string): TrackItem[] {
  const parsed: unknown = JSON.parse(rawJson);
  const list = Array.isArray(parsed)
    ? parsed
    : typeof parsed === 'object' &&
        parsed !== null &&
        'tracks' in parsed &&
        Array.isArray((parsed as { tracks: unknown }).tracks)
      ? (parsed as { tracks: unknown[] }).tracks
      : null;

  if (!list) {
    throw new Error('Invalid JSON playlist format: expected an array or { tracks: [...] }.');
  }

  const tracks: TrackItem[] = [];
  for (const item of list) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const candidate = item as Record<string, unknown>;
    const uri = typeof candidate['uri'] === 'string' ? candidate['uri'].trim() : '';
    if (!uri) {
      continue;
    }
    const fallback = titleFromUri(uri);
    const title =
      typeof candidate['title'] === 'string' && candidate['title'].trim()
        ? candidate['title'].trim()
        : fallback.title;
    const artist =
      typeof candidate['artist'] === 'string' && candidate['artist'].trim()
        ? candidate['artist'].trim()
        : fallback.artist;
    const durationRaw = candidate['durationSec'];
    const durationSec =
      typeof durationRaw === 'number' && Number.isFinite(durationRaw) && durationRaw >= 0
        ? durationRaw
        : 0;
    const rawSource = candidate['source'];
    const source: TrackSource =
      rawSource === 'synth' || rawSource === 'local-file' || rawSource === 'url'
        ? rawSource
        : uri.startsWith('synth://')
          ? 'synth'
          : 'url';

    tracks.push({
      id:
        typeof candidate['id'] === 'string' && candidate['id'].trim()
          ? candidate['id'].trim()
          : generateTrackId('json'),
      title,
      artist,
      durationSec,
      source,
      uri,
      synthId:
        typeof candidate['synthId'] === 'string'
          ? candidate['synthId']
          : source === 'synth' && uri.startsWith('synth://')
            ? uri.slice('synth://'.length)
            : undefined,
      bitrateKbps: typeof candidate['bitrateKbps'] === 'number' ? candidate['bitrateKbps'] : undefined,
      sampleRateHz:
        typeof candidate['sampleRateHz'] === 'number' ? candidate['sampleRateHz'] : undefined,
      channels: typeof candidate['channels'] === 'number' ? candidate['channels'] : undefined,
      ...(source === 'local-file' ? { needsFileReattach: true } : {}),
    });
  }

  return tracks;
}

/**
 * Deterministic Mulberry32 PRNG for reproducible shuffle testing.
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Unbiased Fisher-Yates shuffle returning a new array.
 */
export function fisherYatesShuffle<T>(
  items: readonly T[],
  rng: () => number = Math.random,
): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const raw = rng();
    const clamped = Number.isFinite(raw) ? Math.min(0.999999999, Math.max(0, raw)) : 0;
    const j = Math.floor(clamped * (i + 1));
    const tmp = result[i]!;
    result[i] = result[j]!;
    result[j] = tmp;
  }
  return result;
}

/**
 * Pure drag-and-drop list reorder helper.
 */
export function reorderList<T>(items: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length ||
    fromIndex === toIndex
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  if (moved !== undefined) {
    next.splice(toIndex, 0, moved);
  }
  return next;
}

/**
 * Case-insensitive search across title, artist, and URI.
 */
export function filterTracks(tracks: readonly TrackItem[], query: string): TrackItem[] {
  const needle = query.trim().toLowerCase();
  if (!needle) {
    return [...tracks];
  }
  return tracks.filter(
    (track) =>
      track.title.toLowerCase().includes(needle) ||
      track.artist.toLowerCase().includes(needle) ||
      track.uri.toLowerCase().includes(needle),
  );
}

/**
 * Stateful playlist controller handling repeat modes, shuffle order,
 * selection, drag-reorder, addition, and deletion.
 */
export class PlaylistManager {
  private tracks: TrackItem[];
  private currentIndex: number;
  private repeatMode: RepeatMode;
  private shuffle: boolean;
  private shuffleOrder: number[];
  private shufflePos: number;
  private readonly rng: () => number;

  constructor(initialTracks: readonly TrackItem[] = [], rng: () => number = Math.random) {
    this.tracks = [...initialTracks];
    this.currentIndex = this.tracks.length > 0 ? 0 : -1;
    this.repeatMode = 'off';
    this.shuffle = false;
    this.shuffleOrder = [];
    this.shufflePos = 0;
    this.rng = rng;
  }

  public getTracks(): readonly TrackItem[] {
    return this.tracks;
  }

  public getCurrentIndex(): number {
    return this.currentIndex;
  }

  public getCurrentTrack(): TrackItem | null {
    if (this.currentIndex < 0 || this.currentIndex >= this.tracks.length) {
      return null;
    }
    return this.tracks[this.currentIndex] ?? null;
  }

  public getRepeatMode(): RepeatMode {
    return this.repeatMode;
  }

  public isShuffleEnabled(): boolean {
    return this.shuffle;
  }

  public getTotalDurationSec(): number {
    return this.tracks.reduce(
      (sum, track) => sum + (Number.isFinite(track.durationSec) && track.durationSec > 0 ? track.durationSec : 0),
      0,
    );
  }

  public getSnapshot(): PlaylistSnapshot {
    return {
      tracks: [...this.tracks],
      currentIndex: this.currentIndex,
      repeatMode: this.repeatMode,
      shuffle: this.shuffle,
    };
  }

  public search(query: string): TrackItem[] {
    return filterTracks(this.tracks, query);
  }

  public selectTrack(index: number): TrackItem | null {
    if (!Number.isInteger(index) || index < 0 || index >= this.tracks.length) {
      return null;
    }
    this.currentIndex = index;
    if (this.shuffle) {
      const pos = this.shuffleOrder.indexOf(index);
      if (pos >= 0) {
        this.shufflePos = pos;
      } else {
        this.rebuildShuffleOrder(index);
      }
    }
    return this.tracks[this.currentIndex] ?? null;
  }

  public selectById(id: string): TrackItem | null {
    const idx = this.tracks.findIndex((track) => track.id === id);
    return idx >= 0 ? this.selectTrack(idx) : null;
  }

  public setRepeatMode(mode: RepeatMode): RepeatMode {
    this.repeatMode = mode;
    return this.repeatMode;
  }

  public cycleRepeatMode(): RepeatMode {
    if (this.repeatMode === 'off') {
      this.repeatMode = 'all';
    } else if (this.repeatMode === 'all') {
      this.repeatMode = 'one';
    } else {
      this.repeatMode = 'off';
    }
    return this.repeatMode;
  }

  public setShuffle(enabled: boolean): boolean {
    this.shuffle = enabled;
    if (this.shuffle) {
      this.rebuildShuffleOrder(this.currentIndex);
    } else {
      this.shuffleOrder = [];
      this.shufflePos = 0;
    }
    return this.shuffle;
  }

  public toggleShuffle(): boolean {
    return this.setShuffle(!this.shuffle);
  }

  /**
   * Advance to the next track.
   * @param autoAdvance When true (track naturally ended), repeat='one' replays current track.
   */
  public next(autoAdvance = false): TrackItem | null {
    if (this.tracks.length === 0) {
      this.currentIndex = -1;
      return null;
    }

    if (autoAdvance && this.repeatMode === 'one') {
      if (this.currentIndex < 0) {
        this.currentIndex = 0;
      }
      return this.tracks[this.currentIndex] ?? null;
    }

    if (this.shuffle) {
      if (this.shuffleOrder.length !== this.tracks.length) {
        this.rebuildShuffleOrder(this.currentIndex);
      }
      if (this.shufflePos + 1 < this.shuffleOrder.length) {
        this.shufflePos += 1;
        this.currentIndex = this.shuffleOrder[this.shufflePos]!;
        return this.tracks[this.currentIndex] ?? null;
      }
      if (this.repeatMode === 'all') {
        this.rebuildShuffleOrder(-1);
        this.shufflePos = 0;
        this.currentIndex = this.shuffleOrder[0] ?? 0;
        return this.tracks[this.currentIndex] ?? null;
      }
      if (!autoAdvance) {
        // Manual skip at end wraps around to keep transport responsive.
        this.rebuildShuffleOrder(-1);
        this.shufflePos = 0;
        this.currentIndex = this.shuffleOrder[0] ?? 0;
        return this.tracks[this.currentIndex] ?? null;
      }
      return null;
    }

    const nextIdx = this.currentIndex + 1;
    if (nextIdx < this.tracks.length) {
      this.currentIndex = nextIdx;
      return this.tracks[this.currentIndex] ?? null;
    }

    if (this.repeatMode === 'all' || !autoAdvance) {
      this.currentIndex = 0;
      return this.tracks[0] ?? null;
    }

    return null;
  }

  public previous(): TrackItem | null {
    if (this.tracks.length === 0) {
      this.currentIndex = -1;
      return null;
    }

    if (this.shuffle) {
      if (this.shuffleOrder.length !== this.tracks.length) {
        this.rebuildShuffleOrder(this.currentIndex);
      }
      if (this.shufflePos > 0) {
        this.shufflePos -= 1;
        this.currentIndex = this.shuffleOrder[this.shufflePos]!;
        return this.tracks[this.currentIndex] ?? null;
      }
      this.shufflePos = this.shuffleOrder.length - 1;
      this.currentIndex = this.shuffleOrder[this.shufflePos]!;
      return this.tracks[this.currentIndex] ?? null;
    }

    if (this.currentIndex > 0) {
      this.currentIndex -= 1;
    } else {
      this.currentIndex = this.tracks.length - 1;
    }
    return this.tracks[this.currentIndex] ?? null;
  }

  public addTracks(newTracks: readonly TrackItem[]): void {
    if (newTracks.length === 0) {
      return;
    }
    const wasEmpty = this.tracks.length === 0;
    this.tracks = [...this.tracks, ...newTracks];
    if (wasEmpty) {
      this.currentIndex = 0;
    }
    if (this.shuffle) {
      this.rebuildShuffleOrder(this.currentIndex);
    }
  }

  public replaceTracks(newTracks: readonly TrackItem[]): void {
    this.tracks = [...newTracks];
    this.currentIndex = this.tracks.length > 0 ? 0 : -1;
    if (this.shuffle) {
      this.rebuildShuffleOrder(this.currentIndex);
    }
  }

  public updateTrackDuration(trackId: string, durationSec: number): void {
    if (!Number.isFinite(durationSec) || durationSec <= 0) {
      return;
    }
    this.tracks = this.tracks.map((track) =>
      track.id === trackId ? { ...track, durationSec } : track,
    );
  }

  public removeTrack(index: number): TrackItem | null {
    if (!Number.isInteger(index) || index < 0 || index >= this.tracks.length) {
      return null;
    }
    const [removed] = this.tracks.splice(index, 1);
    if (this.tracks.length === 0) {
      this.currentIndex = -1;
    } else if (index < this.currentIndex) {
      this.currentIndex -= 1;
    } else if (index === this.currentIndex && this.currentIndex >= this.tracks.length) {
      this.currentIndex = this.tracks.length - 1;
    }
    if (this.shuffle) {
      this.rebuildShuffleOrder(this.currentIndex);
    }
    return removed ?? null;
  }

  public reorder(fromIndex: number, toIndex: number): void {
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= this.tracks.length ||
      toIndex >= this.tracks.length
    ) {
      return;
    }
    const currentId = this.getCurrentTrack()?.id ?? null;
    this.tracks = reorderList(this.tracks, fromIndex, toIndex);
    if (currentId) {
      this.currentIndex = this.tracks.findIndex((track) => track.id === currentId);
    }
    if (this.shuffle) {
      this.rebuildShuffleOrder(this.currentIndex);
    }
  }

  public clear(): void {
    this.tracks = [];
    this.currentIndex = -1;
    this.shuffleOrder = [];
    this.shufflePos = 0;
  }

  private rebuildShuffleOrder(pinCurrentIndex: number): void {
    const indices = this.tracks.map((_, idx) => idx);
    if (indices.length === 0) {
      this.shuffleOrder = [];
      this.shufflePos = 0;
      return;
    }
    if (pinCurrentIndex >= 0 && pinCurrentIndex < indices.length) {
      const rest = indices.filter((idx) => idx !== pinCurrentIndex);
      this.shuffleOrder = [pinCurrentIndex, ...fisherYatesShuffle(rest, this.rng)];
      this.shufflePos = 0;
    } else {
      this.shuffleOrder = fisherYatesShuffle(indices, this.rng);
      this.shufflePos = 0;
    }
  }
}
