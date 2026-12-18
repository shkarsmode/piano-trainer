import type * as ToneNS from 'tone';
import { Store } from './store';

const BASE_URL: string = import.meta.env.VITE_SAMPLES_URL || 'https://tonejs.github.io/audio/salamander/';
const SAMPLE_NOTES = ['A0', 'C1', 'D#1', 'F#1', 'A1', 'C2', 'D#2', 'F#2', 'A2', 'C3', 'D#3', 'F#3', 'A3', 'C4', 'D#4', 'F#4', 'A4', 'C5', 'D#5', 'F#5', 'A5', 'C6', 'D#6', 'F#6', 'A6', 'C7', 'D#7', 'F#7', 'A7', 'C8'];
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

const toneName = (midi: number) => NAMES[midi % 12] + (Math.floor(midi / 12) - 1);

const toDb = (v: number) => (v <= 0.001 ? -80 : 20 * Math.log10(v));

/** iPhone с выключенным звонком глушит звук страницы, если не сказать, что это музыка. В других браузерах этого поля нет. */
function playWhenMuted() {
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = 'playback';
}

export type SoundStatus = 'idle' | 'loading' | 'ready' | 'fallback' | 'error';

export class AudioEngine {
  readonly status = new Store<{ sound: SoundStatus; unlocked: boolean }>({ sound: 'idle', unlocked: false });
  private ctx: AudioContext | null = null;
  private sampler: ToneNS.Sampler | null = null;
  private synth: ToneNS.PolySynth | null = null;
  private clickSynth: ToneNS.Synth | null = null;
  private pianoVol: ToneNS.Volume | null = null;
  private clickVol: ToneNS.Volume | null = null;
  private loading: Promise<void> | null = null;
  private offset = NaN;
  private lastSync = -1e9;
  private volume = 0.6;
  private lastClick = 0;
  private clickVolume = 0.6;

  get context() {
    return this.ctx;
  }

  load(): Promise<void> {
    if (this.loading) return this.loading;
    this.status.set({ sound: 'loading' });
    this.loading = (async () => {
      try {
        const Tone = await import('tone');
        playWhenMuted();
        this.ctx = new AudioContext({ latencyHint: 'interactive' });
        Tone.setContext(new Tone.Context({ context: this.ctx, lookAhead: 0 }));
        this.pianoVol = new Tone.Volume(toDb(this.volume) - 4).toDestination();
        this.clickVol = new Tone.Volume(toDb(this.clickVolume) - 8).toDestination();
        this.clickSynth = new Tone.Synth({
          oscillator: { type: 'triangle' },
          envelope: { attack: 0.001, decay: 0.05, sustain: 0, release: 0.01 },
        }).connect(this.clickVol);
        this.synth = new Tone.PolySynth(Tone.Synth, {
          oscillator: { type: 'triangle' },
          envelope: { attack: 0.004, decay: 1.2, sustain: 0.15, release: 0.8 },
        }).connect(this.pianoVol);
        this.synth.maxPolyphony = 48;
        const urls: Record<string, string> = {};
        for (const n of SAMPLE_NOTES) urls[n] = n.replace('#', 's') + '.mp3';
        await new Promise<void>((resolve, reject) => {
          this.sampler = new Tone.Sampler({
            urls,
            baseUrl: BASE_URL,
            release: 0.6,
            onload: () => resolve(),
            onerror: (e) => reject(e),
          }).connect(this.pianoVol!);
        });
        this.status.set({ sound: 'ready' });
      } catch (e) {
        console.warn('Семплы рояля не загрузились, включён простой синтезатор', e);
        this.sampler?.dispose();
        this.sampler = null;
        this.status.set({ sound: this.synth ? 'fallback' : 'error' });
      }
    })();
    return this.loading;
  }

  /** Зовём на каждое касание. iPhone включает звук только в сам момент касания, поэтому не ждём, пока догрузится рояль. */
  async unlock() {
    void this.resume();
    await this.load();
    await this.resume();
  }

  private async resume() {
    const ctx = this.ctx;
    if (!ctx) return;
    if (ctx.state !== 'running') {
      try {
        await ctx.resume();
      } catch {
        return;
      }
    }
    this.status.set({ unlocked: ctx.state === 'running' });
  }

  get ready() {
    return !!this.ctx && this.ctx.state === 'running' && (!!this.sampler || !!this.synth);
  }

  ctxTime(wall: number): number {
    const ctx = this.ctx!;
    const now = performance.now();
    if (now - this.lastSync > 200 || Number.isNaN(this.offset)) {
      this.lastSync = now;
      let off: number;
      const ts = ctx.getOutputTimestamp?.();
      if (ts && ts.performanceTime && ts.contextTime !== undefined && ts.performanceTime > 0) {
        off = ts.contextTime - ts.performanceTime / 1000;
      } else {
        off = ctx.currentTime - now / 1000 - (ctx.outputLatency || ctx.baseLatency || 0);
      }
      this.offset = Number.isNaN(this.offset) || Math.abs(off - this.offset) > 0.03 ? off : this.offset * 0.9 + off * 0.1;
    }
    return Math.max(ctx.currentTime, wall / 1000 + this.offset);
  }

  noteOn(midi: number, vel: number, wall: number) {
    if (!this.ready) return;
    const t = this.ctxTime(wall);
    const v = 0.08 + 0.92 * Math.pow(Math.min(1, Math.max(0, vel)), 1.3);
    if (this.sampler) this.sampler.triggerAttack(toneName(midi), t, v);
    else this.synth?.triggerAttack(toneName(midi), t, v * 0.45);
  }

  noteOff(midi: number, wall: number) {
    if (!this.ready) return;
    const t = this.ctxTime(wall);
    if (this.sampler) this.sampler.triggerRelease(toneName(midi), t);
    else this.synth?.triggerRelease(toneName(midi), t);
  }

  cancel(wall: number) {
    if (!this.ready || !this.pianoVol) return;
    const now = Math.max(this.ctx!.currentTime, this.ctxTime(wall));
    const vol = this.pianoVol.volume;
    const db = toDb(this.volume) - 4;
    vol.cancelScheduledValues(now);
    vol.setValueAtTime(db, now);
    vol.linearRampToValueAtTime(-60, now + 0.03);
    this.sampler?.releaseAll(now + 0.03);
    this.synth?.releaseAll(now + 0.03);
    vol.setValueAtTime(-60, now + 0.2);
    vol.linearRampToValueAtTime(db, now + 0.23);
  }

  click(wall: number, accent: boolean) {
    if (!this.ready || !this.clickSynth) return;
    let t = this.ctxTime(wall);
    if (Math.abs(t - this.lastClick) < 0.01) t = this.lastClick + 0.01;
    this.lastClick = t;
    try {
      this.clickSynth.triggerAttackRelease(accent ? 'A6' : 'E6', 0.03, t, accent ? 1 : 0.6);
    } catch (e) {
      console.warn(e);
    }
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.pianoVol) this.pianoVol.volume.rampTo(toDb(v) - 4, 0.05);
  }

  setClickVolume(v: number) {
    this.clickVolume = v;
    if (this.clickVol) this.clickVol.volume.rampTo(toDb(v) - 8, 0.05);
  }
}
