import { Midi } from '@tonejs/midi';
import { measureAt, type Beat, type Level, type Note, type Part, type PedalSpan, type Song } from './types';

export type TrackRole = 'R' | 'L' | 'split' | 'bg' | 'off';

export interface TrackInfo {
  index: number;
  name: string;
  instrument: string;
  drums: boolean;
  piano: boolean;
  notes: number;
  low: number;
  high: number;
  avg: number;
}

export interface MidiAnalysis {
  midi: Midi;
  fileName: string;
  title: string;
  tracks: TrackInfo[];
  roles: TrackRole[];
  split: number;
  bpm: number;
  meter: [number, number];
  duration: number;
}

const RIGHT_RE = /right|\brh\b|прав|treble|upper|melod|мелод|soprano/i;
const LEFT_RE = /left|\blh\b|лев|bass|бас|lower/i;

export function analyzeMidi(data: ArrayBuffer | Uint8Array, fileName: string): MidiAnalysis {
  const midi = new Midi(data);
  const tracks: TrackInfo[] = midi.tracks.map((t, index) => {
    let low = 127;
    let high = 0;
    let sum = 0;
    for (const n of t.notes) {
      low = Math.min(low, n.midi);
      high = Math.max(high, n.midi);
      sum += n.midi;
    }
    const count = t.notes.length;
    const drums = !!t.instrument?.percussion || t.channel === 9;
    return {
      index,
      name: t.name?.trim() || `Дорожка ${index + 1}`,
      instrument: drums ? 'ударные' : (t.instrument?.name ?? ''),
      drums,
      piano: !drums && (t.instrument?.family === 'piano' || t.instrument?.number === 0),
      notes: count,
      low: count ? low : 0,
      high: count ? high : 0,
      avg: count ? sum / count : 0,
    };
  });
  const ts = midi.header.timeSignatures[0]?.timeSignature;
  const base = fileName.replace(/\.(mid|midi|kar)$/i, '').replace(/[_]+/g, ' ').trim();
  const title = midi.header.name?.trim() && !/^untitled|^track/i.test(midi.header.name.trim()) ? midi.header.name.trim() : base || 'Без названия';
  return {
    midi,
    fileName,
    title,
    tracks,
    roles: suggestRoles(tracks),
    split: 60,
    bpm: Math.round(midi.header.tempos[0]?.bpm ?? 120),
    meter: ts && ts[0] > 0 && ts[1] > 0 ? [ts[0], ts[1]] : [4, 4],
    duration: midi.duration,
  };
}

export function suggestRoles(tracks: TrackInfo[]): TrackRole[] {
  const roles: TrackRole[] = tracks.map((t) => (t.drums || t.notes === 0 ? 'off' : 'bg'));
  const melodic = tracks.filter((t) => !t.drums && t.notes > 0);
  if (!melodic.length) return roles;
  const right = melodic.find((t) => RIGHT_RE.test(t.name));
  const left = melodic.find((t) => LEFT_RE.test(t.name) && t !== right);
  if (right && left) {
    roles[right.index] = 'R';
    roles[left.index] = 'L';
    return roles;
  }
  const pianos = melodic.filter((t) => t.piano);
  const single = pianos.length === 1 ? pianos[0] : melodic.length === 1 ? melodic[0] : null;
  if (single) {
    roles[single.index] = 'split';
    return roles;
  }
  const pool = pianos.length >= 2 ? pianos : melodic;
  const [a, b] = [...pool].sort((x, y) => y.notes - x.notes);
  const [hi, lo] = a.avg >= b.avg ? [a, b] : [b, a];
  roles[hi.index] = 'R';
  roles[lo.index] = 'L';
  return roles;
}

interface MeasureTick {
  tick: number;
  num: number;
  den: number;
}

function measureGrid(midi: Midi, endTick: number): MeasureTick[] {
  const ppq = midi.header.ppq;
  const ts = [...midi.header.timeSignatures]
    .filter((t) => t.timeSignature[0] > 0 && t.timeSignature[1] > 0)
    .sort((a, b) => a.ticks - b.ticks)
    .map((t) => ({ ticks: t.ticks, num: t.timeSignature[0], den: t.timeSignature[1] }));
  if (!ts.length || ts[0].ticks > 0) ts.unshift({ ticks: 0, num: 4, den: 4 });
  const out: MeasureTick[] = [];
  let tick = 0;
  let i = 0;
  while ((tick < endTick || !out.length) && out.length < 3000) {
    while (i + 1 < ts.length && ts[i + 1].ticks <= tick) i++;
    const { num, den } = ts[i];
    out.push({ tick, num, den });
    let next = tick + Math.max(1, Math.round((ppq * 4 * num) / den));
    if (i + 1 < ts.length && ts[i + 1].ticks > tick && ts[i + 1].ticks < next) next = ts[i + 1].ticks;
    tick = next;
  }
  out.push({ tick, num: 0, den: 0 });
  return out;
}

export function estimateLevel(notes: Array<{ part: Part; time: number }>, duration: number): Level {
  const user = notes.filter((n) => n.part !== 'bg');
  const hands = new Set(user.map((n) => n.part)).size;
  const nps = user.length / Math.max(1, duration);
  if (hands < 2 && nps < 2.5) return 'easy';
  if (nps < 4.5) return 'medium';
  return 'hard';
}

export interface BuildMeta {
  id: string;
  title: string;
  composer?: string;
  level?: Level;
}

export function buildSong(a: MidiAnalysis, roles: TrackRole[], split: number, meta: BuildMeta): Song {
  const { midi } = a;
  const header = midi.header;
  const raw: Array<{ midi: number; tick: number; endTick: number; vel: number; part: Part }> = [];
  midi.tracks.forEach((t, i) => {
    const role = roles[i] ?? 'off';
    if (role === 'off') return;
    for (const n of t.notes) {
      const part: Part = role === 'split' ? (n.midi >= split ? 'R' : 'L') : role;
      raw.push({ midi: n.midi, tick: n.ticks, endTick: n.ticks + Math.max(1, n.durationTicks), vel: n.velocity, part });
    }
  });
  if (!raw.some((n) => n.part !== 'bg')) throw new Error('Не выбрано ни одной дорожки для рук');
  raw.sort((x, y) => x.tick - y.tick || x.midi - y.midi);

  let lastTick = 0;
  let lastStart = 0;
  for (const n of raw) {
    lastTick = Math.max(lastTick, n.endTick);
    lastStart = Math.max(lastStart, n.tick);
  }
  const grid = measureGrid(midi, lastTick);
  const firstTick = raw[0].tick;
  let k = 0;
  while (k + 1 < grid.length - 1 && grid[k + 1].tick <= firstTick) k++;
  let e = k + 1;
  while (e < grid.length - 1 && grid[e].tick <= Math.max(lastStart, lastTick - header.ppq / 4)) e++;
  const used = grid.slice(k, e + 1);
  const t0 = header.ticksToSeconds(used[0].tick);
  const sec = (tick: number) => header.ticksToSeconds(tick) - t0;
  const measures = used.map((m) => sec(m.tick));
  const startTick = used[0].tick;
  const endTick = used[used.length - 1].tick;

  const beats: Beat[] = [];
  for (let m = 0; m + 1 < used.length; m++) {
    const { tick, num, den } = used[m];
    const compound = den === 8 && num % 3 === 0 && num > 3;
    const step = ((header.ppq * 4) / den) * (compound ? 3 : 1);
    for (let b = tick, j = 0; b < used[m + 1].tick - 1; b += step, j++) beats.push({ time: sec(b), downbeat: j === 0 });
  }

  const kept = raw.filter((n) => n.tick >= startTick && n.tick < endTick);
  const byKey = new Map<string, (typeof kept)[number]>();
  const deduped: typeof kept = [];
  for (const n of kept) {
    const key = `${n.part}:${n.midi}`;
    const prev = byKey.get(key);
    if (prev && n.tick - prev.tick < header.ppq / 32) continue;
    if (prev && prev.endTick > n.tick) prev.endTick = n.tick;
    byKey.set(key, n);
    deduped.push(n);
  }

  const song: Song = {
    id: meta.id,
    title: meta.title.trim() || a.title,
    composer: meta.composer?.trim() ?? '',
    level: 'medium',
    builtin: false,
    bpm: a.bpm,
    meter: [used[0].num, used[0].den],
    notes: [],
    measures,
    pickup: false,
    beats,
    pedal: [],
    duration: measures[measures.length - 1],
    hasFingers: false,
    source: `Файл ${a.fileName}`,
  };
  song.notes = deduped.map(
    (n, i): Note => ({
      id: i + 1,
      midi: n.midi,
      time: sec(n.tick),
      dur: Math.max(0.04, sec(Math.min(n.endTick, endTick)) - sec(n.tick)),
      vel: Math.max(0.15, Math.min(1, n.vel)),
      part: n.part,
      measure: 0,
    }),
  );
  for (const n of song.notes) n.measure = measureAt(song, n.time);
  song.pedal = pedalSpans(midi, roles, sec, startTick, endTick);
  song.level = meta.level ?? estimateLevel(song.notes, song.duration);
  return song;
}

function pedalSpans(midi: Midi, roles: TrackRole[], sec: (tick: number) => number, startTick: number, endTick: number): PedalSpan[] {
  const events: Array<{ tick: number; down: boolean }> = [];
  midi.tracks.forEach((t, i) => {
    if ((roles[i] ?? 'off') === 'off') return;
    for (const cc of t.controlChanges[64] ?? []) events.push({ tick: cc.ticks, down: cc.value >= 0.5 });
  });
  events.sort((a, b) => a.tick - b.tick);
  const spans: PedalSpan[] = [];
  let down: number | null = null;
  for (const ev of events) {
    if (ev.down && down === null) down = Math.max(ev.tick, startTick);
    else if (!ev.down && down !== null) {
      const end = Math.min(ev.tick, endTick);
      if (end > down) spans.push({ start: sec(down), end: sec(end) });
      down = null;
    }
  }
  if (down !== null && endTick > down) spans.push({ start: sec(down), end: sec(endTick) });
  return spans;
}
