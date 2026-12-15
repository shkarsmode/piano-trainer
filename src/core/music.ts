export const A0 = 21;
export const C8 = 108;

const LATIN = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const LATIN_FLAT = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const SOLFEGE = ['До', 'До♯', 'Ре', 'Ре♯', 'Ми', 'Фа', 'Фа♯', 'Соль', 'Соль♯', 'Ля', 'Ля♯', 'Си'];
const SOLFEGE_FLAT = ['До', 'Ре♭', 'Ре', 'Ми♭', 'Ми', 'Фа', 'Соль♭', 'Соль', 'Ля♭', 'Ля', 'Си♭', 'Си'];

export type NameStyle = 'off' | 'latin' | 'solfege';

export const isBlack = (midi: number) => [1, 3, 6, 8, 10].includes(((midi % 12) + 12) % 12);

export function noteName(midi: number, style: NameStyle, flat = false): string {
  const pc = ((midi % 12) + 12) % 12;
  if (style === 'solfege') return (flat ? SOLFEGE_FLAT : SOLFEGE)[pc];
  return (flat ? LATIN_FLAT : LATIN)[pc];
}

export function pitchLabel(midi: number, flat = false): string {
  return noteName(midi, 'latin', flat) + (Math.floor(midi / 12) - 1);
}

const LETTER: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const PITCH_RE = /^([A-G])(##|bb|#|b)?(-?\d)$/;

export function parsePitch(s: string): { midi: number; flat: boolean } | null {
  const m = PITCH_RE.exec(s);
  if (!m) return null;
  const acc = m[2] ?? '';
  const shift = acc === '#' ? 1 : acc === '##' ? 2 : acc === 'b' ? -1 : acc === 'bb' ? -2 : 0;
  const midi = (Number(m[3]) + 1) * 12 + LETTER[m[1]] + shift;
  return { midi, flat: shift < 0 };
}

export function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}
