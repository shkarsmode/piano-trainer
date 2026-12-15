import { describe, expect, it } from 'vitest';
import { autoChunks, chunkIndexAt, chunkRanges, mergeWithNext, moveBoundary, pickSize, splitChunk, toggleBoundary } from './chunks';
import type { Note, Song } from './types';

function song(measures: number, opts: { pickup?: boolean; notesPer?: (m: number) => number; beat?: number } = {}): Song {
  const beat = opts.beat ?? 0.5;
  const len = beat * 4;
  const starts: number[] = [];
  let t = 0;
  for (let m = 0; m <= measures; m++) {
    starts.push(t);
    t += opts.pickup && m === 0 ? beat : len;
  }
  const notes: Note[] = [];
  let id = 1;
  for (let m = 0; m < measures; m++) {
    const k = opts.notesPer ? opts.notesPer(m) : 4;
    for (let i = 0; i < k; i++) {
      const time = starts[m] + ((starts[m + 1] - starts[m]) * i) / k;
      notes.push({ id: id++, midi: 60 + i, time, dur: 0.2, vel: 0.7, part: 'R', measure: m });
    }
  }
  return {
    id: 't',
    title: 't',
    composer: '',
    level: 'easy',
    builtin: true,
    bpm: 120,
    meter: [4, 4],
    notes,
    measures: starts,
    pickup: !!opts.pickup,
    beats: [],
    pedal: [],
    duration: t,
    hasFingers: false,
  };
}

describe('autoChunks', () => {
  it('простая мелодия: куски по 4 такта', () => {
    const s = song(16);
    expect(pickSize(s)).toBe(4);
    expect(autoChunks(s)).toEqual([0, 4, 8, 12]);
  });

  it('густая фактура: куски мельче', () => {
    const s = song(12, { notesPer: () => 12 });
    expect(pickSize(s)).toBe(2);
    expect(autoChunks(s)).toEqual([0, 2, 4, 6, 8, 10]);
  });

  it('заданный размер куска', () => {
    expect(autoChunks(song(12), 3)).toEqual([0, 3, 6, 9]);
  });

  it('затакт входит в первый кусок', () => {
    expect(autoChunks(song(9, { pickup: true }), 4)).toEqual([0, 5]);
  });

  it('короткий хвост приклеивается к предыдущему куску', () => {
    expect(autoChunks(song(13), 4)).toEqual([0, 4, 8]);
    expect(autoChunks(song(14), 4)).toEqual([0, 4, 8, 12]);
  });

  it('куски без нот пользователя сливаются с соседями', () => {
    const s = song(12, { notesPer: (m) => (m >= 4 && m < 8 ? 0 : 4) });
    expect(autoChunks(s, 4)).toEqual([0, 8]);
    const lead = song(12, { notesPer: (m) => (m < 4 ? 0 : 4) });
    expect(autoChunks(lead, 4)).toEqual([0, 8]);
  });
});

describe('правка кусков', () => {
  const total = 16;
  it('границы ставятся и снимаются', () => {
    expect(toggleBoundary([0, 4, 8, 12], 6, total)).toEqual([0, 4, 6, 8, 12]);
    expect(toggleBoundary([0, 4, 8, 12], 8, total)).toEqual([0, 4, 12]);
    expect(toggleBoundary([0, 4], 0, total)).toEqual([0, 4]);
  });

  it('граница двигается, но не налезает на соседей', () => {
    expect(moveBoundary([0, 4, 8], 1, 1, total)).toEqual([0, 5, 8]);
    expect(moveBoundary([0, 4, 8], 1, 9, total)).toEqual([0, 7, 8]);
    expect(moveBoundary([0, 4, 8], 2, -9, total)).toEqual([0, 4, 5]);
    expect(moveBoundary([0, 4, 8], 0, 1, total)).toEqual([0, 4, 8]);
  });

  it('слияние и деление', () => {
    expect(mergeWithNext([0, 4, 8, 12], 1)).toEqual([0, 4, 12]);
    expect(splitChunk([0, 4, 8, 12], 1, total)).toEqual([0, 4, 6, 8, 12]);
    expect(splitChunk([0, 4, 8, 12], 3, total, 13)).toEqual([0, 4, 8, 12, 13]);
    expect(splitChunk([0, 1], 0, 2)).toEqual([0, 1]);
  });

  it('диапазоны и поиск куска по такту', () => {
    expect(chunkRanges([0, 4, 8], 10)).toEqual([
      [0, 4],
      [4, 8],
      [8, 10],
    ]);
    expect(chunkIndexAt([0, 4, 8], 0)).toBe(0);
    expect(chunkIndexAt([0, 4, 8], 7)).toBe(1);
    expect(chunkIndexAt([0, 4, 8], 9)).toBe(2);
  });
});
