/**
 * Built-in Web Audio API procedural demo track synthesizer & step sequencer.
 *
 * Generates 3 full, genuinely musical tracks routed directly into AmpWave's
 * 10-band EQ + AnalyserNode chain so visitors can press Play immediately with
 * zero external MP3 downloads:
 *   1. "Neon Midnight — Synthwave 118 BPM"
 *   2. "Llama Whip — 1999 Chiptune Tribute"
 *   3. "Deep Focus — Ambient Lo-Fi"
 */

import type { TrackItem } from './playlist.ts';

export type SynthVoiceKind = 'lead' | 'bass' | 'pad' | 'kick' | 'snare' | 'hat';
export type SynthWaveform = 'sine' | 'triangle' | 'sawtooth' | 'square';

export interface ScheduledSynthEvent {
  readonly voice: SynthVoiceKind;
  readonly midiNotes: readonly number[];
  readonly durationSteps: number;
  readonly velocity: number;
}

export interface SynthPatternBar {
  readonly bass: readonly (number | null)[]; // 16 steps
  readonly lead: readonly (number | null)[]; // 16 steps
  readonly chord: readonly number[]; // sustained pad/keys chord
  readonly kick: readonly number[]; // step indices 0..15
  readonly snare: readonly number[]; // step indices 0..15
  readonly hat: readonly number[]; // step indices 0..15
}

export interface SynthTrackDefinition {
  readonly id: string;
  readonly title: string;
  readonly artist: string;
  readonly bpm: number;
  readonly stepsPerBeat: number;
  readonly bars: readonly SynthPatternBar[];
  readonly repeats: number;
  readonly leadWave: SynthWaveform;
  readonly bassWave: SynthWaveform;
  readonly padWave: SynthWaveform;
  readonly filterCutoffHz: number;
  readonly padGain: number;
  readonly leadGain: number;
  readonly bassGain: number;
  readonly drumGain: number;
}

const NOTE_OFFSETS: Readonly<Record<string, number>> = {
  C: 0,
  'C#': 1,
  DB: 1,
  D: 2,
  'D#': 3,
  EB: 3,
  E: 4,
  F: 5,
  'F#': 6,
  GB: 6,
  G: 7,
  'G#': 8,
  AB: 8,
  A: 9,
  'A#': 10,
  BB: 10,
  B: 11,
};

/**
 * Convert MIDI note number (0..127, A4 = 69) to frequency in Hz.
 */
export function midiToFrequency(midiNote: number): number {
  if (!Number.isFinite(midiNote)) {
    return 440;
  }
  return 440 * Math.pow(2, (midiNote - 69) / 12);
}

/**
 * Parse scientific pitch notation (e.g. "A4" -> 69, "C#3" -> 49, "Bb2" -> 46).
 */
export function noteNameToMidi(noteName: string): number {
  const match = /^([A-Ga-g])([#bB]?)(-?\d)$/.exec(noteName.trim());
  if (!match) {
    throw new Error(`Invalid note name: "${noteName}"`);
  }
  const key = `${match[1]!.toUpperCase()}${match[2]!.toUpperCase()}`;
  const semitone = NOTE_OFFSETS[key];
  const octave = Number.parseInt(match[3]!, 10);
  if (semitone === undefined || !Number.isFinite(octave)) {
    throw new Error(`Unsupported note name: "${noteName}"`);
  }
  return (octave + 1) * 12 + semitone;
}

/**
 * Duration in seconds of a single sequencer step (default 1/16th note = 4 steps per beat).
 */
export function stepDurationSec(bpm: number, stepsPerBeat = 4): number {
  const safeBpm = Math.max(30, Math.min(300, Number.isFinite(bpm) ? bpm : 120));
  const safeSubdiv = Math.max(1, Math.floor(stepsPerBeat));
  return 60 / (safeBpm * safeSubdiv);
}

export function getTotalSteps(track: SynthTrackDefinition): number {
  return track.bars.length * 16 * Math.max(1, track.repeats);
}

export function computeTrackDurationSec(track: SynthTrackDefinition): number {
  return getTotalSteps(track) * stepDurationSec(track.bpm, track.stepsPerBeat);
}

/**
 * Resolve all melodic, harmonic, and percussion events scheduled on an absolute step index.
 */
export function getScheduledEventsForStep(
  track: SynthTrackDefinition,
  absoluteStep: number,
): ScheduledSynthEvent[] {
  const totalSteps = getTotalSteps(track);
  if (absoluteStep < 0 || absoluteStep >= totalSteps || track.bars.length === 0) {
    return [];
  }

  const barIndex = Math.floor(absoluteStep / 16) % track.bars.length;
  const stepInBar = absoluteStep % 16;
  const bar = track.bars[barIndex]!;
  const events: ScheduledSynthEvent[] = [];

  if (stepInBar === 0 && bar.chord.length > 0) {
    events.push({
      voice: 'pad',
      midiNotes: bar.chord,
      durationSteps: 15.2,
      velocity: track.padGain,
    });
  }

  const bassNote = bar.bass[stepInBar];
  if (typeof bassNote === 'number') {
    events.push({
      voice: 'bass',
      midiNotes: [bassNote],
      durationSteps: 1.4,
      velocity: track.bassGain,
    });
  }

  const leadNote = bar.lead[stepInBar];
  if (typeof leadNote === 'number') {
    events.push({
      voice: 'lead',
      midiNotes: [leadNote],
      durationSteps: 1.8,
      velocity: track.leadGain,
    });
  }

  if (bar.kick.includes(stepInBar)) {
    events.push({
      voice: 'kick',
      midiNotes: [36],
      durationSteps: 1,
      velocity: track.drumGain,
    });
  }

  if (bar.snare.includes(stepInBar)) {
    events.push({
      voice: 'snare',
      midiNotes: [38],
      durationSteps: 1,
      velocity: track.drumGain * 0.85,
    });
  }

  if (bar.hat.includes(stepInBar)) {
    events.push({
      voice: 'hat',
      midiNotes: [42],
      durationSteps: 0.5,
      velocity: track.drumGain * 0.48,
    });
  }

  return events;
}

const n = noteNameToMidi;

/**
 * 3 curated procedural songs with distinct genres, tempos, chords, and timbres.
 */
export const DEMO_TRACK_DEFINITIONS: readonly SynthTrackDefinition[] = [
  // Track 1: Neon Midnight — Synthwave 118 BPM (Dm - Bb - F - C driving retro progression)
  {
    id: 'neon-midnight',
    title: 'Neon Midnight — Synthwave 118 BPM',
    artist: 'AmpWave Synth',
    bpm: 118,
    stepsPerBeat: 4,
    repeats: 4,
    leadWave: 'sawtooth',
    bassWave: 'sawtooth',
    padWave: 'triangle',
    filterCutoffHz: 2400,
    padGain: 0.17,
    leadGain: 0.22,
    bassGain: 0.30,
    drumGain: 0.42,
    bars: [
      {
        chord: [n('D4'), n('F4'), n('A4')],
        bass: [
          n('D2'), null, n('D2'), n('D3'),
          n('D2'), null, n('D2'), n('D3'),
          n('D2'), null, n('D2'), n('D3'),
          n('D2'), null, n('C2'), n('D2'),
        ],
        lead: [
          n('A4'), null, n('D5'), null,
          n('F5'), null, n('E5'), n('D5'),
          n('A4'), null, null, n('F4'),
          n('A4'), null, n('C5'), null,
        ],
        kick: [0, 4, 8, 12],
        snare: [4, 12],
        hat: [2, 6, 10, 14, 15],
      },
      {
        chord: [n('Bb3'), n('D4'), n('F4')],
        bass: [
          n('Bb1'), null, n('Bb1'), n('Bb2'),
          n('Bb1'), null, n('Bb1'), n('Bb2'),
          n('Bb1'), null, n('Bb1'), n('Bb2'),
          n('Bb1'), null, n('A1'), n('Bb1'),
        ],
        lead: [
          n('D5'), null, n('F5'), null,
          n('Bb5'), null, n('A5'), n('F5'),
          n('D5'), null, n('C5'), null,
          n('D5'), null, null, null,
        ],
        kick: [0, 4, 8, 12],
        snare: [4, 12],
        hat: [2, 6, 10, 14],
      },
      {
        chord: [n('F3'), n('A3'), n('C4'), n('F4')],
        bass: [
          n('F2'), null, n('F2'), n('F3'),
          n('F2'), null, n('F2'), n('F3'),
          n('F2'), null, n('F2'), n('F3'),
          n('F2'), null, n('E2'), n('F2'),
        ],
        lead: [
          n('C5'), null, n('F5'), null,
          n('A5'), null, n('G5'), n('F5'),
          n('C5'), null, n('D5'), null,
          n('F5'), null, n('E5'), null,
        ],
        kick: [0, 4, 8, 10, 12],
        snare: [4, 12],
        hat: [2, 6, 10, 14, 15],
      },
      {
        chord: [n('C4'), n('E4'), n('G4')],
        bass: [
          n('C2'), null, n('C2'), n('C3'),
          n('C2'), null, n('C2'), n('C3'),
          n('C2'), null, n('G2'), null,
          n('A2'), null, n('C3'), null,
        ],
        lead: [
          n('G5'), null, n('E5'), null,
          n('C5'), null, n('D5'), n('E5'),
          n('G5'), null, n('A5'), null,
          n('G5'), null, n('E5'), null,
        ],
        kick: [0, 4, 8, 12, 14],
        snare: [4, 12, 15],
        hat: [2, 6, 10, 14],
      },
    ],
  },

  // Track 2: Llama Whip — 1999 Chiptune Tribute (138 BPM energetic square/triangle arcade jam)
  {
    id: 'llama-whip',
    title: 'Llama Whip — 1999 Chiptune Tribute',
    artist: 'Nullsoft Nostalgia',
    bpm: 138,
    stepsPerBeat: 4,
    repeats: 4,
    leadWave: 'square',
    bassWave: 'triangle',
    padWave: 'square',
    filterCutoffHz: 4600,
    padGain: 0.09,
    leadGain: 0.21,
    bassGain: 0.34,
    drumGain: 0.38,
    bars: [
      {
        chord: [n('C4'), n('E4'), n('G4')],
        bass: [
          n('C3'), null, n('G2'), null,
          n('C3'), null, n('G2'), n('B2'),
          n('C3'), null, n('G2'), null,
          n('C3'), n('D3'), n('E3'), null,
        ],
        lead: [
          n('E5'), n('G5'), n('C6'), null,
          n('B5'), n('G5'), n('E5'), null,
          n('D5'), n('E5'), n('G5'), n('C6'),
          n('D6'), null, n('C6'), null,
        ],
        kick: [0, 6, 8, 14],
        snare: [4, 12],
        hat: [0, 2, 4, 6, 8, 10, 12, 14],
      },
      {
        chord: [n('A3'), n('C4'), n('E4')],
        bass: [
          n('A2'), null, n('E2'), null,
          n('A2'), null, n('E2'), n('G2'),
          n('A2'), null, n('E2'), null,
          n('A2'), n('B2'), n('C3'), null,
        ],
        lead: [
          n('A5'), n('E5'), n('C5'), n('E5'),
          n('A5'), n('B5'), n('C6'), null,
          n('B5'), n('A5'), n('G5'), n('E5'),
          n('A5'), null, null, null,
        ],
        kick: [0, 6, 8, 14],
        snare: [4, 12],
        hat: [0, 2, 4, 6, 8, 10, 12, 14],
      },
      {
        chord: [n('F3'), n('A3'), n('C4')],
        bass: [
          n('F2'), null, n('C3'), null,
          n('F2'), null, n('C3'), null,
          n('F2'), null, n('C3'), n('D3'),
          n('F2'), n('G2'), n('A2'), null,
        ],
        lead: [
          n('F5'), n('A5'), n('C6'), null,
          n('A5'), n('F5'), n('C5'), null,
          n('F5'), n('G5'), n('A5'), n('C6'),
          n('D6'), n('C6'), n('A5'), null,
        ],
        kick: [0, 4, 8, 10, 12],
        snare: [4, 12],
        hat: [2, 6, 10, 14, 15],
      },
      {
        chord: [n('G3'), n('B3'), n('D4')],
        bass: [
          n('G2'), null, n('D3'), null,
          n('G2'), null, n('D3'), null,
          n('G2'), n('A2'), n('B2'), n('D3'),
          n('G3'), null, n('G2'), null,
        ],
        lead: [
          n('G5'), n('B5'), n('D6'), null,
          n('B5'), n('G5'), n('D5'), n('G5'),
          n('B5'), n('D6'), n('G6'), null,
          n('F6'), n('E6'), n('D6'), null,
        ],
        kick: [0, 4, 8, 12],
        snare: [4, 12, 14, 15],
        hat: [0, 2, 4, 6, 8, 10, 12, 14],
      },
    ],
  },

  // Track 3: Deep Focus — Ambient Lo-Fi (84 BPM warm jazzy 7th chords + mellow sub)
  {
    id: 'deep-focus',
    title: 'Deep Focus — Ambient Lo-Fi',
    artist: 'AmpWave Studio',
    bpm: 84,
    stepsPerBeat: 4,
    repeats: 3,
    leadWave: 'sine',
    bassWave: 'sine',
    padWave: 'triangle',
    filterCutoffHz: 1500,
    padGain: 0.22,
    leadGain: 0.20,
    bassGain: 0.34,
    drumGain: 0.28,
    bars: [
      {
        chord: [n('F3'), n('A3'), n('C4'), n('E4')],
        bass: [
          n('F2'), null, null, null,
          null, null, n('F2'), null,
          n('C2'), null, null, null,
          null, null, n('E2'), null,
        ],
        lead: [
          null, null, n('A4'), null,
          n('C5'), null, null, n('E5'),
          null, null, n('D5'), null,
          n('C5'), null, null, null,
        ],
        kick: [0, 7, 10],
        snare: [4, 12],
        hat: [0, 2, 4, 6, 8, 10, 12, 14],
      },
      {
        chord: [n('E3'), n('G3'), n('B3'), n('D4')],
        bass: [
          n('E2'), null, null, null,
          null, null, n('B1'), null,
          n('E2'), null, null, null,
          null, null, n('D2'), null,
        ],
        lead: [
          null, null, n('G4'), null,
          n('B4'), null, n('D5'), null,
          null, null, n('B4'), null,
          n('A4'), null, null, null,
        ],
        kick: [0, 10],
        snare: [4, 12],
        hat: [0, 2, 4, 6, 8, 10, 12, 14],
      },
      {
        chord: [n('D3'), n('F3'), n('A3'), n('C4')],
        bass: [
          n('D2'), null, null, null,
          null, null, n('A1'), null,
          n('D2'), null, null, null,
          null, null, n('F2'), null,
        ],
        lead: [
          n('A4'), null, null, n('C5'),
          null, null, n('F5'), null,
          n('E5'), null, n('D5'), null,
          n('C5'), null, n('A4'), null,
        ],
        kick: [0, 7, 10],
        snare: [4, 12],
        hat: [0, 2, 4, 6, 8, 10, 12, 14],
      },
      {
        chord: [n('C3'), n('E3'), n('G3'), n('B3')],
        bass: [
          n('C2'), null, null, null,
          null, null, n('G2'), null,
          n('C2'), null, null, null,
          null, null, n('G1'), null,
        ],
        lead: [
          n('G4'), null, null, n('B4'),
          n('D5'), null, null, n('C5'),
          null, null, n('B4'), null,
          n('G4'), null, null, null,
        ],
        kick: [0, 10, 15],
        snare: [4, 12],
        hat: [0, 2, 4, 6, 8, 10, 12, 14],
      },
    ],
  },
];

export function getDemoTrackDefinition(synthId: string): SynthTrackDefinition | undefined {
  return DEMO_TRACK_DEFINITIONS.find((def) => def.id === synthId);
}

/**
 * Build initial built-in TrackItems so AmpWave 26 plays out of the box.
 */
export function getDemoPlaylistTracks(): TrackItem[] {
  return DEMO_TRACK_DEFINITIONS.map((def) => ({
    id: `demo-${def.id}`,
    title: def.title,
    artist: def.artist,
    durationSec: Math.round(computeTrackDurationSec(def)),
    source: 'synth',
    uri: `synth://${def.id}`,
    synthId: def.id,
    bitrateKbps: 320,
    sampleRateHz: 48000,
  }));
}

/**
 * Browser Web Audio lookahead sequencer & synthesizer player.
 * Routes audio into any target AudioNode (AmpWave's EQ + AnalyserNode chain).
 */
export class ProceduralSynthPlayer {
  private readonly context: AudioContext;
  private readonly outputNode: AudioNode;
  private readonly noiseBuffer: AudioBuffer;
  private track: SynthTrackDefinition | null;
  private playing: boolean;
  private currentStep: number;
  private nextNoteTime: number;
  private pausedOffsetSec: number;
  private playStartContextTime: number;
  private schedulerId: ReturnType<typeof setInterval> | null;
  private onEndedCallback: (() => void) | null;

  constructor(context: AudioContext, outputNode: AudioNode) {
    this.context = context;
    this.outputNode = outputNode;
    this.noiseBuffer = this.createNoiseBuffer(context);
    this.track = null;
    this.playing = false;
    this.currentStep = 0;
    this.nextNoteTime = 0;
    this.pausedOffsetSec = 0;
    this.playStartContextTime = 0;
    this.schedulerId = null;
    this.onEndedCallback = null;
  }

  public setOnEnded(cb: (() => void) | null): void {
    this.onEndedCallback = cb;
  }

  public load(synthId: string): boolean {
    this.stop();
    const def = getDemoTrackDefinition(synthId);
    if (!def) {
      this.track = null;
      return false;
    }
    this.track = def;
    this.pausedOffsetSec = 0;
    this.currentStep = 0;
    return true;
  }

  public isPlaying(): boolean {
    return this.playing;
  }

  public getDuration(): number {
    return this.track ? computeTrackDurationSec(this.track) : 0;
  }

  public getCurrentTime(): number {
    if (!this.track) {
      return 0;
    }
    const duration = this.getDuration();
    if (!this.playing) {
      return Math.min(duration, Math.max(0, this.pausedOffsetSec));
    }
    const elapsed = this.context.currentTime - this.playStartContextTime;
    return Math.min(duration, Math.max(0, elapsed));
  }

  public play(): void {
    if (!this.track || this.playing) {
      return;
    }
    const stepSec = stepDurationSec(this.track.bpm, this.track.stepsPerBeat);
    const totalSteps = getTotalSteps(this.track);
    if (this.pausedOffsetSec >= this.getDuration() - 0.05) {
      this.pausedOffsetSec = 0;
    }

    this.currentStep = Math.min(totalSteps - 1, Math.max(0, Math.floor(this.pausedOffsetSec / stepSec)));
    this.playStartContextTime = this.context.currentTime - this.pausedOffsetSec;
    this.nextNoteTime = this.context.currentTime + 0.03;
    this.playing = true;

    this.scheduleAhead();
    this.schedulerId = setInterval(() => this.scheduleAhead(), 25);
  }

  public pause(): void {
    if (!this.playing) {
      return;
    }
    this.pausedOffsetSec = this.getCurrentTime();
    this.playing = false;
    this.clearScheduler();
  }

  public stop(): void {
    this.playing = false;
    this.pausedOffsetSec = 0;
    this.currentStep = 0;
    this.clearScheduler();
  }

  public seek(seconds: number): void {
    if (!this.track) {
      return;
    }
    const duration = this.getDuration();
    const clamped = Math.min(duration, Math.max(0, seconds));
    const wasPlaying = this.playing;
    if (wasPlaying) {
      this.pause();
    }
    this.pausedOffsetSec = clamped;
    const stepSec = stepDurationSec(this.track.bpm, this.track.stepsPerBeat);
    this.currentStep = Math.floor(clamped / stepSec);
    if (wasPlaying) {
      this.play();
    }
  }

  private clearScheduler(): void {
    if (this.schedulerId !== null) {
      clearInterval(this.schedulerId);
      this.schedulerId = null;
    }
  }

  private scheduleAhead(): void {
    if (!this.playing || !this.track) {
      return;
    }
    const lookaheadSec = 0.14;
    const stepSec = stepDurationSec(this.track.bpm, this.track.stepsPerBeat);
    const totalSteps = getTotalSteps(this.track);

    while (this.currentStep < totalSteps && this.nextNoteTime < this.context.currentTime + lookaheadSec) {
      const events = getScheduledEventsForStep(this.track, this.currentStep);
      for (const evt of events) {
        this.triggerEvent(this.track, evt, this.nextNoteTime, stepSec);
      }
      this.nextNoteTime += stepSec;
      this.currentStep += 1;
    }

    if (this.currentStep >= totalSteps && this.context.currentTime >= this.nextNoteTime + 0.05) {
      this.stop();
      if (this.onEndedCallback) {
        this.onEndedCallback();
      }
    }
  }

  private triggerEvent(
    track: SynthTrackDefinition,
    evt: ScheduledSynthEvent,
    startTime: number,
    stepSec: number,
  ): void {
    const duration = Math.max(0.04, evt.durationSteps * stepSec);

    if (evt.voice === 'kick') {
      this.triggerKick(startTime, evt.velocity);
      return;
    }
    if (evt.voice === 'snare') {
      this.triggerSnare(startTime, evt.velocity);
      return;
    }
    if (evt.voice === 'hat') {
      this.triggerHat(startTime, evt.velocity);
      return;
    }

    if (evt.voice === 'pad') {
      const perVoiceGain = evt.velocity / Math.max(1, evt.midiNotes.length);
      for (const midi of evt.midiNotes) {
        this.triggerMelodicVoice(
          midiToFrequency(midi),
          track.padWave,
          startTime,
          duration,
          perVoiceGain,
          track.filterCutoffHz * 0.72,
          0.08,
          0.25,
          true,
        );
      }
      return;
    }

    const midi = evt.midiNotes[0];
    if (midi === undefined) {
      return;
    }
    if (evt.voice === 'bass') {
      this.triggerMelodicVoice(
        midiToFrequency(midi),
        track.bassWave,
        startTime,
        duration,
        evt.velocity,
        Math.min(1100, track.filterCutoffHz * 0.55),
        0.008,
        0.09,
        false,
      );
      return;
    }

    // Lead voice
    this.triggerMelodicVoice(
      midiToFrequency(midi),
      track.leadWave,
      startTime,
      duration,
      evt.velocity,
      track.filterCutoffHz,
      0.012,
      0.12,
      false,
    );
  }

  private triggerMelodicVoice(
    freq: number,
    waveform: SynthWaveform,
    startTime: number,
    duration: number,
    peakGain: number,
    cutoffHz: number,
    attackSec: number,
    releaseSec: number,
    detuneChorus: boolean,
  ): void {
    const osc = this.context.createOscillator();
    osc.type = waveform;
    osc.frequency.setValueAtTime(freq, startTime);

    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, startTime);
    filter.Q.setValueAtTime(1.1, startTime);

    const amp = this.context.createGain();
    const safePeak = Math.max(0.001, peakGain);
    amp.gain.setValueAtTime(0.0001, startTime);
    amp.gain.linearRampToValueAtTime(safePeak, startTime + Math.min(attackSec, duration * 0.35));
    amp.gain.exponentialRampToValueAtTime(
      Math.max(0.0001, safePeak * 0.55),
      startTime + Math.max(attackSec + 0.01, duration * 0.7),
    );
    amp.gain.exponentialRampToValueAtTime(0.0001, startTime + duration + releaseSec);

    osc.connect(filter);

    let osc2: OscillatorNode | null = null;
    if (detuneChorus) {
      osc2 = this.context.createOscillator();
      osc2.type = waveform;
      osc2.frequency.setValueAtTime(freq, startTime);
      osc2.detune.setValueAtTime(7, startTime);
      osc2.connect(filter);
    }

    filter.connect(amp);
    amp.connect(this.outputNode);

    const stopTime = startTime + duration + releaseSec + 0.02;
    osc.start(startTime);
    osc.stop(stopTime);
    if (osc2) {
      osc2.start(startTime);
      osc2.stop(stopTime);
    }
  }

  private triggerKick(startTime: number, velocity: number): void {
    const osc = this.context.createOscillator();
    const gain = this.context.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, startTime);
    osc.frequency.exponentialRampToValueAtTime(42, startTime + 0.11);

    gain.gain.setValueAtTime(Math.max(0.001, velocity), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.24);

    osc.connect(gain);
    gain.connect(this.outputNode);
    osc.start(startTime);
    osc.stop(startTime + 0.26);
  }

  private triggerSnare(startTime: number, velocity: number): void {
    const noise = this.context.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1700, startTime);
    filter.Q.setValueAtTime(0.8, startTime);

    const noiseGain = this.context.createGain();
    noiseGain.gain.setValueAtTime(Math.max(0.001, velocity * 0.65), startTime);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.17);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(this.outputNode);

    // Subtle body tone
    const tone = this.context.createOscillator();
    tone.type = 'triangle';
    tone.frequency.setValueAtTime(195, startTime);
    tone.frequency.exponentialRampToValueAtTime(115, startTime + 0.08);

    const toneGain = this.context.createGain();
    toneGain.gain.setValueAtTime(Math.max(0.001, velocity * 0.35), startTime);
    toneGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.09);

    tone.connect(toneGain);
    toneGain.connect(this.outputNode);

    noise.start(startTime);
    noise.stop(startTime + 0.19);
    tone.start(startTime);
    tone.stop(startTime + 0.11);
  }

  private triggerHat(startTime: number, velocity: number): void {
    const noise = this.context.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const hp = this.context.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(7200, startTime);

    const gain = this.context.createGain();
    gain.gain.setValueAtTime(Math.max(0.001, velocity * 0.45), startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.045);

    noise.connect(hp);
    hp.connect(gain);
    gain.connect(this.outputNode);

    noise.start(startTime);
    noise.stop(startTime + 0.055);
  }

  private createNoiseBuffer(context: AudioContext): AudioBuffer {
    const sampleRate = context.sampleRate || 48000;
    const length = Math.floor(sampleRate * 0.35);
    const buffer = context.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }
}
