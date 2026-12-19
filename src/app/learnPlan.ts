import { chunkRanges } from '../core/chunks';
import type { PassStats } from '../core/scoring';
import { partsIn, type Part, type Song } from '../core/types';
import type { HandSel, PlayMode } from '../engine/session';

export type StepKind = 'listen' | 'waitR' | 'waitL' | 'waitBoth' | 'tempo';
export type UnitKind = 'chunk' | 'glue' | 'whole' | 'hard';

export interface Unit {
  kind: UnitKind;
  from: number;
  to: number;
  key: string;
  chunk: number;
  chunkTo: number;
  hands: HandSel;
  steps: StepKind[];
}

export interface UnitProgress {
  step: number;
  streak: number;
  tempo: number;
  learned: boolean;
  bestTempo: number;
  bestAccuracy: number;
  passes: number;
}

export interface LearnConfig {
  passes: number;
  threshold: number;
  startTempo: number;
  tempoStep: number;
  target: number;
}

export type PassEvent = 'next-step' | 'learned' | 'tempo-up' | 'tempo-down' | 'streak' | 'again';

export interface PassOutcome {
  clean: boolean;
  event: PassEvent;
  progress: UnitProgress;
}

export const MIN_TEMPO = 0.4;
const round2 = (v: number) => Math.round(v * 100) / 100;

function handsOf(parts: Set<Part>): HandSel {
  const r = parts.has('R');
  const l = parts.has('L');
  return r && l ? 'both' : l ? 'L' : 'R';
}

export function stepsFor(kind: UnitKind, parts: Set<Part>): StepKind[] {
  const r = parts.has('R');
  const l = parts.has('L');
  if (!r && !l) return ['listen'];
  if (kind === 'hard') return ['waitBoth', 'tempo'];
  if (kind !== 'chunk') return ['tempo'];
  const steps: StepKind[] = ['listen'];
  if (r) steps.push('waitR');
  if (l) steps.push('waitL');
  if (r && l) steps.push('waitBoth');
  steps.push('tempo');
  return steps;
}

export function makeUnit(song: Song, kind: UnitKind, from: number, to: number, chunk = -1, chunkTo = chunk): Unit {
  const parts = partsIn(song, song.measures[from], song.measures[to]);
  return { kind, from, to, key: `${kind}:${from}-${to}`, chunk, chunkTo, hands: handsOf(parts), steps: stepsFor(kind, parts) };
}

export function buildPlan(song: Song, boundaries: number[]): Unit[] {
  const total = song.measures.length - 1;
  const ranges = chunkRanges(boundaries, total);
  const units: Unit[] = [];
  ranges.forEach(([a, b], i) => {
    units.push(makeUnit(song, 'chunk', a, b, i));
    if (i > 0) units.push(makeUnit(song, 'glue', ranges[i - 1][0], b, i - 1, i));
  });
  if (ranges.length > 2) units.push(makeUnit(song, 'whole', 0, total, 0, ranges.length - 1));
  return units;
}

export function stepPlay(unit: Unit, step: StepKind): { mode: PlayMode; hands: HandSel } {
  switch (step) {
    case 'listen':
      return { mode: 'listen', hands: 'both' };
    case 'waitR':
      return { mode: 'wait', hands: 'R' };
    case 'waitL':
      return { mode: 'wait', hands: 'L' };
    case 'waitBoth':
      return { mode: 'wait', hands: unit.hands };
    case 'tempo':
      return { mode: 'tempo', hands: unit.hands };
  }
}

/** Если начать кусок с места at, пропадёт ли хоть одна нота из тех, что надо сыграть. */
export function skipsNotes(song: Song, unit: Unit, hands: HandSel, at: number): boolean {
  const start = song.measures[unit.from];
  return song.notes.some((n) => n.time >= start - 1e-6 && n.time < at - 1e-6 && (hands === 'both' ? n.part !== 'bg' : n.part === hands));
}

export function stepLabel(unit: Unit, step: StepKind): string {
  switch (step) {
    case 'listen':
      return 'Слушать';
    case 'waitR':
      return 'Правая';
    case 'waitL':
      return 'Левая';
    case 'waitBoth':
      return unit.hands === 'both' ? 'Обе руки' : 'Ожидание';
    case 'tempo':
      return 'В темпе';
  }
}

export function needFor(unit: Unit, step: StepKind, cfg: LearnConfig): number {
  if (step === 'listen') return 1;
  if (step === 'tempo') return unit.kind === 'whole' ? 1 : cfg.passes;
  return Math.min(2, cfg.passes);
}

export function initialTempo(unit: Unit, plan: Unit[], progress: Record<string, UnitProgress>, cfg: LearnConfig): number {
  if (unit.kind === 'chunk' || unit.kind === 'hard') return cfg.startTempo;
  const inner = plan.filter((u) => u !== unit && u.from >= unit.from && u.to <= unit.to && (u.kind === 'chunk' || u.kind === 'glue'));
  const bests = inner.map((u) => progress[u.key]?.bestTempo ?? 0).filter((t) => t > 0);
  if (!bests.length) return cfg.startTempo;
  const drop = unit.kind === 'whole' ? 0.15 : 0.1;
  return round2(Math.max(cfg.startTempo, Math.min(cfg.target, Math.min(...bests) - drop)));
}

export function freshProgress(tempo: number): UnitProgress {
  return { step: 0, streak: 0, tempo, learned: false, bestTempo: 0, bestAccuracy: 0, passes: 0 };
}

function nextStep(unit: Unit, p: UnitProgress, clean: boolean): PassOutcome {
  if (p.step + 1 >= unit.steps.length) return { clean, event: 'learned', progress: { ...p, learned: true, streak: 0 } };
  return { clean, event: 'next-step', progress: { ...p, step: p.step + 1, streak: 0 } };
}

export function evaluatePass(unit: Unit, p: UnitProgress, stats: PassStats | null, cfg: LearnConfig): PassOutcome {
  const step = unit.steps[Math.min(p.step, unit.steps.length - 1)];
  const next: UnitProgress = { ...p, passes: p.passes + 1 };
  if (step === 'listen' || !stats) return nextStep(unit, next, true);
  const clean = stats.accuracy >= cfg.threshold - 1e-9;
  if (step === 'tempo') {
    next.bestAccuracy = Math.max(next.bestAccuracy, stats.accuracy);
    if (clean) {
      next.bestTempo = Math.max(next.bestTempo, p.tempo);
      if (p.tempo < cfg.target - 1e-6) {
        next.tempo = round2(Math.min(cfg.target, p.tempo + cfg.tempoStep));
        next.streak = 0;
        return { clean, event: 'tempo-up', progress: next };
      }
      next.streak = p.streak + 1;
      if (next.streak >= needFor(unit, step, cfg)) return { clean, event: 'learned', progress: { ...next, learned: true } };
      return { clean, event: 'streak', progress: next };
    }
    next.streak = 0;
    if (stats.accuracy < cfg.threshold - 0.15 && p.tempo > MIN_TEMPO + 1e-6) {
      next.tempo = round2(Math.max(MIN_TEMPO, p.tempo - 0.05));
      return { clean, event: 'tempo-down', progress: next };
    }
    return { clean, event: 'again', progress: next };
  }
  if (clean) {
    next.streak = p.streak + 1;
    if (next.streak >= needFor(unit, step, cfg)) return nextStep(unit, next, true);
    return { clean, event: 'streak', progress: next };
  }
  next.streak = 0;
  return { clean, event: 'again', progress: next };
}

export type MeasureStats = Record<number, number>;

export function updateMeasureStats(prev: MeasureStats, stats: PassStats, from: number, to: number): MeasureStats {
  const res: MeasureStats = { ...prev };
  for (let m = from; m < to; m++) {
    const notes = stats.measureNotes[m] ?? 0;
    const errs = stats.measureErrors[m] ?? 0;
    if (!notes && !errs) continue;
    const v = (res[m] ?? 0) * 0.7 + Math.min(1, errs / Math.max(1, notes));
    if (v < 0.02) delete res[m];
    else res[m] = Math.round(v * 1000) / 1000;
  }
  return res;
}

export const HARD_THRESHOLD = 0.4;

export function hardSpots(ms: MeasureStats, total: number, limit = 3): Array<[number, number]> {
  const list = Object.entries(ms)
    .map(([m, v]) => [Number(m), v] as const)
    .filter(([m, v]) => v >= HARD_THRESHOLD && m < total)
    .sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const out: Array<[number, number]> = [];
  for (const [m] of list) {
    if (out.some(([a, b]) => m >= a && m < b)) continue;
    const left = m > 0 ? (ms[m - 1] ?? 0) : 0;
    const right = m + 1 < total ? (ms[m + 1] ?? 0) : 0;
    let range: [number, number] = [m, m + 1];
    if (Math.max(left, right) >= HARD_THRESHOLD) range = right >= left ? [m, m + 2] : [m - 1, m + 1];
    if (out.some(([a, b]) => range[0] < b && range[1] > a)) range = [m, m + 1];
    out.push(range);
    if (out.length >= limit) break;
  }
  return out;
}
