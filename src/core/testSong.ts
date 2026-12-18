/** Песни из тактов для тестов. */
import type { Beat, Note, Part, Song } from './types';

/** Такт: ноты как [высота, доля 0..4, рука]. */
export type Bar = Array<[number, number, Part?]>;

export function makeSong(bars: Bar[], barSec: (m: number) => number = () => 2): Song {
  const measures = [0];
  bars.forEach((_, m) => measures.push(measures[m] + barSec(m)));
  const beats: Beat[] = [];
  const notes: Note[] = [];
  bars.forEach((bar, m) => {
    const len = measures[m + 1] - measures[m];
    for (let b = 0; b < 4; b++) beats.push({ time: measures[m] + (b * len) / 4, downbeat: b === 0 });
    for (const [midi, pos, part = 'R'] of bar) {
      notes.push({ id: notes.length + 1, midi, time: measures[m] + (pos * len) / 4, dur: 0.3, vel: 0.7, part, measure: m });
    }
  });
  notes.sort((a, b) => a.time - b.time);
  return {
    id: 't',
    title: 't',
    composer: '',
    level: 'easy',
    builtin: true,
    bpm: 120,
    meter: [4, 4],
    notes,
    measures,
    pickup: false,
    beats,
    pedal: [],
    duration: measures[measures.length - 1],
    hasFingers: false,
  };
}

export const A: Bar = [[60, 0], [62, 1], [64, 2], [65, 3]];
export const B: Bar = [[67, 0], [65, 1], [64, 2], [62, 3]];
export const C: Bar = [[72, 0], [71, 2]];
export const D: Bar = [[69, 0], [67, 1], [65, 2]];
export const bass = (midi: number): Bar => [[midi, 0, 'L'], [midi + 7, 2, 'L']];
export const both = (r: Bar, l: Bar): Bar => [...r, ...l];
