import type { ChunkSize } from '../core/chunks';
import type { NameStyle } from '../core/music';
import type { Strictness } from '../core/scoring';

export interface Settings {
  theme: 'dark' | 'light';
  names: NameStyle;
  fingers: boolean;
  pedal: boolean;
  fullKeyboard: boolean;
  lookahead: number;
  /** То же для телефона: там ноты ниже ростом, и вперёд видно меньше, зато они крупные. */
  lookaheadPhone: number;
  chunkSize: ChunkSize;
  passes: number;
  threshold: number;
  startTempo: number;
  tempoStep: number;
  strictness: Strictness;
  /** Подсказки: где кусок уже был и где ещё будет. */
  repeats: boolean;
  otherHand: 'computer' | 'mute';
  metronome: boolean;
  countIn: boolean;
  volume: number;
  clickVolume: number;
  output: 'computer' | 'piano';
  clickOutput: 'computer' | 'piano';
  latencyMs: number;
  midiInput: string | null;
  midiOutput: string | null;
  pianoControl: boolean;
  keysBase: number | null;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  names: 'off',
  fingers: true,
  pedal: true,
  fullKeyboard: false,
  lookahead: 3,
  lookaheadPhone: 2,
  chunkSize: 0,
  passes: 3,
  threshold: 0.9,
  startTempo: 0.7,
  tempoStep: 0.1,
  strictness: 'normal',
  repeats: true,
  otherHand: 'computer',
  metronome: false,
  countIn: true,
  volume: 0.6,
  clickVolume: 0.6,
  output: 'computer',
  clickOutput: 'computer',
  latencyMs: 0,
  midiInput: null,
  midiOutput: null,
  pianoControl: false,
  keysBase: null,
};
