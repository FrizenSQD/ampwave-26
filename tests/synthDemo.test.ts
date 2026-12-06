import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  DEMO_TRACK_DEFINITIONS,
  computeTrackDurationSec,
  getDemoPlaylistTracks,
  getDemoTrackDefinition,
  getScheduledEventsForStep,
  getTotalSteps,
  midiToFrequency,
  noteNameToMidi,
  stepDurationSec,
} from '../src/core/synthDemo.ts';

describe('Procedural Synth Pitch & Timing Math', () => {
  it('converts MIDI note numbers to standard A4=440 Hz equal-temperament frequencies', () => {
    assert.equal(midiToFrequency(69), 440);
    assert.ok(Math.abs(midiToFrequency(57) - 220) < 1e-9);
    assert.ok(Math.abs(midiToFrequency(81) - 880) < 1e-9);
    assert.ok(Math.abs(midiToFrequency(60) - 261.6255653) < 1e-4);
    assert.equal(midiToFrequency(Number.NaN), 440);
  });

  it('parses scientific pitch notation including sharps, flats, and negative octaves', () => {
    assert.equal(noteNameToMidi('A4'), 69);
    assert.equal(noteNameToMidi('C4'), 60);
    assert.equal(noteNameToMidi('C#3'), 49);
    assert.equal(noteNameToMidi('Db3'), 49);
    assert.equal(noteNameToMidi('Bb2'), 46);
    assert.equal(noteNameToMidi('c-1'), 0);

    assert.throws(() => noteNameToMidi('H4'), /Invalid note name/);
    assert.throws(() => noteNameToMidi(''), /Invalid note name/);
  });

  it('computes 16th-note step duration and clamps extreme BPM values safely', () => {
    // 120 BPM, 4 steps/beat => 0.5s per beat / 4 = 0.125s per step
    assert.equal(stepDurationSec(120, 4), 0.125);
    assert.equal(stepDurationSec(60, 4), 0.25);

    // Clamping: BPM < 30 clamps to 30, BPM > 300 clamps to 300, NaN defaults to 120
    assert.equal(stepDurationSec(5, 4), stepDurationSec(30, 4));
    assert.equal(stepDurationSec(999, 4), stepDurationSec(300, 4));
    assert.equal(stepDurationSec(Number.NaN, 4), stepDurationSec(120, 4));
  });
});

describe('Built-In Demo Tracks & Step Sequencer', () => {
  it('defines 3 valid procedural tracks with 16-step bar arrays and in-range drum triggers', () => {
    assert.equal(DEMO_TRACK_DEFINITIONS.length, 3);
    assert.deepEqual(
      DEMO_TRACK_DEFINITIONS.map((t) => t.id),
      ['neon-midnight', 'llama-whip', 'deep-focus'],
    );

    for (const track of DEMO_TRACK_DEFINITIONS) {
      assert.ok(track.bars.length >= 4);
      assert.ok(track.repeats >= 1);
      assert.equal(getTotalSteps(track), track.bars.length * 16 * track.repeats);

      const dur = computeTrackDurationSec(track);
      const expectedDur = track.bars.length * 16 * track.repeats * (60 / (track.bpm * track.stepsPerBeat));
      assert.ok(Math.abs(dur - expectedDur) < 1e-9, `${track.id} duration must match BPM * steps formula`);
      assert.ok(dur >= 20 && dur <= 120, `${track.id} duration should be a musical 20-120s demo (${dur.toFixed(2)}s)`);

      for (const bar of track.bars) {
        assert.equal(bar.bass.length, 16);
        assert.equal(bar.lead.length, 16);
        assert.ok(bar.chord.length >= 3);
        for (const stepIdx of [...bar.kick, ...bar.snare, ...bar.hat]) {
          assert.ok(Number.isInteger(stepIdx) && stepIdx >= 0 && stepIdx < 16);
        }
      }
    }
  });

  it('schedules pad chords on bar downbeats plus bass, lead, and drums on matching steps', () => {
    const neon = getDemoTrackDefinition('neon-midnight');
    assert.ok(neon);

    // Step 0 triggers pad chord, bass, lead, and kick
    const step0 = getScheduledEventsForStep(neon, 0);
    const voices0 = step0.map((e) => e.voice);
    assert.ok(voices0.includes('pad'));
    assert.ok(voices0.includes('bass'));
    assert.ok(voices0.includes('lead'));
    assert.ok(voices0.includes('kick'));

    // Step 4 has snare and kick, but NO pad (pads only trigger on stepInBar === 0)
    const step4 = getScheduledEventsForStep(neon, 4);
    const voices4 = step4.map((e) => e.voice);
    assert.ok(!voices4.includes('pad'));
    assert.ok(voices4.includes('snare'));
    assert.ok(voices4.includes('kick'));

    // Step 64 wraps back to bar 0 (second repeat) and matches step 0 events identically
    const step64 = getScheduledEventsForStep(neon, 64);
    assert.deepEqual(step64, step0);

    // Out-of-bounds steps produce empty event lists
    assert.deepEqual(getScheduledEventsForStep(neon, -1), []);
    assert.deepEqual(getScheduledEventsForStep(neon, getTotalSteps(neon)), []);
  });

  it('builds playable synth:// TrackItems for initial playlist hydration', () => {
    const playlistTracks = getDemoPlaylistTracks();
    assert.equal(playlistTracks.length, 3);

    for (const item of playlistTracks) {
      assert.equal(item.source, 'synth');
      assert.ok(item.uri.startsWith('synth://'));
      assert.ok(item.synthId && getDemoTrackDefinition(item.synthId));
      assert.ok(item.durationSec > 0);
      assert.equal(item.bitrateKbps, 320);
      assert.equal(item.sampleRateHz, 48000);
    }
  });
});
