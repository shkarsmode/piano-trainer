import { TempoScorer, WaitScorer, type PassStats, type Windows } from '../core/scoring';
import type { Note, Part, Song } from '../core/types';
import { measureAt } from '../core/types';
import { Clock } from './clock';
import { Emitter, Store } from './store';
import type { ClickOut, PlayEvent, SoundOut } from './types';

export type PlayMode = 'listen' | 'wait' | 'tempo';
export type HandSel = 'both' | 'R' | 'L';
export type SessionState = 'idle' | 'countin' | 'playing' | 'paused' | 'finished';
export type KeyColor = 'R' | 'L' | 'wrong' | 'neutral';

export interface PassConfig {
  mode: PlayMode;
  hands: HandSel;
  otherHand: 'computer' | 'mute';
  from: number;
  to: number;
  tempo: number;
  countIn: boolean;
  metronome: boolean;
  startAt?: number;
}

export interface SessionEnv {
  out(): SoundOut;
  clicks(): ClickOut;
  latencyMs(): number;
  windows(): Windows;
}

export interface HudState {
  state: SessionState;
  waiting: boolean;
  live: number | null;
  measure: number;
  /** Музыка стоит, ноты листают руками. */
  looking: boolean;
}

export interface Label {
  midi: number;
  text: string;
  wall: number;
}

export interface NextKey {
  midi: number;
  part: Part;
  s: number;
}

const OFF = 0;
const PEDAL_UP = 1;
const ON = 2;
const PEDAL_DOWN = 3;
const CLICK = 4;

interface SchedEvent {
  time: number;
  kind: number;
  midi: number;
  vel: number;
  accent: boolean;
}

const LOOKAHEAD_MS = 80;
/** «В темпе» первая нота падает столько секунд: успеваешь поставить руки и без отсчёта. */
const RUN_UP = 1.2;

export function clicksPerBar(song: Song) {
  const i = song.pickup && song.measures.length > 2 ? 1 : 0;
  const a = song.measures[i];
  const b = song.measures[i + 1];
  return Math.max(1, song.beats.filter((x) => x.time >= a - 1e-6 && x.time < b - 1e-6).length);
}

export class Session {
  song: Song | null = null;
  cfg: PassConfig | null = null;
  readonly clock = new Clock();
  readonly hud = new Store<HudState>({ state: 'idle', waiting: false, live: null, measure: 0, looking: false });
  readonly events = new Emitter<{ pass: PassStats | null; start: PassConfig; state: SessionState }>();
  tempoScorer: TempoScorer | null = null;
  waitScorer: WaitScorer | null = null;
  readonly userDown = new Map<number, { color: KeyColor; wall: number }>();
  labels: Label[] = [];
  userPedal = false;
  passFrom = 0;
  passTo = 0;
  /** Место, до которого долистали. Сама пауза и счёт при этом остаются где были. */
  looking: number | null = null;
  lastStats: PassStats | null = null;
  activeMs = 0;
  private passEnd = 0;
  private passMeasure = 0;
  private pausedAt = 0;
  /** Щелчки отсчёта, время в песне. По ним идёт цифра на экране. */
  private countClicks: number[] = [];
  private sched: SchedEvent[] = [];
  private si = 0;
  private userParts = new Set<Part>();
  private compParts = new Set<Part>();
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastTick = 0;
  private lastInput = -1e9;
  private startedAt = 0;
  private lastHud = 0;

  constructor(private readonly env: SessionEnv) {}

  get state(): SessionState {
    return this.hud.get().state;
  }

  get running() {
    const s = this.state;
    return s === 'countin' || s === 'playing';
  }

  isUser(part: Part) {
    return this.userParts.has(part);
  }

  isComputer(part: Part) {
    return this.compParts.has(part);
  }

  load(song: Song) {
    this.stop();
    this.song = song;
    this.cfg = null;
    this.lastStats = null;
    this.userParts = new Set();
    this.compParts = new Set();
    this.clock.stop(performance.now());
    this.clock.jumpTo(song.measures[0], performance.now());
    this.hud.set({ live: null, measure: 0 });
    this.ensureTimer();
  }

  private ensureTimer() {
    if (this.timer === null) this.timer = setInterval(this.tick, 15);
  }

  dispose() {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private setParts(cfg: PassConfig) {
    this.userParts = new Set();
    this.compParts = new Set(['bg']);
    if (cfg.mode === 'listen') {
      this.compParts = new Set(['R', 'L', 'bg']);
      return;
    }
    const mine: Part[] = cfg.hands === 'both' ? ['R', 'L'] : [cfg.hands];
    mine.forEach((p) => this.userParts.add(p));
    if (cfg.otherHand === 'computer') (['R', 'L'] as Part[]).forEach((p) => !this.userParts.has(p) && this.compParts.add(p));
  }

  countInfo(at: number): { beat: number; n: number } {
    const song = this.song!;
    const beats = song.beats;
    let beat = 60 / song.bpm;
    const i = beats.findIndex((b) => b.time >= at - 1e-6);
    if (i >= 0 && i + 1 < beats.length) beat = beats[i + 1].time - beats[i].time;
    else if (beats.length > 1) beat = beats[beats.length - 1].time - beats[beats.length - 2].time;
    const perBar = clicksPerBar(song);
    let n = Math.min(4, perBar >= 3 ? perBar : perBar * 2);
    const tempo = this.cfg?.tempo ?? 1;
    while (n > 2 && (n * beat) / tempo > 3.2) n--;
    return { beat, n };
  }

  /** Щелчки отсчёта на долях песни перед at: попадают в такт музыке, откуда бы ни начинали. */
  private countClicksBefore(at: number): number[] {
    const { beat, n } = this.countInfo(at);
    const res = this.song!.beats.filter((b) => b.time < at - 1e-4).slice(-n).map((b) => b.time);
    while (res.length < n) res.unshift((res[0] ?? at) - beat);
    return res;
  }

  private build(startAt: number, to: number, countIn: boolean) {
    const song = this.song!;
    const ev: SchedEvent[] = [];
    for (const n of song.notes) {
      if (n.time < startAt - 1e-6 || n.time >= to - 1e-6 || !this.compParts.has(n.part)) continue;
      ev.push({ time: n.time, kind: ON, midi: n.midi, vel: n.vel, accent: false });
      ev.push({ time: n.time + n.dur, kind: OFF, midi: n.midi, vel: 0, accent: false });
    }
    if (this.compParts.size > 1 || this.cfg?.mode === 'listen') {
      for (const p of song.pedal) {
        if (p.end <= startAt || p.start >= to) continue;
        ev.push({ time: Math.max(p.start, startAt) + 0.03, kind: PEDAL_DOWN, midi: 0, vel: 0, accent: false });
        ev.push({ time: Math.min(p.end, to) - 0.01, kind: PEDAL_UP, midi: 0, vel: 0, accent: false });
      }
    }
    if (this.cfg?.metronome) {
      for (const b of song.beats) {
        if (b.time >= startAt - 1e-6 && b.time < to - 1e-6) ev.push({ time: b.time, kind: CLICK, midi: 0, vel: 0, accent: b.downbeat });
      }
    }
    this.countClicks = countIn ? this.countClicksBefore(startAt) : [];
    this.countClicks.forEach((time, k) => ev.push({ time, kind: CLICK, midi: 0, vel: 0, accent: k === 0 }));
    ev.sort((a, b) => a.time - b.time || a.kind - b.kind);
    this.sched = ev;
    this.si = 0;
  }

  start(cfg: PassConfig) {
    const song = this.song;
    if (!song) return;
    const wall = performance.now();
    if (this.running) this.env.out().cancel(wall);
    this.unlook();
    this.cfg = cfg;
    const last = song.measures.length - 1;
    const from = song.measures[Math.max(0, Math.min(cfg.from, last - 1))];
    const to = song.measures[Math.max(1, Math.min(cfg.to, last))];
    const startAt = cfg.startAt !== undefined ? Math.max(from, Math.min(cfg.startAt, to)) : from;
    this.passFrom = startAt;
    this.passTo = to;
    this.passMeasure = measureAt(song, startAt);
    this.setParts(cfg);
    const user: Note[] = [];
    const others: Note[] = [];
    for (const n of song.notes) {
      if (n.time < startAt - 1e-6 || n.time >= to - 1e-6) continue;
      (this.userParts.has(n.part) ? user : others).push(n);
    }
    const win = this.env.windows();
    this.tempoScorer = cfg.mode === 'tempo' ? new TempoScorer(user, others, win, cfg.tempo, (t) => measureAt(song, t)) : null;
    this.waitScorer = cfg.mode === 'wait' ? new WaitScorer(user, others, cfg.tempo) : null;
    const lastUser = user.reduce((m, n) => Math.max(m, n.time), -Infinity);
    this.passEnd = cfg.mode === 'tempo' && user.length ? Math.max(to, lastUser + (win.miss / 1000) * cfg.tempo + 0.05) : to;
    this.build(startAt, to, cfg.countIn);
    this.clock.setTempo(cfg.tempo, wall);
    this.clock.setGate(Infinity, wall);
    this.clock.start(startAt - this.leadIn(cfg, startAt, user.length > 0), wall);
    this.clock.jumps++;
    this.userDown.clear();
    this.labels = [];
    this.syncGate(wall);
    this.setState(cfg.countIn ? 'countin' : 'playing');
    this.ensureTimer();
    this.pump(wall);
    this.events.emit('start', cfg);
  }

  /** За сколько до первой ноты пускаем музыку. С места, куда долистали, слушаем и ждём нажатия сразу. */
  private leadIn(cfg: PassConfig, at: number, play: boolean): number {
    if (cfg.countIn) return at - this.countClicks[0];
    if (cfg.mode === 'tempo' && play) return RUN_UP * cfg.tempo;
    return cfg.startAt === undefined ? 0.3 * cfg.tempo : 0;
  }

  pause() {
    if (!this.running) return;
    const wall = performance.now();
    this.clock.stop(wall);
    this.env.out().cancel(wall);
    this.pausedAt = Math.min(this.clock.now(wall), this.passTo);
    this.setState('paused');
  }

  /** Дальше с того же места и сразу, без отсчёта: как у видео. */
  resume() {
    if (this.state !== 'paused' || !this.cfg) return;
    const wall = performance.now();
    this.unlook();
    this.build(Math.max(this.pausedAt, this.passFrom), this.passTo, false);
    this.clock.start(this.pausedAt, wall);
    this.setState('playing');
    this.pump(wall);
  }

  /** Листаем: ноты встают на место t. Пауза остаётся где была, и к ней можно вернуться. */
  look(t: number) {
    if (this.running || !this.song) return;
    this.looking = t;
    this.hud.set({ looking: true, measure: measureAt(this.song, t) });
  }

  private unlook() {
    this.looking = null;
    this.hud.set({ looking: false });
  }

  /** Стоим на паузе ровно в месте t. */
  isPausedAt(t: number): boolean {
    return this.state === 'paused' && Math.abs(t - this.pausedAt) < 1e-3;
  }

  /** Где пауза, если она есть. */
  get pausePlace(): number | null {
    return this.state === 'paused' ? this.pausedAt : null;
  }

  /** Время для картинки и полоски прогресса. */
  viewTime(wall = performance.now()): number {
    return this.looking ?? this.clock.now(wall);
  }

  /** Где мы в песне. Пока ноты только подлетают, это место, откуда пойдёт музыка. */
  position(wall = performance.now()): number {
    const t = this.viewTime(wall);
    return this.looking === null && (this.running || this.state === 'paused') ? Math.max(t, this.passFrom) : t;
  }

  /** Листали и сменили руку или режим: продолжать с паузы уже нечего. Ноты остаются на месте. */
  forget() {
    if (this.state === 'paused') this.setState('idle');
  }

  stop() {
    const wall = performance.now();
    if (this.running) this.env.out().cancel(wall);
    this.unlook();
    this.clock.stop(wall);
    this.sched = [];
    this.si = 0;
    this.setState('idle');
  }

  seek(time: number) {
    if (this.running || !this.song) return;
    this.unlook();
    this.clock.jumpTo(time, performance.now());
    this.hud.set({ measure: measureAt(this.song, time) });
  }

  setTempo(tempo: number) {
    const wall = performance.now();
    this.clock.setTempo(tempo, wall);
    if (this.cfg) this.cfg = { ...this.cfg, tempo };
    if (this.tempoScorer) this.tempoScorer.tempo = tempo;
    if (this.waitScorer) this.waitScorer.tempo = tempo;
  }

  input(ev: PlayEvent) {
    this.lastInput = ev.wall;
    if (ev.type === 'pedal') {
      this.userPedal = ev.down;
      return;
    }
    if (ev.type === 'off') {
      this.userDown.delete(ev.midi);
      return;
    }
    const wall = Math.min(ev.wall, performance.now());
    let color: KeyColor = 'neutral';
    if (this.running && this.cfg && this.cfg.mode !== 'listen') {
      if (this.tempoScorer) {
        const r = this.tempoScorer.press(ev.midi, this.clock.songAt(wall - this.env.latencyMs()));
        if (r.verdict === 'wrong') color = 'wrong';
        else if (r.note && r.verdict !== 'neutral') color = r.note.part === 'L' ? 'L' : 'R';
        if (r.verdict === 'early' || r.verdict === 'late') {
          this.labels.push({ midi: ev.midi, text: r.verdict === 'early' ? 'рано' : 'поздно', wall });
        }
      } else if (this.waitScorer) {
        const r = this.waitScorer.press(ev.midi, this.clock.now(wall), wall);
        if (r.verdict === 'wrong') color = 'wrong';
        else if (r.note && r.verdict === 'ok') color = r.note.part === 'L' ? 'L' : 'R';
        if (r.advanced && r.note && r.note.time > this.clock.now(wall) + 0.002) {
          this.clock.jumpTo(r.note.time, wall);
          if (this.state === 'countin') this.setState('playing');
        }
        if (r.advanced) {
          this.syncGate(wall);
          this.pump(performance.now());
        }
      }
    }
    this.userDown.set(ev.midi, { color, wall });
  }

  private syncGate(wall: number) {
    if (!this.waitScorer) return;
    const g = this.waitScorer.gateTime();
    this.clock.setGate(g === null ? Infinity : g, wall);
  }

  private pump(wall: number) {
    if (!this.clock.isRunning) return;
    const out = this.env.out();
    const clicks = this.env.clicks();
    let horizon = this.clock.songAt(wall + LOOKAHEAD_MS);
    const gate = this.waitScorer?.gateTime();
    if (gate !== undefined && gate !== null) horizon = Math.min(horizon, gate - 1e-4);
    while (this.si < this.sched.length && this.sched[this.si].time <= horizon) {
      const e = this.sched[this.si++];
      const at = Math.max(wall, this.clock.wallAt(e.time));
      if (e.kind === ON) out.noteOn(e.midi, e.vel, at);
      else if (e.kind === OFF) out.noteOff(e.midi, at);
      else if (e.kind === PEDAL_DOWN) out.pedal(true, at);
      else if (e.kind === PEDAL_UP) out.pedal(false, at);
      else clicks.click(at, e.accent);
    }
  }

  private tick = () => {
    const wall = performance.now();
    const dt = wall - this.lastTick;
    this.lastTick = wall;
    if (!this.running || !this.cfg) return;
    if (this.cfg.mode !== 'wait' || wall - this.lastInput < 15000) this.activeMs += Math.min(dt, 100);
    const t = this.clock.now(wall);
    if (this.state === 'countin' && t >= this.passFrom - 1e-4) this.setState('playing');
    this.syncGate(wall);
    this.tempoScorer?.advance(this.clock.songAt(wall - this.env.latencyMs()));
    this.pump(wall);
    if (t >= this.passEnd - 1e-4 && (!this.waitScorer || this.waitScorer.done)) {
      this.finish(wall);
      return;
    }
    if (wall - this.lastHud > 100) {
      this.lastHud = wall;
      this.hud.set({
        waiting: this.clock.isWaiting(wall),
        live: this.tempoScorer?.live() ?? this.waitScorer?.live() ?? null,
        measure: Math.max(this.passMeasure, measureAt(this.song!, t)),
      });
    }
  };

  private finish(wall: number) {
    const stats = this.tempoScorer?.finish(this.passTo) ?? this.waitScorer?.finish() ?? null;
    this.clock.stop(wall);
    this.env.out().release(wall);
    this.lastStats = stats;
    this.hud.set({ waiting: false, live: stats ? stats.accuracy : null });
    this.setState('finished');
    this.events.emit('pass', stats);
  }

  private setState(state: SessionState) {
    if (this.state === state) return;
    if (state === 'playing') this.startedAt = performance.now();
    this.hud.set({ state, waiting: state === 'playing' ? this.hud.get().waiting : false });
    this.events.emit('state', state);
  }

  verdict(id: number) {
    return this.tempoScorer?.verdicts.get(id) ?? this.waitScorer?.verdicts.get(id);
  }

  nextKeys(t: number): NextKey[] {
    const res: NextKey[] = [];
    if (this.looking !== null || (!this.running && this.state !== 'paused')) return res;
    if (this.waitScorer) {
      const g = this.waitScorer.current;
      if (!g) return res;
      for (const n of g.notes) if (this.waitScorer.pendingMidis.has(n.midi)) res.push({ midi: n.midi, part: n.part, s: 1 });
      return res;
    }
    if (this.tempoScorer) {
      const tempo = this.clock.tempo;
      const horizon = 1.2 * tempo;
      const ups = this.tempoScorer.upcoming(t, horizon);
      if (!ups.length) return res;
      const first = ups[0].time;
      for (const n of ups) {
        if (n.time - first > 0.03) break;
        res.push({ midi: n.midi, part: n.part, s: 1 - 0.65 * Math.max(0, Math.min(1, (n.time - t) / horizon)) });
      }
    }
    return res;
  }

  /** Цифра отсчёта: сколько щелчков осталось, считая текущий. Меняется ровно на щелчках. */
  countdown(wall: number): number | null {
    const n = this.countClicks.length;
    if (this.state !== 'countin' || !n) return null;
    const t = this.clock.now(wall);
    const done = this.countClicks.filter((c) => c <= t + 1e-6).length;
    return Math.max(1, Math.min(n, n - done + 1));
  }

  /** Сколько нот ждут нажатия без единого нажатия. Когда музыка идёт сама, ноль. */
  idleMs(wall = performance.now()) {
    return this.hud.get().waiting ? wall - Math.max(this.lastInput, this.startedAt) : 0;
  }

  takeActiveMs() {
    const ms = this.activeMs;
    this.activeMs = 0;
    return ms;
  }
}
