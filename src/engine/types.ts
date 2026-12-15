export type InputSource = 'midi' | 'keys' | 'mouse';

export interface NoteEvent {
  type: 'on' | 'off';
  midi: number;
  vel: number;
  wall: number;
  source: InputSource;
}

export interface PedalEvent {
  type: 'pedal';
  down: boolean;
  wall: number;
  source: InputSource;
}

export type PlayEvent = NoteEvent | PedalEvent;

export interface SoundOut {
  noteOn(midi: number, vel: number, wall: number): void;
  noteOff(midi: number, wall: number): void;
  pedal(down: boolean, wall: number): void;
  release(wall: number): void;
  cancel(wall: number): void;
}

export interface ClickOut {
  click(wall: number, accent: boolean): void;
}
