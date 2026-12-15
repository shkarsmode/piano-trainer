import { pitchLabel } from './music';
import type { Part, Song } from './types';
import { measureLabel } from './types';

const SYMBOLS: Array<[number, string]> = [
  [4, '1'],
  [3, '2.'],
  [2, '2'],
  [1.5, '4.'],
  [1, '4'],
  [0.75, '8.'],
  [2 / 3, '4t'],
  [0.5, '8'],
  [0.375, '16.'],
  [1 / 3, '8t'],
  [0.25, '16'],
  [1 / 6, '16t'],
  [0.125, '32'],
  [0.0625, '64'],
];

function durSymbol(q: number) {
  for (const [v, s] of SYMBOLS) if (Math.abs(v - q) < 0.01) return s;
  return q.toFixed(2);
}

export function describeSong(song: Song, parts: Part[] = ['R', 'L', 'bg']): string {
  const lines: string[] = [];
  const qpm = (song.meter[0] * 4) / song.meter[1];
  const spqAt = (m: number) => {
    const i = song.pickup && m === 0 && song.measures.length > 2 ? 1 : m;
    return (song.measures[i + 1] - song.measures[i]) / qpm;
  };
  lines.push(`${song.title} (${song.id}), ${song.meter.join('/')}, ${song.bpm} четв./мин, тактов: ${song.measures.length - 1}`);
  for (let m = 0; m < song.measures.length - 1; m++) {
    const start = song.pickup && m === 0 ? song.measures[1] - qpm * spqAt(0) : song.measures[m];
    const spq = spqAt(m);
    lines.push(`такт ${measureLabel(song, m)}`);
    for (const part of parts) {
      const ns = song.notes.filter((n) => n.measure === m && n.part === part);
      if (!ns.length) continue;
      const groups = new Map<string, string[]>();
      for (const n of ns) {
        const at = ((n.time - start) / spq).toFixed(2);
        const label = `${pitchLabel(n.midi, n.flat)}(${durSymbol(n.dur / spq)})${n.finger ? '@' + n.finger : ''}`;
        groups.set(at, [...(groups.get(at) ?? []), label]);
      }
      const body = [...groups.entries()].map(([at, ls]) => `${at}:${ls.length > 1 ? '[' + ls.join(' ') + ']' : ls[0]}`);
      lines.push(`  ${part}: ${body.join('  ')}`);
    }
  }
  return lines.join('\n');
}
