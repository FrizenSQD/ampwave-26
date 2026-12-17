/**
 * Unified Web Audio API audio engine driving both local/URL media playback
 * and the built-in procedural synth demos through the EXACT same DSP graph:
 *
 *   [MediaElementSource | ProceduralSynthPlayer]
 *     -> preampGain (GainNode)
 *     -> 10x BiquadFilterNode (60 Hz .. 16 kHz ISO bands)
 *     -> masterGain (volume & mute)
 *     -> stereoPanner (-1 L .. +1 R balance)
 *     -> analyser (AnalyserNode, fftSize=2048)
 *     -> audioContext.destination
 */

import {
  EQ_BAND_FREQUENCIES,
  EQ_DEFAULT_Q,
  clampDb,
  createDefaultEqState,
  dbToLinearGain,
  getFilterTypeForBand,
} from './equalizer.js';
                                              
                                               
import { ProceduralSynthPlayer } from './synthDemo.js';

                                                              

                                       
                                
                                                                            
                                               
 

export class AudioEngine {
          context                     ;
          preampNode                 ;
          eqFilters                    ;
          masterGain                 ;
          stereoPanner                         ;
          analyser                     ;
          mediaElement                         ;
          mediaSourceNode                                    ;
          synthPlayer                              ;
          activeObjectUrl               ;

          activeTrack                  ;
          status                ;
          eqState         ;
          volume        ;
          muted         ;
          balance        ;
                   callbacks                      ;

          frequencyBuffer                         ;
          timeDomainBuffer                         ;

  constructor(callbacks                       = {}) {
    this.context = null;
    this.preampNode = null;
    this.eqFilters = [];
    this.masterGain = null;
    this.stereoPanner = null;
    this.analyser = null;
    this.mediaElement = null;
    this.mediaSourceNode = null;
    this.synthPlayer = null;
    this.activeObjectUrl = null;

    this.activeTrack = null;
    this.status = 'stopped';
    this.eqState = createDefaultEqState();
    this.volume = 0.82;
    this.muted = false;
    this.balance = 0;
    this.callbacks = callbacks;

    this.frequencyBuffer = new Uint8Array(new ArrayBuffer(1024));
    this.timeDomainBuffer = new Uint8Array(new ArrayBuffer(2048));
  }

         getStatus()                 {
    return this.status;
  }

         getActiveTrack()                   {
    return this.activeTrack;
  }

         getVolume()         {
    return this.volume;
  }

         isMuted()          {
    return this.muted;
  }

         getBalance()         {
    return this.balance;
  }

         getSampleRateHz()         {
    return this.context?.sampleRate ?? this.activeTrack?.sampleRateHz ?? 48000;
  }

  /**
   * Lazily create the Web Audio API graph on first playback or user interaction.
   */
         ensureGraph()       {
    if (this.context) {
      return;
    }
    const AudioCtxCtor =
      window.AudioContext ||
      (window                                                           ).webkitAudioContext;
    if (!AudioCtxCtor) {
      throw new Error('Web Audio API is not supported in this browser.');
    }

    const ctx = new AudioCtxCtor();
    const preamp = ctx.createGain();
    const filters                     = EQ_BAND_FREQUENCIES.map((freq, idx) => {
      const filter = ctx.createBiquadFilter();
      filter.type = getFilterTypeForBand(idx);
      filter.frequency.value = freq;
      filter.Q.value = EQ_DEFAULT_Q;
      filter.gain.value = 0;
      return filter;
    });

    const master = ctx.createGain();
    const panner = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.78;
    analyser.minDecibels = -90;
    analyser.maxDecibels = -10;

    // Chain: preamp -> filter[0] -> ... -> filter[9] -> master -> (panner) -> analyser -> destination
    let head            = preamp;
    for (const filter of filters) {
      head.connect(filter);
      head = filter;
    }
    head.connect(master);
    if (panner) {
      master.connect(panner);
      panner.connect(analyser);
    } else {
      master.connect(analyser);
    }
    analyser.connect(ctx.destination);

    const audioEl = new Audio();
    audioEl.crossOrigin = 'anonymous';
    audioEl.preload = 'metadata';
    audioEl.addEventListener('ended', () => {
      this.status = 'stopped';
      this.callbacks.onEnded?.();
    });
    audioEl.addEventListener('loadedmetadata', () => {
      if (this.activeTrack && Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
        this.callbacks.onDurationKnown?.(this.activeTrack.id, audioEl.duration);
      }
    });
    audioEl.addEventListener('error', () => {
      if (this.activeTrack?.source !== 'synth') {
        this.status = 'stopped';
        this.callbacks.onError?.(
          `Could not decode audio source: ${this.activeTrack?.title ?? 'unknown track'}`,
        );
      }
    });

    const mediaSource = ctx.createMediaElementSource(audioEl);
    mediaSource.connect(preamp);

    const synth = new ProceduralSynthPlayer(ctx, preamp);
    synth.setOnEnded(() => {
      this.status = 'stopped';
      this.callbacks.onEnded?.();
    });

    this.context = ctx;
    this.preampNode = preamp;
    this.eqFilters = filters;
    this.masterGain = master;
    this.stereoPanner = panner;
    this.analyser = analyser;
    this.mediaElement = audioEl;
    this.mediaSourceNode = mediaSource;
    this.synthPlayer = synth;

    this.frequencyBuffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    this.timeDomainBuffer = new Uint8Array(new ArrayBuffer(analyser.fftSize));

    this.applyEqState(this.eqState);
    this.applyMasterGain();
    this.applyBalance();
  }

         async loadTrack(track           , autoPlay = false)                {
    this.ensureGraph();
    this.stopInternal(false);
    this.activeTrack = track;

    if (track.source === 'synth') {
      const synthId = track.synthId || track.uri.replace(/^synth:\/\//, '');
      const ok = this.synthPlayer?.load(synthId) ?? false;
      if (!ok) {
        this.callbacks.onError?.(`Unknown built-in demo track: ${synthId}`);
        return;
      }
    } else if (this.mediaElement) {
      this.revokeObjectUrl();
      if (track.source === 'local-file' && !track.file) {
        this.status = 'stopped';
        this.callbacks.onError?.(
          `Local file "${track.uri}" requires re-selecting from disk (imported from playlist).`,
        );
        return;
      }
      if (track.file) {
        this.activeObjectUrl = URL.createObjectURL(track.file);
        this.mediaElement.src = this.activeObjectUrl;
      } else {
        this.mediaElement.src = track.uri;
      }
      this.mediaElement.load();
    }

    if (autoPlay) {
      await this.play();
    }
  }

         async play()                {
    if (!this.activeTrack) {
      return;
    }
    this.ensureGraph();
    if (this.context && this.context.state === 'suspended') {
      await this.context.resume();
    }

    if (this.activeTrack.source === 'synth') {
      this.synthPlayer?.play();
      this.status = 'playing';
      return;
    }

    if (this.mediaElement) {
      try {
        await this.mediaElement.play();
        this.status = 'playing';
      } catch (err) {
        this.status = 'paused';
        const reason = err instanceof Error ? err.message : String(err);
        this.callbacks.onError?.(`Playback blocked or failed: ${reason}`);
      }
    }
  }

         pause()       {
    if (!this.activeTrack || this.status !== 'playing') {
      return;
    }
    if (this.activeTrack.source === 'synth') {
      this.synthPlayer?.pause();
    } else {
      this.mediaElement?.pause();
    }
    this.status = 'paused';
  }

         stop()       {
    this.stopInternal(true);
  }

         seek(seconds        )       {
    if (!this.activeTrack) {
      return;
    }
    const duration = this.getDuration();
    const clamped = Math.max(0, duration > 0 ? Math.min(duration, seconds) : seconds);

    if (this.activeTrack.source === 'synth') {
      this.synthPlayer?.seek(clamped);
    } else if (this.mediaElement && Number.isFinite(clamped)) {
      this.mediaElement.currentTime = clamped;
    }
  }

         getCurrentTime()         {
    if (!this.activeTrack) {
      return 0;
    }
    if (this.activeTrack.source === 'synth') {
      return this.synthPlayer?.getCurrentTime() ?? 0;
    }
    return this.mediaElement?.currentTime ?? 0;
  }

         getDuration()         {
    if (!this.activeTrack) {
      return 0;
    }
    if (this.activeTrack.source === 'synth') {
      return this.synthPlayer?.getDuration() ?? this.activeTrack.durationSec;
    }
    const mediaDur = this.mediaElement?.duration;
    if (typeof mediaDur === 'number' && Number.isFinite(mediaDur) && mediaDur > 0) {
      return mediaDur;
    }
    return this.activeTrack.durationSec;
  }

         setVolume(value        )       {
    this.volume = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0.8));
    if (this.volume > 0 && this.muted) {
      this.muted = false;
    }
    this.applyMasterGain();
  }

         setMuted(muted         )       {
    this.muted = muted;
    this.applyMasterGain();
  }

         toggleMute()          {
    this.muted = !this.muted;
    this.applyMasterGain();
    return this.muted;
  }

         setBalance(pan        )       {
    this.balance = Math.min(1, Math.max(-1, Number.isFinite(pan) ? pan : 0));
    this.applyBalance();
  }

         applyEqState(state         )       {
    this.eqState = state;
    if (!this.context || !this.preampNode) {
      return;
    }
    const now = this.context.currentTime;
    const preampLinear = state.enabled ? dbToLinearGain(state.preampDb) : 1;
    this.preampNode.gain.setTargetAtTime(preampLinear, now, 0.015);

    for (let i = 0; i < this.eqFilters.length; i++) {
      const filter = this.eqFilters[i] ;
      const targetDb = state.enabled ? clampDb(state.bands[i] ?? 0) : 0;
      filter.gain.setTargetAtTime(targetDb, now, 0.015);
    }
  }

         readFrequencyData()             {
    if (this.analyser && this.status === 'playing') {
      this.analyser.getByteFrequencyData(this.frequencyBuffer);
    } else {
      this.frequencyBuffer.fill(0);
    }
    return this.frequencyBuffer;
  }

         readTimeDomainData()             {
    if (this.analyser && this.status === 'playing') {
      this.analyser.getByteTimeDomainData(this.timeDomainBuffer);
    } else {
      this.timeDomainBuffer.fill(128);
    }
    return this.timeDomainBuffer;
  }

  /**
   * Compute live RMS VU level (0..1) from current time-domain samples.
   */
         computeVuLevel()         {
    if (this.status !== 'playing' || !this.analyser) {
      return 0;
    }
    this.analyser.getByteTimeDomainData(this.timeDomainBuffer);
    let sumSq = 0;
    for (let i = 0; i < this.timeDomainBuffer.length; i++) {
      const normalized = ((this.timeDomainBuffer[i] ?? 128) - 128) / 128;
      sumSq += normalized * normalized;
    }
    const rms = Math.sqrt(sumSq / this.timeDomainBuffer.length);
    return Math.min(1, rms * 2.4);
  }

         dispose()       {
    this.stopInternal(true);
    this.revokeObjectUrl();
    this.mediaSourceNode?.disconnect();
    this.context?.close().catch(() => {
      // Ignore close errors.
    });
  }

          stopInternal(resetMedia         )       {
    this.synthPlayer?.stop();
    if (this.mediaElement) {
      this.mediaElement.pause();
      if (resetMedia) {
        try {
          this.mediaElement.currentTime = 0;
        } catch {
          // Ignore seek before metadata loaded.
        }
      }
    }
    this.status = 'stopped';
  }

          applyMasterGain()       {
    if (!this.masterGain || !this.context) {
      return;
    }
    const target = this.muted ? 0 : this.volume * this.volume; // perceptual volume taper
    this.masterGain.gain.setTargetAtTime(target, this.context.currentTime, 0.015);
  }

          applyBalance()       {
    if (!this.stereoPanner || !this.context) {
      return;
    }
    this.stereoPanner.pan.setTargetAtTime(this.balance, this.context.currentTime, 0.015);
  }

          revokeObjectUrl()       {
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
  }
}
