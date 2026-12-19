import type { Song } from './types';

/** Ближе этого ноты считаются одним аккордом: остановка у них общая. */
const SAME = 0.05;
/** За это время проходит примерно две трети оставшегося пути. */
const WHEEL_MS = 70;
const SETTLE_MS = 80;
const FLING_MS = 325;
/** Медленнее, в пикселях за мс, не ползём: иначе последние пиксели едут целую секунду. */
const MIN_SPEED = 0.04;

/** Где удобно остановиться: начала тактов и нот. Если нота чуть раньше или позже черты такта, остановка на черте. */
export function songStops(song: Song): number[] {
  const times = song.notes
    .filter((n) => n.part !== 'bg')
    .map((n) => n.time)
    .sort((a, b) => a - b);
  const end = times[times.length - 1] ?? song.measures[0];
  const bars = song.measures.slice(0, -1).filter((t) => t <= end + SAME);
  const stops = [...bars];
  let chord = -Infinity;
  for (const t of times) {
    if (t - chord <= SAME) continue;
    chord = t;
    if (Math.abs(nearestStop(bars, t) - t) > SAME) stops.push(t);
  }
  return stops.sort((a, b) => a - b);
}

/** Ближайшая к t остановка. Список по возрастанию и не пустой. */
export function nearestStop(stops: number[], t: number): number {
  let lo = 0;
  let hi = stops.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (stops[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  const next = stops[lo];
  const prev = stops[lo - 1];
  return prev !== undefined && t - prev <= Math.abs(next - t) ? prev : next;
}

/**
 * Прокрутка по времени песни. Палец ведёт ноты один к одному, колесо везёт плавно, после броска они катятся сами
 * и встают ровно на ноту. Всё в секундах песни, кадры и пальцы снаружи.
 */
export class Roll {
  at: number;
  goal: number;
  private tau = SETTLE_MS;

  /** at может быть и за краем, например во время отсчёта перед первой нотой: ноты поедут оттуда без скачка. */
  constructor(
    private readonly stops: number[],
    private readonly start: number,
  ) {
    this.at = start;
    this.goal = this.clamp(start);
  }

  private clamp(t: number) {
    return Math.max(this.stops[0], Math.min(this.stops[this.stops.length - 1], t));
  }

  private near(t: number, reach: number) {
    const s = nearestStop(this.stops, t);
    return Math.abs(s - t) <= reach ? s : t;
  }

  /** Сразу туда: ноты под пальцем. */
  place(t: number) {
    const low = Math.min(this.start, this.stops[0]);
    const high = Math.max(this.start, this.stops[this.stops.length - 1]);
    this.at = this.goal = Math.max(low, Math.min(high, t));
  }

  /** Ехать к t плавно. */
  aim(t: number, tau = WHEEL_MS) {
    this.goal = this.clamp(t);
    this.tau = tau;
  }

  /** Встать на ноту рядом, если до неё не дальше reach. */
  settle(reach: number) {
    this.aim(this.near(this.goal, reach), SETTLE_MS);
  }

  /** Отпустили на ходу, v секунд песни в миллисекунду: катимся дальше сами. */
  fling(v: number, reach: number) {
    this.goal = this.near(this.clamp(this.at + v * FLING_MS), reach);
    // Начальная скорость та же, с какой вёл палец, даже если до края песни недалеко.
    this.tau = Math.max(SETTLE_MS, Math.min(FLING_MS, Math.abs((this.goal - this.at) / v)));
  }

  /** Прошло ms, в одном пикселе px секунд песни. true, пока едем. */
  step(ms: number, px: number): boolean {
    const left = this.goal - this.at;
    const way = Math.max(Math.abs(left) * (1 - Math.exp(-ms / this.tau)), MIN_SPEED * px * ms);
    this.at = way >= Math.abs(left) ? this.goal : this.at + Math.sign(left) * way;
    return this.at !== this.goal;
  }
}
