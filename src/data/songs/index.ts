import { compileSong, type SongDef } from '../../core/notation';
import type { Song } from '../../core/types';

const modules = import.meta.glob<{ default: SongDef }>('./*.ts', { eager: true });

const ORDER = [
  'ode-to-joy',
  'mountain-king',
  'swan-lake',
  'fur-elise',
  'gymnopedie-1',
  'habanera',
  'valkyries',
  'moonlight',
  'toccata',
  'turkish-march',
];

const rank = (id: string) => {
  const i = ORDER.indexOf(id);
  return i < 0 ? ORDER.length : i;
};

export const builtinDefs: SongDef[] = Object.entries(modules)
  .filter(([path, mod]) => !path.endsWith('/index.ts') && mod.default)
  .map(([, mod]) => mod.default)
  .sort((a, b) => rank(a.id) - rank(b.id));

let cache: Song[] | null = null;

export function builtinSongs(): Song[] {
  if (cache) return cache;
  cache = [];
  for (const def of builtinDefs) {
    try {
      cache.push(compileSong(def, true));
    } catch (e) {
      console.error(e);
    }
  }
  return cache;
}
