import { describe, expect, it } from 'vitest';
import { findRepeats, type RepeatPlace } from './repeats';
import { A, B, C, D, bass, both, makeSong, type Bar } from './testSong';

const at = (list: RepeatPlace[]) => list.map((p) => `${p.from}-${p.to}${p.exact ? '' : '~'}`);

describe('повторы кусков', () => {
  it('кусок целиком: дальше он виден как будущий повтор, а там как уже бывший', () => {
    const song = makeSong([A, B, A, C]);
    const r = findRepeats(song, [0, 1, 2, 3]);
    expect(at(r[0].all.next)).toEqual(['2-3']);
    expect(at(r[2].all.prev)).toEqual(['0-1']);
    expect(at(r[1].all.prev)).toEqual([]);
    expect(at(r[1].all.next)).toEqual([]);
    expect(r[0].hands).toEqual(['R']);
    expect(r[0].L).toBeNull();
  });

  it('правая рука та же, левая другая: целиком не повтор, по правой руке повтор', () => {
    const song = makeSong([both(A, bass(36)), both(B, bass(38)), both(A, bass(41))]);
    const r = findRepeats(song, [0, 1, 2]);
    expect(at(r[2].all.prev)).toEqual([]);
    expect(at(r[2].R!.prev)).toEqual(['0-1']);
    expect(at(r[2].L!.prev)).toEqual([]);
    expect(r[2].hands).toEqual(['R', 'L']);
  });

  it('другой темп и неточное время всё равно точный повтор', () => {
    const late: Bar = A.map(([m, p]) => [m, p + 0.12]);
    const song = makeSong([A, B, late], (m) => (m === 2 ? 3.1 : 2));
    const r = findRepeats(song, [0, 1, 2]);
    expect(at(r[2].all.prev)).toEqual(['0-1']);
  });

  it('нота чуть раньше тактовой черты относится к своему такту', () => {
    const song = makeSong([A, B, [[60, -0.1], ...A.slice(1)], C]);
    const r = findRepeats(song, [0, 1, 2, 3]);
    expect(at(r[2].all.prev)).toEqual(['0-1']);
  });

  it('почти повтор: отличается один такт из четырёх, он и назван', () => {
    const song = makeSong([A, B, A, C, A, B, A, D]);
    const r = findRepeats(song, [0, 4]);
    expect(at(r[1].all.prev)).toEqual(['0-4~']);
    expect(r[1].all.prev[0].diff.R).toEqual([7]);
    expect(r[1].all.prev[0].diff.L).toEqual([]);
  });

  it('совсем другой материал не считается даже похожим', () => {
    const song = makeSong([A, B, C, D]);
    const r = findRepeats(song, [0, 2]);
    expect(r[0].all.next).toEqual([]);
    expect(r[1].all.prev).toEqual([]);
  });

  it('рука, которая молчит в куске, должна молчать и в повторе', () => {
    const song = makeSong([A, both(A, bass(36)), B]);
    const r = findRepeats(song, [0, 1, 2]);
    expect(r[0].hands).toEqual(['R']);
    expect(at(r[0].all.next)).toEqual([]);
    expect(at(r[0].R!.next)).toEqual(['1-2']);
  });

  it('место может не совпадать с границами кусков', () => {
    const song = makeSong([A, B, C, D, A, B, D]);
    const r = findRepeats(song, [0, 2, 4, 6]);
    expect(at(r[0].all.next)).toEqual(['4-6']);
    expect(at(findRepeats(song, [0, 2, 3, 5])[0].all.next)).toEqual(['4-6']);
  });

  it('повторяющийся рисунок: места не перекрывают кусок и друг друга, сначала по границам кусков', () => {
    const song = makeSong(Array.from({ length: 8 }, () => bass(36)));
    const r = findRepeats(song, [0, 2, 4, 6]);
    expect(at(r[0].all.next)).toEqual(['2-4', '4-6', '6-8']);
    expect(at(r[1].all.prev)).toEqual(['0-2']);
    expect(at(r[1].all.next)).toEqual(['4-6', '6-8']);
  });

  it('пустой кусок без рук ничего не ищет', () => {
    const song = makeSong([A, [], A]);
    const r = findRepeats(song, [0, 1, 2]);
    expect(r[1].hands).toEqual([]);
    expect(r[1].all).toEqual({ prev: [], next: [] });
  });

  it('песня без сетки долей тоже сравнивается', () => {
    const song = { ...makeSong([A, B, A]), beats: [] };
    const r = findRepeats(song, [0, 1, 2]);
    expect(at(r[2].all.prev)).toEqual(['0-1']);
  });
});
