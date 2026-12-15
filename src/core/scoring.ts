import type { Note } from './types';

export type Verdict = 'ontime' | 'early' | 'late' | 'missed';
export type PressVerdict = Verdict | 'ok' | 'wrong' | 'neutral';
export type Strictness = 'lenient' | 'normal' | 'strict';

export interface Windows {
  good: number;
  miss: number;
}

export const WINDOWS: Record<Strictness, Windows> = {
  lenient: { good: 120, miss: 320 },
  normal: { good: 80, miss: 250 },
  strict: { good: 50, miss: 200 },
};

export interface PassStats {
  mode: 'wait' | 'tempo';
  total: number;
  hit: number;
  ontime: number;
  early: number;
  late: number;
  missed: number;
  wrong: number;
  accuracy: number;
  tempo: number;
  measureErrors: Record<number, number>;
  measureNotes: Record<number, number>;
}

export interface PressResult {
  verdict: PressVerdict;
  note?: Note;
  deltaMs?: number;
  advanced?: boolean;
}

type MeasureOf = (time: number) => number;

const EPS_MS = 0.5;

const bump = (rec: Record<number, number>, key: number, by = 1) => {
  rec[key] = (rec[key] ?? 0) + by;
};

export function tempoAccuracy(s: { total: number; wrong: number; ontime: number; early: number; late: number }) {
  const denom = s.total + s.wrong;
  return denom === 0 ? 1 : (s.ontime + 0.75 * (s.early + s.late)) / denom;
}

function byPitch(notes: Note[]) {
  const map = new Map<number, Note[]>();
  for (const n of notes) {
    const list = map.get(n.midi);
    if (list) list.push(n);
    else map.set(n.midi, [n]);
  }
  return map;
}

export class TempoScorer {
  readonly verdicts = new Map<number, Verdict>();
  private readonly notes: Note[];
  private readonly mine: Map<number, Note[]>;
  private readonly others: Map<number, Note[]>;
  private readonly wrongs: number[] = [];
  private cursor = 0;

  constructor(
    notes: Note[],
    others: Note[],
    private readonly win: Windows,
    public tempo: number,
    private readonly measureOf: MeasureOf,
  ) {
    this.notes = [...notes].sort((a, b) => a.time - b.time || a.midi - b.midi);
    this.mine = byPitch(this.notes);
    this.others = byPitch(others);
  }

  private ms(t: number, n: Note) {
    return ((t - n.time) / this.tempo) * 1000;
  }

  press(midi: number, t: number): PressResult {
    let best: Note | undefined;
    let firstGood: Note | undefined;
    let bestAbs = Infinity;
    for (const n of this.mine.get(midi) ?? []) {
      if (this.verdicts.has(n.id)) continue;
      const a = Math.abs(this.ms(t, n)) - EPS_MS;
      if (a <= this.win.good && !firstGood) firstGood = n;
      if (a <= this.win.miss && a < bestAbs) {
        best = n;
        bestAbs = a;
      }
    }
    best = firstGood ?? best;
    if (best) {
      const d = this.ms(t, best);
      const v: Verdict = Math.abs(d) - EPS_MS <= this.win.good ? 'ontime' : d < 0 ? 'early' : 'late';
      this.verdicts.set(best.id, v);
      return { verdict: v, note: best, deltaMs: d };
    }
    for (const n of this.others.get(midi) ?? []) {
      const d = this.ms(t, n);
      if (d >= -this.win.miss && d <= (n.dur / this.tempo) * 1000 + this.win.miss) return { verdict: 'neutral', note: n };
    }
    this.wrongs.push(this.measureOf(t));
    return { verdict: 'wrong' };
  }

  advance(t: number): Note[] {
    const out: Note[] = [];
    while (this.cursor < this.notes.length) {
      const n = this.notes[this.cursor];
      if (this.ms(t, n) <= this.win.miss) break;
      if (!this.verdicts.has(n.id)) {
        this.verdicts.set(n.id, 'missed');
        out.push(n);
      }
      this.cursor++;
    }
    return out;
  }

  live(): number | null {
    let on = 0;
    let off = 0;
    let missed = 0;
    for (const v of this.verdicts.values()) {
      if (v === 'ontime') on++;
      else if (v === 'missed') missed++;
      else off++;
    }
    const denom = on + off + missed + this.wrongs.length;
    return denom === 0 ? null : (on + 0.75 * off) / denom;
  }

  upcoming(t: number, horizon: number): Note[] {
    const out: Note[] = [];
    for (let i = this.cursor; i < this.notes.length; i++) {
      const n = this.notes[i];
      if (n.time > t + horizon) break;
      if (!this.verdicts.has(n.id) && this.ms(t, n) <= this.win.good) out.push(n);
    }
    return out;
  }

  finish(until = Infinity): PassStats {
    const s = { ontime: 0, early: 0, late: 0, missed: 0 };
    const measureErrors: Record<number, number> = {};
    const measureNotes: Record<number, number> = {};
    let total = 0;
    for (const n of this.notes) {
      if (n.time > until) break;
      total++;
      bump(measureNotes, n.measure);
      let v = this.verdicts.get(n.id);
      if (!v) {
        v = 'missed';
        this.verdicts.set(n.id, v);
      }
      s[v]++;
      if (v === 'missed') bump(measureErrors, n.measure);
      else if (v !== 'ontime') bump(measureErrors, n.measure, 0.5);
    }
    for (const m of this.wrongs) bump(measureErrors, m);
    const wrong = this.wrongs.length;
    return {
      mode: 'tempo',
      total,
      hit: s.ontime + s.early + s.late,
      ...s,
      wrong,
      accuracy: tempoAccuracy({ total, wrong, ...s }),
      tempo: this.tempo,
      measureErrors,
      measureNotes,
    };
  }
}

export interface ChordGroup {
  time: number;
  notes: Note[];
}

export function groupChords(notes: Note[], eps = 0.03): ChordGroup[] {
  const sorted = [...notes].sort((a, b) => a.time - b.time || a.midi - b.midi);
  const groups: ChordGroup[] = [];
  for (const n of sorted) {
    const g = groups[groups.length - 1];
    if (g && n.time - g.time <= eps) g.notes.push(n);
    else groups.push({ time: n.time, notes: [n] });
  }
  return groups;
}

export class WaitScorer {
  readonly verdicts = new Map<number, Verdict>();
  private readonly groups: ChordGroup[];
  private readonly others: Map<number, Note[]>;
  private readonly wrongs: number[] = [];
  private recent: Array<{ midi: number; wall: number; measure: number }> = [];
  private idx = 0;
  private pending = new Set<number>();

  constructor(
    notes: Note[],
    others: Note[],
    public tempo: number,
    private readonly carryMs = 150,
  ) {
    this.groups = groupChords(notes);
    this.others = byPitch(others);
    this.load();
  }

  private load() {
    this.pending = new Set(this.current?.notes.map((n) => n.midi) ?? []);
  }

  get current(): ChordGroup | null {
    return this.groups[this.idx] ?? null;
  }

  get done() {
    return this.idx >= this.groups.length;
  }

  get pendingMidis(): ReadonlySet<number> {
    return this.pending;
  }

  gateTime(): number | null {
    return this.current?.time ?? null;
  }

  live(): number | null {
    const hit = this.verdicts.size;
    const denom = hit + this.wrongs.length;
    return denom === 0 ? null : hit / denom;
  }

  private satisfy(midi: number) {
    this.pending.delete(midi);
    for (const n of this.current?.notes ?? []) if (n.midi === midi) this.verdicts.set(n.id, 'ontime');
  }

  press(midi: number, t: number, wall: number): PressResult {
    const g = this.current;
    if (!g) return { verdict: 'neutral' };
    if (this.pending.has(midi)) {
      const note = g.notes.find((n) => n.midi === midi);
      this.satisfy(midi);
      let advanced = false;
      if (this.pending.size === 0) {
        advanced = true;
        this.next(wall);
      }
      return { verdict: 'ok', note, advanced };
    }
    if (g.notes.some((n) => n.midi === midi)) return { verdict: 'neutral' };
    for (const n of this.others.get(midi) ?? []) {
      if (Math.abs(n.time - Math.max(t, g.time)) < 1) return { verdict: 'neutral', note: n };
    }
    const measure = g.notes[0].measure;
    this.wrongs.push(measure);
    this.recent.push({ midi, wall, measure });
    return { verdict: 'wrong' };
  }

  private next(wall: number) {
    this.idx++;
    this.load();
    this.recent = this.recent.filter((r) => wall - r.wall <= this.carryMs);
    for (const r of [...this.recent]) {
      if (!this.pending.has(r.midi)) continue;
      this.satisfy(r.midi);
      const wi = this.wrongs.lastIndexOf(r.measure);
      if (wi >= 0) this.wrongs.splice(wi, 1);
      this.recent.splice(this.recent.indexOf(r), 1);
    }
    if (this.current && this.pending.size === 0) this.next(wall);
  }

  finish(): PassStats {
    const measureErrors: Record<number, number> = {};
    const measureNotes: Record<number, number> = {};
    let total = 0;
    let hit = 0;
    for (const g of this.groups) {
      for (const n of g.notes) {
        total++;
        bump(measureNotes, n.measure);
        if (this.verdicts.has(n.id)) hit++;
        else {
          this.verdicts.set(n.id, 'missed');
          bump(measureErrors, n.measure);
        }
      }
    }
    for (const m of this.wrongs) bump(measureErrors, m);
    const wrong = this.wrongs.length;
    return {
      mode: 'wait',
      total,
      hit,
      ontime: hit,
      early: 0,
      late: 0,
      missed: total - hit,
      wrong,
      accuracy: total + wrong === 0 ? 1 : hit / (total + wrong),
      tempo: this.tempo,
      measureErrors,
      measureNotes,
    };
  }
}
