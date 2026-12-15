import { Store } from '../engine/store';
import type { ClickOut } from '../engine/types';

export const CAL_BPM = 96;
export const CAL_LEAD = 4;
export const CAL_COUNT = 16;
const MIN_HITS = 8;

export interface CalibrationState {
  phase: 'idle' | 'lead' | 'run' | 'done';
  beat: number;
  hits: number;
  result: number | null;
  spread: number | null;
}

const median = (sorted: number[]) => {
  const m = sorted.length >> 1;
  return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2;
};

export function measureOffset(clicks: number[], presses: number[], period: number) {
  const window = Math.min(250, period * 0.4);
  const used = new Set<number>();
  const offs: number[] = [];
  for (const p of presses) {
    let best = -1;
    let bestAbs = Infinity;
    clicks.forEach((c, i) => {
      const a = Math.abs(p - c);
      if (a < bestAbs) {
        bestAbs = a;
        best = i;
      }
    });
    if (best < 0 || bestAbs > window || used.has(best)) continue;
    used.add(best);
    offs.push(p - clicks[best]);
  }
  if (offs.length < MIN_HITS) return null;
  offs.sort((a, b) => a - b);
  const offset = median(offs);
  const spread = median(offs.map((o) => Math.abs(o - offset)).sort((a, b) => a - b));
  return { offset, spread, hits: offs.length };
}

export class Calibration {
  readonly state = new Store<CalibrationState>({ phase: 'idle', beat: -1, hits: 0, result: null, spread: null });
  private clicks: number[] = [];
  private presses: number[] = [];
  private next = 0;
  private timer = 0;
  private readonly period = 60000 / CAL_BPM;

  constructor(private readonly out: () => ClickOut) {}

  get active() {
    const p = this.state.get().phase;
    return p === 'lead' || p === 'run';
  }

  start() {
    this.stop();
    const t0 = performance.now() + 350;
    this.clicks = Array.from({ length: CAL_LEAD + CAL_COUNT }, (_, i) => t0 + i * this.period);
    this.presses = [];
    this.next = 0;
    this.state.set({ phase: 'lead', beat: -1, hits: 0, result: null, spread: null });
    this.timer = window.setInterval(this.tick, 15);
    this.tick();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = 0;
    if (this.active) this.state.set({ phase: 'idle', beat: -1 });
  }

  reset() {
    this.stop();
    this.state.set({ phase: 'idle', beat: -1, hits: 0, result: null, spread: null });
  }

  press(wall: number) {
    if (!this.active) return;
    this.presses.push(wall);
    if (wall >= this.clicks[CAL_LEAD] - this.period / 2) this.state.set((s) => ({ hits: Math.min(CAL_COUNT, s.hits + 1) }));
  }

  private tick = () => {
    const now = performance.now();
    const out = this.out();
    while (this.next < this.clicks.length && this.clicks[this.next] < now + 100) {
      out.click(this.clicks[this.next], this.next % 4 === 0);
      this.next++;
    }
    let beat = -1;
    for (let i = 0; i < this.clicks.length && this.clicks[i] <= now; i++) beat = i;
    if (beat !== this.state.get().beat) this.state.set({ beat, phase: beat >= CAL_LEAD ? 'run' : 'lead' });
    if (now > this.clicks[this.clicks.length - 1] + this.period * 0.6) this.finish();
  };

  private finish() {
    clearInterval(this.timer);
    this.timer = 0;
    const r = measureOffset(this.clicks.slice(CAL_LEAD), this.presses, this.period);
    this.state.set({ phase: 'done', beat: -1, result: r ? Math.round(r.offset) : null, spread: r ? Math.round(r.spread) : null });
  }
}
