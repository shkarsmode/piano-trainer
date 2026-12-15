const OFFSETS: Record<string, number> = {
  KeyZ: 0,
  KeyX: 1,
  KeyD: 2,
  KeyC: 3,
  KeyF: 4,
  KeyV: 5,
  KeyG: 6,
  KeyB: 7,
  KeyN: 8,
  KeyJ: 9,
  KeyM: 10,
  KeyK: 11,
  Comma: 12,
  Period: 13,
  Semicolon: 14,
  Slash: 15,
  Quote: 16,
  KeyT: 17,
  Digit6: 18,
  KeyY: 19,
  KeyU: 20,
  Digit8: 21,
  KeyI: 22,
  Digit9: 23,
  KeyO: 24,
  KeyP: 25,
};

const LABELS: Record<string, string> = {
  Comma: ',',
  Period: '.',
  Semicolon: ';',
  Slash: '/',
  Quote: "'",
};

export const KEYS_SPAN = 25;

export function computerKeyMidi(code: string, base: number): number | null {
  const off = OFFSETS[code];
  return off === undefined ? null : base + off;
}

export function computerKeyLabels(base: number): Map<number, string> {
  const res = new Map<number, string>();
  for (const [code, off] of Object.entries(OFFSETS)) {
    res.set(base + off, LABELS[code] ?? code.replace(/^Key|^Digit/, ''));
  }
  return res;
}

export const BASES = [28, 40, 52, 64, 76];
export const DEFAULT_BASE = 52;

export function bestBase(midis: number[]): number {
  if (!midis.length) return DEFAULT_BASE;
  let best = DEFAULT_BASE;
  let bestScore = -1;
  for (const b of BASES) {
    const score = midis.filter((m) => m >= b && m <= b + KEYS_SPAN).length;
    if (score > bestScore || (score === bestScore && Math.abs(b - DEFAULT_BASE) < Math.abs(best - DEFAULT_BASE))) {
      best = b;
      bestScore = score;
    }
  }
  return best;
}

const KEY_CODES: Record<string, string> = {
  ',': 'Comma',
  '.': 'Period',
  ';': 'Semicolon',
  '/': 'Slash',
  "'": 'Quote',
  ' ': 'Space',
  '=': 'Equal',
  '+': 'Equal',
  '-': 'Minus',
};

export function keyCode(e: { code: string; key: string }): string {
  if (e.code) return e.code;
  const k = e.key;
  if (/^[a-z]$/i.test(k)) return 'Key' + k.toUpperCase();
  if (/^\d$/.test(k)) return 'Digit' + k;
  return KEY_CODES[k] ?? k;
}
