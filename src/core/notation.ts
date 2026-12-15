import { parsePitch } from './music';
import type { Beat, Level, Note, Part, PedalSpan, Song } from './types';

export const PPQ = 960;

export interface SongDef {
  id: string;
  title: string;
  composer: string;
  level: Level;
  meter: [number, number];
  bpm: number;
  pickup?: string;
  rh?: string | string[];
  lh?: string | string[];
  bg?: string | string[];
  pedal?: string;
  tempos?: Array<[number, number]>;
  clicks?: number;
  source?: string;
  info?: string;
}

export const defineSong = (def: SongDef) => def;

const DYN: Record<string, number> = {
  ppp: 0.22,
  pp: 0.3,
  p: 0.42,
  mp: 0.55,
  mf: 0.68,
  f: 0.8,
  ff: 0.9,
  fff: 0.97,
};

export function durTicks(spec: string): number {
  const m = /^(\d+)(\.{0,2})(t?)$/.exec(spec);
  if (!m) throw new Error(`неверная длительность "${spec}"`);
  const base = (PPQ * 4) / Number(m[1]);
  let t = m[2] === '..' ? base * 1.75 : m[2] === '.' ? base * 1.5 : base;
  if (m[3]) t = (t * 2) / 3;
  if (!Number.isInteger(t) || t <= 0) throw new Error(`неподдерживаемая длительность "${spec}"`);
  return t;
}

interface RawNote {
  midi: number;
  start: number;
  dur: number;
  vel: number;
  part: Part;
  finger?: number;
  flat?: boolean;
}

interface Grid {
  measure: number;
  pickup: number;
}

const TOKEN_RE = /\[[^\]]*\]\S*|\S+/g;
const ITEM_RE = /^(r|\[[^\]]*\]|[A-G](?:##|bb|#|b)?-?\d)(?:@([1-5]))?(?::(\d+\.{0,2}t?))?(~)?$/;
const CHORD_ITEM_RE = /^([A-G](?:##|bb|#|b)?-?\d)(?:@([1-5]))?$/;
const PEDAL_RE = /^(P|r)(?::(\d+\.{0,2}t?))?(~)?$/;

function tokenize(src: string): string[] {
  const clean = src
    .split('\n')
    .map((l) => l.replace(/%.*$/, ''))
    .join(' ');
  return clean.match(TOKEN_RE) ?? [];
}

const quarters = (ticks: number) => +(ticks / PPQ).toFixed(3);

function barBounds(bar: number, grid: Grid): [number, number] {
  if (grid.pickup > 0) {
    if (bar === 0) return [0, grid.pickup];
    return [grid.pickup + (bar - 1) * grid.measure, grid.pickup + bar * grid.measure];
  }
  return [bar * grid.measure, (bar + 1) * grid.measure];
}

const barName = (bar: number, grid: Grid) => (grid.pickup > 0 ? (bar === 0 ? 'затакт' : `такт ${bar}`) : `такт ${bar + 1}`);

function checkBar(pos: number, bar: number, grid: Grid, label: string) {
  const [start, end] = barBounds(bar, grid);
  if (pos !== end) {
    throw new Error(
      `${label}, ${barName(bar, grid)}: длительность ${quarters(pos - start)} четв. вместо ${quarters(end - start)}`,
    );
  }
}

function parseVoice(src: string, part: Part, grid: Grid, label: string): { notes: RawNote[]; end: number } {
  const notes: RawNote[] = [];
  let pos = 0;
  let dur = PPQ;
  let vel = DYN.mf;
  let bar = 0;
  let ties = new Map<number, RawNote>();
  const where = () => `${label}, ${barName(bar, grid)}`;
  for (const tok of tokenize(src)) {
    if (tok === '|') {
      checkBar(pos, bar, grid, label);
      bar++;
      continue;
    }
    if (tok.startsWith('!')) {
      const v = DYN[tok.slice(1)];
      if (v === undefined) throw new Error(`${where()}: неизвестная динамика "${tok}"`);
      vel = v;
      continue;
    }
    const m = ITEM_RE.exec(tok);
    if (!m) throw new Error(`${where()}: не понял "${tok}"`);
    if (m[3]) {
      try {
        dur = durTicks(m[3]);
      } catch (e) {
        throw new Error(`${where()}: ${(e as Error).message}`);
      }
    }
    const tie = m[4] === '~';
    const items: Array<{ midi: number; flat: boolean; finger?: number }> = [];
    if (m[1].startsWith('[')) {
      const inner = m[1].slice(1, -1).trim();
      if (!inner) throw new Error(`${where()}: пустой аккорд`);
      for (const it of inner.split(/\s+/)) {
        const cm = CHORD_ITEM_RE.exec(it);
        const p = cm && parsePitch(cm[1]);
        if (!cm || !p) throw new Error(`${where()}: не понял ноту "${it}" в аккорде`);
        items.push({ ...p, finger: cm[2] ? Number(cm[2]) : undefined });
      }
    } else if (m[1] !== 'r') {
      const p = parsePitch(m[1]);
      if (!p) throw new Error(`${where()}: не понял ноту "${m[1]}"`);
      items.push({ ...p, finger: m[2] ? Number(m[2]) : undefined });
    }
    const next = new Map<number, RawNote>();
    for (const it of items) {
      if (it.midi < 21 || it.midi > 108) throw new Error(`${where()}: нота ${tok} вне диапазона пианино`);
      const prev = ties.get(it.midi);
      if (prev && prev.start + prev.dur === pos) {
        prev.dur += dur;
        if (tie) next.set(it.midi, prev);
      } else {
        const n: RawNote = { midi: it.midi, start: pos, dur, vel, part, finger: it.finger, flat: it.flat || undefined };
        notes.push(n);
        if (tie) next.set(it.midi, n);
      }
    }
    ties = next;
    pos += dur;
  }
  return { notes, end: pos };
}

function parsePedal(src: string, grid: Grid, label: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  let pos = 0;
  let dur = PPQ;
  let bar = 0;
  let open: [number, number] | null = null;
  for (const tok of tokenize(src)) {
    if (tok === '|') {
      checkBar(pos, bar, grid, label);
      bar++;
      continue;
    }
    const m = PEDAL_RE.exec(tok);
    if (!m) throw new Error(`${label}, ${barName(bar, grid)}: не понял "${tok}"`);
    if (m[2]) dur = durTicks(m[2]);
    if (m[1] === 'P') {
      if (open && open[1] === pos) open[1] += dur;
      else {
        open = [pos, pos + dur];
        spans.push(open);
      }
      if (!m[3]) open = null;
    } else open = null;
    pos += dur;
  }
  return spans;
}

function tickToSeconds(points: Array<[number, number]>) {
  const pts = [...points].sort((a, b) => a[0] - b[0]);
  const acc: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    acc.push(acc[i - 1] + ((pts[i][0] - pts[i - 1][0]) / PPQ) * (60 / pts[i - 1][1]));
  }
  return (tick: number) => {
    let i = pts.length - 1;
    while (i > 0 && pts[i][0] > tick) i--;
    return acc[i] + ((tick - pts[i][0]) / PPQ) * (60 / pts[i][1]);
  };
}

function indexAt(starts: number[], tick: number) {
  let lo = 0;
  let hi = starts.length - 2;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= tick) lo = mid;
    else hi = mid - 1;
  }
  return Math.max(0, lo);
}

export function defaultClicks(meter: [number, number]) {
  const [num, den] = meter;
  return den === 8 && num % 3 === 0 && num > 3 ? num / 3 : num;
}

export function compileSong(def: SongDef, builtin = true): Song {
  const [num, den] = def.meter;
  const measure = (PPQ * 4 * num) / den;
  const pickup = def.pickup ? durTicks(def.pickup) : 0;
  if (pickup >= measure) throw new Error(`${def.id}: затакт не короче такта`);
  const grid: Grid = { measure, pickup };
  const voices: Array<[Part, string, string]> = [];
  const add = (part: Part, key: string, v?: string | string[]) => {
    if (!v) return;
    const list = Array.isArray(v) ? v : [v];
    list.forEach((s, i) => voices.push([part, s, list.length > 1 ? `${key}[${i}]` : key]));
  };
  add('R', 'rh', def.rh);
  add('L', 'lh', def.lh);
  add('bg', 'bg', def.bg);

  const raws: RawNote[] = [];
  let end = 0;
  for (const [part, src, key] of voices) {
    const r = parseVoice(src, part, grid, `${def.id}/${key}`);
    raws.push(...r.notes);
    end = Math.max(end, r.end);
  }

  const starts: number[] = [];
  let t = 0;
  if (pickup > 0) {
    starts.push(0);
    t = pickup;
  }
  while (t < end) {
    starts.push(t);
    t += measure;
  }
  starts.push(t);

  const points: Array<[number, number]> = [[0, def.bpm]];
  for (const [m, bpm] of def.tempos ?? []) {
    const whole = Math.min(Math.floor(m), starts.length - 1);
    points.push([starts[whole] + (m - whole) * measure, bpm]);
  }
  const sec = tickToSeconds(points);

  const clicks = def.clicks ?? defaultClicks(def.meter);
  const clickTicks = measure / clicks;
  const beats: Beat[] = [];
  for (let i = 0; i < starts.length - 1; i++) {
    const s = starts[i];
    const e = starts[i + 1];
    if (pickup > 0 && i === 0) {
      const back: number[] = [];
      for (let p = e - clickTicks; p >= s - 1e-6; p -= clickTicks) back.push(p);
      back.reverse().forEach((p) => beats.push({ time: sec(p), downbeat: false }));
    } else {
      for (let k = 0; k < clicks; k++) {
        const p = s + k * clickTicks;
        if (p < e - 1e-6) beats.push({ time: sec(p), downbeat: k === 0 });
      }
    }
  }

  raws.sort((a, b) => a.start - b.start || a.midi - b.midi);
  const notes: Note[] = raws.map((r, id) => {
    const time = sec(r.start);
    return {
      id,
      midi: r.midi,
      time,
      dur: sec(r.start + r.dur) - time,
      vel: r.vel,
      part: r.part,
      measure: indexAt(starts, r.start),
      finger: r.finger,
      flat: r.flat,
    };
  });

  const pedal: PedalSpan[] = def.pedal
    ? parsePedal(def.pedal, grid, `${def.id}/pedal`).map(([a, b]) => ({ start: sec(a), end: sec(b) }))
    : [];
  const measures = starts.map(sec);

  return {
    id: def.id,
    title: def.title,
    composer: def.composer,
    level: def.level,
    builtin,
    bpm: def.bpm,
    meter: def.meter,
    notes,
    measures,
    pickup: pickup > 0,
    beats,
    pedal,
    duration: measures[measures.length - 1],
    hasFingers: notes.some((n) => n.finger !== undefined),
    source: def.source,
    info: def.info,
  };
}
