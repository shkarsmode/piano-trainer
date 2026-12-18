import { describe, expect, it } from 'vitest';
import { chunkRanges } from '../core/chunks';
import { findRepeats } from '../core/repeats';
import { A, B, C, D, bass, both, makeSong, type Bar } from '../core/testSong';
import { learnedOriginal, repeatMarks, repeatRows, repeatShort, rowText } from './repeatText';

function rows(bars: Bar[], boundaries: number[], learned: number[] = []) {
  const song = makeSong(bars);
  const ranges = chunkRanges(boundaries, bars.length);
  const ctx = { song, ranges, learned: (i: number) => learned.includes(i) };
  return findRepeats(song, boundaries).map((r) => repeatRows(r, ctx).map(rowText));
}

describe('подсказка о повторах', () => {
  it('новый кусок говорит, где повторится, а повтор говорит, откуда он', () => {
    const r = rows([A, B, A, C], [0, 1, 2, 3]);
    expect(r[0]).toEqual(['Новая мелодия', 'Повторится ещё раз: кусок 3']);
    expect(r[1]).toEqual(['Новая мелодия']);
    expect(r[2]).toEqual(['Повтор куска 1']);
  });

  it('если оригинал выучен, так и сказано', () => {
    const r = rows([A, B, A, C], [0, 1, 2, 3], [0]);
    expect(r[2]).toEqual(['Повтор куска 1 · уже выучено']);
  });

  it('руки по отдельности: правая как раньше, левая новая', () => {
    const r = rows([both(A, bass(36)), both(B, bass(38)), both(A, bass(41))], [0, 1, 2]);
    expect(r[2]).toEqual(['Правая рука как в куске 1', 'Левая рука новая']);
    expect(r[0]).toEqual(['Новая мелодия', 'Правая рука повторится ещё раз: кусок 3']);
  });

  it('будущий повтор одной руки пишется в её же строке', () => {
    const r = rows([both(A, bass(36)), both(B, bass(36)), both(B, bass(38))], [0, 1, 2]);
    expect(r[1]).toEqual(['Правая рука новая, повторится ещё раз: кусок 3', 'Левая рука как в куске 1']);
  });

  it('почти повтор называет такт с отличием', () => {
    const r = rows([A, B, A, C, A, B, A, D], [0, 4]);
    expect(r[1]).toEqual(['Почти как кусок 1: другой такт 8']);
    expect(r[0]).toEqual(['Новая мелодия', 'Повторится с отличиями: кусок 2']);
  });

  it('у двух рук сказано, какая та же, а какая другая', () => {
    const B2: Bar = [[67, 0], [65, 1], [64, 2], [60, 3]];
    const r = rows([both(A, bass(36)), both(B, bass(38)), both(A, bass(36)), both(B2, bass(38))], [0, 2]);
    expect(r[1]).toEqual(['Почти как кусок 1: левая рука та же, правая другая в такте 4']);
  });

  it('место не по границам кусков называется тактами', () => {
    const r = rows([A, B, C, D, A, B, D], [0, 2, 3, 5]);
    expect(r[0]).toEqual(['Новая мелодия', 'Повторится ещё раз: такты 5-6']);
  });

  it('кусок с затактом называется куском, сам затакт не мешает повтору', () => {
    const song = { ...makeSong([[[64, 3]], A, B, A, B]), pickup: true };
    const ranges = chunkRanges([0, 3], 5);
    const r = findRepeats(song, [0, 3]).map((x) => repeatRows(x, { song, ranges, learned: () => false }).map(rowText));
    expect(r[0]).toEqual(['Новая мелодия', 'Повторится ещё раз: кусок 2']);
    expect(r[1]).toEqual(['Повтор куска 1']);
  });

  it('короткая фраза для плашки', () => {
    const short = (bars: Bar[], boundaries: number[]) => {
      const song = makeSong(bars);
      const ctx = { song, ranges: chunkRanges(boundaries, bars.length), learned: () => false };
      return findRepeats(song, boundaries).map((x) => repeatShort(x, ctx));
    };
    expect(short([A, B, A], [0, 1, 2])).toEqual(['новая мелодия', 'новая мелодия', 'повтор куска 1']);
    expect(short([A, B, A, C, A, B, A, D], [0, 4])[1]).toBe('почти как кусок 1');
    expect(short([both(A, bass(36)), both(B, bass(38)), both(A, bass(41))], [0, 1, 2])[2]).toBe('правая как в куске 1');
    expect(short([both(A, bass(36)), both(B, bass(38)), both(A, bass(38))], [0, 1, 2])[2]).toBe('правая как в куске 1, левая как в куске 2');
    expect(short([A, [], B], [0, 1, 2])[1]).toBe('');
  });

  it('длинный список сокращается', () => {
    const r = rows(Array.from({ length: 8 }, () => A), [0, 1, 2, 3, 4, 5, 6, 7]);
    expect(r[0]).toEqual(['Новая мелодия', 'Повторится ещё 7 раз: куски 2, 3, 4, 5 и ещё 3']);
    expect(r[7][0]).toBe('Повтор кусков 1, 2, 3, 4 и ещё 3');
  });

  it('выученный оригинал находится только у точного повтора обеих рук', () => {
    const song = makeSong([A, B, A, C]);
    const boundaries = [0, 1, 2, 3];
    const ranges = chunkRanges(boundaries, 4);
    const reps = findRepeats(song, boundaries);
    expect(learnedOriginal(reps[2], { song, ranges, learned: (i) => i === 0 })?.from).toBe(0);
    expect(learnedOriginal(reps[2], { song, ranges, learned: () => false })).toBeNull();
  });

  it('отрезки под полосой: обе руки там, где кусок целиком, и одна там, где только она', () => {
    const song = makeSong([both(A, bass(36)), both(B, bass(36)), both(A, bass(36))]);
    const reps = findRepeats(song, [0, 1, 2]);
    const marks = repeatMarks(reps[0]).map((m) => `${m.hand}${m.from}`);
    expect(marks).toEqual(['R2', 'L2', 'L1']);
    expect(repeatMarks(null)).toEqual([]);
  });
});
