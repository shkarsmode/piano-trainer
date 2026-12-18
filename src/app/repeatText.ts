import { bodyStart, type ChunkRepeats, type Places, type RepeatPlace } from '../core/repeats';
import { measureLabel, type Hand, type Song } from '../core/types';
import { plural } from './format';

/** Строка подсказки о повторах на карточке куска. */
export interface RepeatRow {
  icon: 'loop' | 'new' | 'next';
  /** Рука, к которой относится строка. Без руки строка про весь кусок. */
  hand?: Hand;
  /** Текст без названия руки: его рисует интерфейс своим цветом. */
  text: string;
}

/** Отрезок под полосой кусков: где ещё звучит рука из текущего куска. */
export interface RepeatMark {
  from: number;
  to: number;
  hand: Hand;
  exact: boolean;
}

export interface RepeatContext {
  song: Song;
  ranges: Array<[number, number]>;
  learned: (chunk: number) => boolean;
}

export const HAND_NAME: Record<Hand, string> = { R: 'Правая рука', L: 'Левая рука' };

type Case = 'nom' | 'gen' | 'prep';
const CHUNK: Record<Case, [string, string]> = { nom: ['кусок', 'куски'], gen: ['куска', 'кусков'], prep: ['куске', 'кусках'] };
const BAR: Record<Case, [string, string]> = { nom: ['такт', 'такты'], gen: ['такта', 'тактов'], prep: ['такте', 'тактах'] };
const LIST_MAX = 5;

export const rowText = (r: RepeatRow) => (r.hand ? `${HAND_NAME[r.hand]} ${r.text}` : r.text);

function joinRu(items: string[]): string {
  if (items.length <= 1) return items[0] ?? '';
  return `${items.slice(0, -1).join(', ')} и ${items[items.length - 1]}`;
}

const times = (n: number) => (n === 1 ? 'ещё раз' : `ещё ${n} ${plural(n, 'раз', 'раза', 'раз')}`);

function chunkOf(p: RepeatPlace, ctx: RepeatContext): number {
  return ctx.ranges.findIndex(([a, b]) => bodyStart(ctx.song, a, b) === p.from && b === p.to);
}

function barsLabel(p: RepeatPlace, ctx: RepeatContext): string {
  const a = measureLabel(ctx.song, p.from);
  const b = measureLabel(ctx.song, p.to - 1);
  return a === b ? String(a) : `${a}-${b}`;
}

/** «куски 7 и 13», «такты 9-12», «куски 6, 8, 14, 16 и ещё 2». */
function placesText(places: RepeatPlace[], ctx: RepeatContext, c: Case): string {
  const shown = places.length > LIST_MAX ? places.slice(0, LIST_MAX - 1) : places;
  const rest = places.length - shown.length;
  const chunks: string[] = [];
  const bars: string[] = [];
  for (const p of shown) {
    const i = chunkOf(p, ctx);
    if (i >= 0) chunks.push(String(i + 1));
    else bars.push(barsLabel(p, ctx));
  }
  const join = (items: string[]) => (rest ? items.join(', ') : joinRu(items));
  const parts: string[] = [];
  if (chunks.length) parts.push(`${CHUNK[c][chunks.length > 1 ? 1 : 0]} ${join(chunks)}`);
  if (bars.length) parts.push(`${BAR[c][bars.length > 1 || bars[0].includes('-') ? 1 : 0]} ${join(bars)}`);
  return parts.join(', ') + (rest ? ` и ещё ${rest}` : '');
}

function diffText(p: RepeatPlace, ctx: RepeatContext, twoHands: boolean): string {
  const bars = [...new Set([...p.diff.R, ...p.diff.L])].sort((x, y) => x - y);
  const labels = bars.map((m) => String(measureLabel(ctx.song, m)));
  const where = bars.length === 1 ? `в такте ${labels[0]}` : bars.length <= 3 ? `в тактах ${joinRu(labels)}` : `в ${bars.length} тактах`;
  if (twoHands && p.diff.R.length && !p.diff.L.length) return `левая рука та же, правая другая ${where}`;
  if (twoHands && p.diff.L.length && !p.diff.R.length) return `правая рука та же, левая другая ${where}`;
  return bars.length === 1 ? `другой такт ${labels[0]}` : `отличия ${where}`;
}

function placeLearned(p: RepeatPlace, ctx: RepeatContext): boolean {
  let any = false;
  for (let i = 0; i < ctx.ranges.length; i++) {
    const [a, b] = ctx.ranges[i];
    if (b <= p.from || a >= p.to) continue;
    if (!ctx.learned(i)) return false;
    any = true;
  }
  return any;
}

/** Самое раннее место, где обе руки звучат точно так же и которое уже выучено. */
export function learnedOriginal(rep: ChunkRepeats, ctx: RepeatContext): RepeatPlace | null {
  return rep.all.prev.find((p) => p.exact && placeLearned(p, ctx)) ?? null;
}

function pastAll(places: RepeatPlace[], rep: ChunkRepeats, ctx: RepeatContext): string {
  const exact = places.filter((p) => p.exact);
  if (exact.length) return `Повтор ${placesText(exact, ctx, 'gen')}${learnedOriginal(rep, ctx) ? ' · уже выучено' : ''}`;
  const p = places[0];
  return `Почти как ${placesText([p], ctx, 'nom')}: ${diffText(p, ctx, rep.hands.length === 2)}`;
}

function pastHand(places: RepeatPlace[], ctx: RepeatContext): string {
  const exact = places.filter((p) => p.exact);
  if (exact.length) return `как в ${placesText(exact, ctx, 'prep')}`;
  const p = places[0];
  return `почти как в ${placesText([p], ctx, 'prep')} (${diffText(p, ctx, false)})`;
}

function future(places: RepeatPlace[], ctx: RepeatContext): string {
  const exact = places.filter((p) => p.exact);
  const almost = places.filter((p) => !p.exact);
  const parts: string[] = [];
  if (exact.length) parts.push(`повторится ${times(exact.length)}: ${placesText(exact, ctx, 'nom')}`);
  if (almost.length) parts.push(`${exact.length ? '' : 'повторится '}с отличиями: ${placesText(almost, ctx, 'nom')}`);
  return parts.join('; ');
}

const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Подсказка для карточки куска: было ли это раньше и будет ли дальше.
 * Если обе руки повторяют одно место, говорим про весь кусок, иначе про каждую руку.
 */
export function repeatRows(rep: ChunkRepeats, ctx: RepeatContext): RepeatRow[] {
  if (!rep.hands.length) return [];
  const rows: RepeatRow[] = [];
  const hands = rep.hands.map((h) => ({ h, prev: rep[h]?.prev ?? [], next: rep[h]?.next ?? [] }));
  const perHand = !rep.all.prev.length && hands.some((x) => x.prev.length > 0);
  const next = rep.all.next;

  if (rep.all.prev.length) rows.push({ icon: 'loop', text: pastAll(rep.all.prev, rep, ctx) });
  else if (!perHand) rows.push({ icon: 'new', text: 'Новая мелодия' });
  else {
    for (const x of hands) {
      let text = x.prev.length ? pastHand(x.prev, ctx) : 'новая';
      if (!next.length && x.next.length) text += `, ${future(x.next, ctx)}`;
      rows.push({ icon: x.prev.length ? 'loop' : 'new', hand: x.h, text });
    }
  }

  if (next.length) rows.push({ icon: 'next', text: capital(future(next, ctx)) });
  else if (!perHand) for (const x of hands) if (x.next.length) rows.push({ icon: 'next', hand: x.h, text: future(x.next, ctx) });
  return rows;
}

/** Одна короткая фраза о том, было ли это раньше: для плашки и списка кусков. */
export function repeatShort(rep: ChunkRepeats, ctx: RepeatContext): string {
  if (!rep.hands.length) return '';
  const first = (p: Places) => p.prev.find((x) => x.exact) ?? p.prev[0];
  const all = first(rep.all);
  if (all) return all.exact ? `повтор ${placesText([all], ctx, 'gen')}` : `почти как ${placesText([all], ctx, 'nom')}`;
  const parts = rep.hands.flatMap((h) => {
    const p = rep[h] && first(rep[h]);
    return p ? [`${h === 'R' ? 'правая' : 'левая'} ${p.exact ? 'как' : 'почти как'} в ${placesText([p], ctx, 'prep')}`] : [];
  });
  return parts.join(', ') || 'новая мелодия';
}

/** Отрезки для полосы: места, где звучит кусок целиком, и места, где только одна рука. */
export function repeatMarks(rep: ChunkRepeats | null): RepeatMark[] {
  if (!rep) return [];
  const marks: RepeatMark[] = [];
  const seen = new Set<string>();
  const add = (p: RepeatPlace, hand: Hand) => {
    const key = `${hand}${p.from}`;
    if (seen.has(key)) return;
    seen.add(key);
    marks.push({ from: p.from, to: p.to, hand, exact: p.exact });
  };
  for (const p of [...rep.all.prev, ...rep.all.next]) for (const h of rep.hands) add(p, h);
  for (const h of rep.hands) for (const p of [...(rep[h]?.prev ?? []), ...(rep[h]?.next ?? [])]) add(p, h);
  return marks;
}
