import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  PlaylistManager,
  createSeededRng,
  exportPlaylistJson,
  filterTracks,
  fisherYatesShuffle,
  formatDuration,
  formatLcdTime,
  importPlaylistJson,
  m3uEntriesToTracks,
  parseM3U,
  reorderList,
  serializeM3U,
  splitArtistAndTitle,
  titleFromUri,
} from '../src/core/playlist.ts';
import type { TrackItem } from '../src/core/playlist.ts';

function makeTrack(id: string, artist: string, title: string, durationSec: number): TrackItem {
  return {
    id,
    artist,
    title,
    durationSec,
    source: 'url',
    uri: `https://example.com/${id}.mp3`,
    bitrateKbps: 320,
    sampleRateHz: 48000,
  };
}

describe('Playlist Formatting & Metadata Helpers', () => {
  it('formats durations into MM:SS and H:MM:SS cleanly', () => {
    assert.equal(formatDuration(0), '00:00');
    assert.equal(formatDuration(-10), '00:00');
    assert.equal(formatDuration(Number.NaN), '00:00');
    assert.equal(formatDuration(65.9), '01:05');
    assert.equal(formatDuration(3661), '1:01:01');
  });

  it('formats LCD clock in elapsed and remaining modes', () => {
    assert.equal(formatLcdTime(42, false, 120), '00:42');
    assert.equal(formatLcdTime(42, true, 120), '-01:18');
    assert.equal(formatLcdTime(150, true, 120), '-00:00');
    // Falls back to elapsed when total duration is unknown
    assert.equal(formatLcdTime(15, true, 0), '00:15');
  });

  it('parses artist/title labels and derives metadata from filenames and URIs', () => {
    assert.deepEqual(splitArtistAndTitle('Daft Punk - Digital Love'), {
      artist: 'Daft Punk',
      title: 'Digital Love',
    });
    assert.deepEqual(splitArtistAndTitle('Solo Track'), {
      artist: 'Unknown Artist',
      title: 'Solo Track',
    });
    assert.deepEqual(splitArtistAndTitle('   '), {
      artist: 'Unknown Artist',
      title: 'Untitled Track',
    });

    assert.deepEqual(titleFromUri('C:\\Music\\Nullsoft_Crew_-_Llama_Whip.mp3'), {
      artist: 'Nullsoft Crew',
      title: 'Llama Whip',
    });
    assert.deepEqual(titleFromUri('https://cdn.example.com/audio/Night%20Drive.flac?token=abc'), {
      artist: 'Unknown Artist',
      title: 'Night Drive',
    });
  });
});

describe('M3U & JSON Playlist Serialization', () => {
  it('parses Extended M3U (#EXTM3U / #EXTINF) with BOM, CRLF, comments, and synth URIs', () => {
    const m3u = [
      '\uFEFF#EXTM3U',
      '# Custom comment line',
      '',
      '#EXTINF:198,Synthwave Rider - Midnight Grid',
      'https://cdn.example.com/midnight-grid.mp3',
      '#EXTINF:65,AmpWave Synth - Neon Midnight',
      'synth://neon-midnight',
      'C:\\Tracks\\Ambient_Session.ogg',
      '#EXTINF:-1,Stream Radio',
      'https://stream.example.com/live',
    ].join('\r\n');

    const entries = parseM3U(m3u);
    assert.equal(entries.length, 4);

    assert.deepEqual(entries[0], {
      artist: 'Synthwave Rider',
      title: 'Midnight Grid',
      durationSec: 198,
      uri: 'https://cdn.example.com/midnight-grid.mp3',
    });
    assert.equal(entries[1]!.uri, 'synth://neon-midnight');
    assert.equal(entries[2]!.durationSec, 0);
    assert.equal(entries[2]!.title, 'Ambient Session');
    assert.equal(entries[3]!.durationSec, 0);
    assert.equal(entries[3]!.title, 'Stream Radio');

    const tracks = m3uEntriesToTracks(entries);
    assert.equal(tracks[0]!.source, 'url');
    assert.equal(tracks[1]!.source, 'synth');
    assert.equal(tracks[1]!.synthId, 'neon-midnight');
  });

  it('round-trips TrackItems through serializeM3U -> parseM3U', () => {
    const original: TrackItem[] = [
      {
        id: 't1',
        artist: 'AmpWave Synth',
        title: 'Neon Midnight',
        durationSec: 65,
        source: 'synth',
        uri: 'synth://neon-midnight',
        synthId: 'neon-midnight',
      },
      {
        id: 't2',
        artist: 'Unknown Artist',
        title: 'Live Stream',
        durationSec: 0,
        source: 'url',
        uri: 'https://example.com/stream.ogg',
      },
    ];

    const serialized = serializeM3U(original);
    assert.ok(serialized.startsWith('#EXTM3U\n'));
    assert.ok(serialized.includes('#EXTINF:65,AmpWave Synth - Neon Midnight\n'));
    assert.ok(serialized.includes('#EXTINF:-1,Live Stream\n'));

    const reparsed = parseM3U(serialized);
    assert.equal(reparsed.length, 2);
    assert.equal(reparsed[0]!.artist, 'AmpWave Synth');
    assert.equal(reparsed[0]!.title, 'Neon Midnight');
    assert.equal(reparsed[0]!.durationSec, 65);
    assert.equal(reparsed[1]!.artist, 'Unknown Artist');
    assert.equal(reparsed[1]!.title, 'Live Stream');
    assert.equal(reparsed[1]!.durationSec, 0);
  });

  it('round-trips TrackItems through exportPlaylistJson -> importPlaylistJson and rejects invalid payloads', () => {
    const original = [
      makeTrack('a1', 'Artist One', 'Track One', 142),
      {
        id: 'a2',
        artist: 'AmpWave',
        title: 'Llama Whip',
        durationSec: 56,
        source: 'synth' as const,
        uri: 'synth://llama-whip',
        synthId: 'llama-whip',
        bitrateKbps: 320,
        sampleRateHz: 48000,
      },
    ];

    const json = exportPlaylistJson(original);
    const parsedMeta = JSON.parse(json) as { format: string; version: number; tracks: unknown[] };
    assert.equal(parsedMeta.format, 'ampwave-26-playlist');
    assert.equal(parsedMeta.version, 1);

    const restored = importPlaylistJson(json);
    assert.equal(restored.length, 2);
    assert.equal(restored[0]!.id, 'a1');
    assert.equal(restored[1]!.source, 'synth');
    assert.equal(restored[1]!.synthId, 'llama-whip');

    // Also supports bare JSON array of track objects
    const fromArray = importPlaylistJson(JSON.stringify([{ uri: 'synth://deep-focus', durationSec: 80 }]));
    assert.equal(fromArray.length, 1);
    assert.equal(fromArray[0]!.source, 'synth');
    assert.equal(fromArray[0]!.synthId, 'deep-focus');

    // Rejects invalid structure
    assert.throws(() => importPlaylistJson('{"foo":"bar"}'), /Invalid JSON playlist format/);
    assert.throws(() => importPlaylistJson('{broken'), SyntaxError);
  });
});

describe('Playlist Pure Helpers & State Machine', () => {
  it('shuffles deterministically with seeded PRNG without losing or duplicating elements', () => {
    const source = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    const runA = fisherYatesShuffle(source, createSeededRng(2026));
    const runB = fisherYatesShuffle(source, createSeededRng(2026));

    assert.deepEqual(runA, runB);
    assert.notDeepEqual(runA, source);
    assert.deepEqual([...runA].sort((a, b) => a - b), source);
  });

  it('reorders lists immutably and filters tracks case-insensitively', () => {
    assert.deepEqual(reorderList(['a', 'b', 'c', 'd'], 3, 1), ['a', 'd', 'b', 'c']);
    assert.deepEqual(reorderList(['a', 'b', 'c'], -1, 2), ['a', 'b', 'c']);
    assert.deepEqual(reorderList(['a', 'b', 'c'], 1, 1), ['a', 'b', 'c']);

    const tracks = [
      makeTrack('1', 'AmpWave Synth', 'Neon Midnight', 65),
      makeTrack('2', 'Nullsoft Nostalgia', 'Llama Whip', 56),
      makeTrack('3', 'AmpWave Studio', 'Deep Focus', 80),
    ];
    assert.equal(filterTracks(tracks, '').length, 3);
    assert.equal(filterTracks(tracks, 'AMPWAVE').length, 2);
    assert.equal(filterTracks(tracks, 'llama').length, 1);
    assert.equal(filterTracks(tracks, '3.mp3').length, 1);
  });

  it('manages repeat modes (off, all, one) across autoAdvance and manual navigation', () => {
    const tracks = [
      makeTrack('1', 'A', 'One', 60),
      makeTrack('2', 'B', 'Two', 90),
      makeTrack('3', 'C', 'Three', 120),
    ];
    const pm = new PlaylistManager(tracks);
    assert.equal(pm.getCurrentIndex(), 0);
    assert.equal(pm.getTotalDurationSec(), 270);
    assert.equal(pm.getRepeatMode(), 'off');

    // Sequential progression with repeat=off
    assert.equal(pm.next(true)?.id, '2');
    assert.equal(pm.next(true)?.id, '3');
    assert.equal(pm.next(true), null); // stops at end on autoAdvance

    // Manual next wraps around even with repeat=off
    assert.equal(pm.next(false)?.id, '1');
    // Previous from index 0 wraps to last track
    assert.equal(pm.previous()?.id, '3');

    // Cycle repeat modes: off -> all -> one -> off
    assert.equal(pm.cycleRepeatMode(), 'all');
    assert.equal(pm.next(true)?.id, '1'); // wraps automatically on autoAdvance

    assert.equal(pm.cycleRepeatMode(), 'one');
    assert.equal(pm.next(true)?.id, '1'); // autoAdvance replays same track
    assert.equal(pm.next(false)?.id, '2'); // manual skip still moves forward

    assert.equal(pm.cycleRepeatMode(), 'off');
  });

  it('supports seeded shuffle order traversal without immediate repeats until exhausted', () => {
    const tracks = [
      makeTrack('1', 'A', 'T1', 30),
      makeTrack('2', 'B', 'T2', 30),
      makeTrack('3', 'C', 'T3', 30),
      makeTrack('4', 'D', 'T4', 30),
    ];
    const pm = new PlaylistManager(tracks, createSeededRng(42));
    pm.selectTrack(0);
    assert.equal(pm.toggleShuffle(), true);

    const visited = [pm.getCurrentTrack()!.id];
    for (let i = 0; i < 3; i++) {
      const next = pm.next(true);
      assert.ok(next !== null);
      visited.push(next.id);
    }
    assert.equal(new Set(visited).size, 4, 'Must visit all 4 tracks before repeating');
    assert.equal(pm.next(true), null, 'Stops at end of shuffled cycle when repeat=off');

    // Previous traverses backwards through shuffle order
    const prev = pm.previous();
    assert.equal(prev?.id, visited[2]);

    // With repeat=all, autoAdvance starts a fresh shuffle cycle
    pm.setRepeatMode('all');
    pm.next(true); // move back to last slot
    const wrapped = pm.next(true);
    assert.ok(wrapped !== null);
  });

  it('maintains currentIndex invariants across add, remove, reorder, updateDuration, and clear', () => {
    const pm = new PlaylistManager([]);
    assert.equal(pm.getCurrentTrack(), null);
    assert.equal(pm.next(), null);
    assert.equal(pm.previous(), null);

    pm.addTracks([
      makeTrack('1', 'A', 'First', 10),
      makeTrack('2', 'B', 'Second', 20),
      makeTrack('3', 'C', 'Third', 30),
    ]);
    assert.equal(pm.getCurrentIndex(), 0);

    pm.selectById('2');
    assert.equal(pm.getCurrentIndex(), 1);

    // Reordering moves track '2' to index 2 and keeps it selected
    pm.reorder(1, 2);
    assert.equal(pm.getCurrentTrack()?.id, '2');
    assert.equal(pm.getCurrentIndex(), 2);

    // Removing an earlier track shifts currentIndex left
    const removed = pm.removeTrack(0);
    assert.equal(removed?.id, '1');
    assert.equal(pm.getCurrentTrack()?.id, '2');
    assert.equal(pm.getCurrentIndex(), 1);

    // Updating duration mutates snapshot cleanly
    pm.updateTrackDuration('2', 123);
    assert.equal(pm.getCurrentTrack()?.durationSec, 123);
    assert.equal(pm.getSnapshot().tracks.length, 2);

    // Clearing empties state
    pm.clear();
    assert.equal(pm.getTracks().length, 0);
    assert.equal(pm.getCurrentIndex(), -1);
  });
});
