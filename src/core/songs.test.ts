import { beforeAll, describe, expect, it } from 'vitest';
import { compileSong, type SongDef } from './notation';
import type { Song } from './types';

const modules = import.meta.glob<{ default: SongDef }>('../data/songs/*.ts', { eager: true });
const defs = Object.entries(modules)
  .filter(([path]) => !path.endsWith('/index.ts'))
  .map(([, mod]) => mod.default);

describe('встроенные песни', () => {
  it('есть хотя бы одна песня', () => {
    expect(defs.length).toBeGreaterThan(0);
  });

  for (const def of defs) {
    describe(def.id, () => {
      let song: Song;
      beforeAll(() => {
        song = compileSong(def);
      });

      it('компилируется, такты сходятся', () => {
        expect(song.notes.length).toBeGreaterThan(8);
        expect(song.measures.length - 1).toBeGreaterThanOrEqual(4);
      });

      it('ноты в диапазоне пианино и с положительной длительностью', () => {
        for (const n of song.notes) {
          expect(n.midi).toBeGreaterThanOrEqual(21);
          expect(n.midi).toBeLessThanOrEqual(108);
          expect(n.dur).toBeGreaterThan(0);
        }
      });

      it('уровень соответствует фактуре', () => {
        const right = song.notes.filter((n) => n.part === 'R');
        const left = song.notes.filter((n) => n.part === 'L');
        expect(right.length).toBeGreaterThan(0);
        if (def.level === 'easy') expect(left.length).toBe(0);
        else expect(left.length).toBeGreaterThan(0);
      });

      it('нет одинаковых нот одной руки в один момент', () => {
        const seen = new Set<string>();
        for (const n of song.notes) {
          const key = `${n.part}:${n.midi}:${n.time.toFixed(4)}`;
          expect(seen.has(key), `${key} повторяется`).toBe(false);
          seen.add(key);
        }
      });

      it('у песни есть источник', () => {
        expect(def.source && def.source.length > 3).toBe(true);
      });
    });
  }
});
