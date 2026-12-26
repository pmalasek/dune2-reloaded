import { SoundEvent } from '../engine/simulation';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private musicEnabled = false;
  private musicInterval: number | null = null;
  private lastPlayed: Record<string, number> = {};

  public isMuted(): boolean {
    return this.muted;
  }

  public isMusicEnabled(): boolean {
    return this.musicEnabled;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) this.stopMusic();
    return this.muted;
  }

  public toggleMusic(): boolean {
    this.musicEnabled = !this.musicEnabled;
    if (this.musicEnabled && !this.muted) {
      this.startMusic();
    } else {
      this.stopMusic();
    }
    return this.musicEnabled;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public play(event: SoundEvent): void {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const prev = this.lastPlayed[event] ?? 0;
    const minGap = event === 'rifle' || event === 'cannon' ? 0.07 : 0.05;
    if (now - prev < minGap) return;
    this.lastPlayed[event] = now;

    switch (event) {
      case 'rifle':
        this.noiseBurst(ctx, now, 0.05, 1800, 0.08);
        break;
      case 'cannon':
        this.tone(ctx, now, 160, 48, 0.16, 'triangle', 0.18);
        this.noiseBurst(ctx, now, 0.12, 700, 0.14);
        break;
      case 'heavy_cannon':
        this.tone(ctx, now, 125, 34, 0.24, 'sawtooth', 0.22);
        this.noiseBurst(ctx, now, 0.18, 520, 0.18);
        break;
      case 'missile':
        this.noiseBurst(ctx, now, 0.22, 2200, 0.09);
        this.tone(ctx, now, 420, 180, 0.2, 'sawtooth', 0.08);
        break;
      case 'sonic':
        this.tone(ctx, now, 720, 260, 0.35, 'sine', 0.18);
        this.tone(ctx, now, 1080, 390, 0.3, 'triangle', 0.12);
        break;
      case 'plasma':
        this.tone(ctx, now, 340, 80, 0.22, 'sawtooth', 0.2);
        this.tone(ctx, now, 680, 140, 0.18, 'square', 0.1);
        break;
      case 'explosion':
        this.noiseBurst(ctx, now, 0.28, 420, 0.22);
        this.tone(ctx, now, 110, 28, 0.28, 'sine', 0.2);
        break;
      case 'big_explosion':
        this.noiseBurst(ctx, now, 0.65, 300, 0.32);
        this.tone(ctx, now, 95, 22, 0.6, 'sawtooth', 0.24);
        break;
      case 'build':
        this.tone(ctx, now, 180, 120, 0.1, 'square', 0.12);
        this.tone(ctx, now + 0.09, 260, 240, 0.12, 'triangle', 0.12);
        break;
      case 'ready':
        this.tone(ctx, now, 440, 440, 0.08, 'triangle', 0.12);
        this.tone(ctx, now + 0.09, 587, 587, 0.12, 'triangle', 0.14);
        this.tone(ctx, now + 0.2, 880, 880, 0.16, 'triangle', 0.12);
        break;
      case 'alert':
        this.tone(ctx, now, 520, 380, 0.12, 'sawtooth', 0.14);
        this.tone(ctx, now + 0.14, 520, 380, 0.12, 'sawtooth', 0.14);
        break;
      case 'worm':
        this.noiseBurst(ctx, now, 0.9, 180, 0.28);
        this.tone(ctx, now, 72, 30, 0.9, 'sawtooth', 0.24);
        break;
      case 'select':
        this.tone(ctx, now, 660, 740, 0.045, 'triangle', 0.08);
        break;
      case 'command':
        this.tone(ctx, now, 520, 620, 0.06, 'sine', 0.09);
        break;
    }
  }

  private tone(
    ctx: AudioContext,
    startTime: number,
    freqStart: number,
    freqEnd: number,
    dur: number,
    type: OscillatorType,
    volume: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), startTime + dur);
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + dur + 0.02);
  }

  private noiseBurst(
    ctx: AudioContext,
    startTime: number,
    dur: number,
    cutoffHz: number,
    volume: number
  ): void {
    const length = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoffHz, startTime);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(startTime);
  }

  public startMusic(): void {
    if (this.musicInterval !== null || this.muted) return;
    // Moody Dune-inspired Phrygian desert synth bass/arpeggio loop
    const scale = [110, 116.54, 146.83, 164.81, 174.61, 220, 233.08, 164.81];
    let step = 0;
    this.musicInterval = window.setInterval(() => {
      if (this.muted || !this.musicEnabled) return;
      const ctx = this.ensureContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const note = scale[step % scale.length];
      this.tone(ctx, now, note, note * 0.995, 0.48, 'sawtooth', 0.032);
      if (step % 4 === 0) {
        this.tone(ctx, now, 55, 54.5, 1.4, 'triangle', 0.045);
      }
      step++;
    }, 520);
  }

  public stopMusic(): void {
    if (this.musicInterval !== null) {
      clearInterval(this.musicInterval);
      this.musicInterval = null;
    }
  }
}
