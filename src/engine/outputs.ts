import type { AudioEngine } from './audio';
import type { MidiManager } from './midi';
import type { ClickOut, SoundOut } from './types';

export class ComputerOut implements SoundOut {
  private pedalDown = false;
  private held = new Set<number>();
  private sustained = new Set<number>();

  constructor(private readonly audio: AudioEngine) {}

  noteOn(midi: number, vel: number, wall: number) {
    if (this.sustained.delete(midi)) this.audio.noteOff(midi, wall);
    this.held.add(midi);
    this.audio.noteOn(midi, vel, wall);
  }

  noteOff(midi: number, wall: number) {
    this.held.delete(midi);
    if (this.pedalDown) this.sustained.add(midi);
    else this.audio.noteOff(midi, wall);
  }

  pedal(down: boolean, wall: number) {
    this.pedalDown = down;
    if (down) return;
    for (const m of this.sustained) this.audio.noteOff(m, wall);
    this.sustained.clear();
  }

  release(wall: number) {
    for (const m of [...this.held, ...this.sustained]) this.audio.noteOff(m, wall);
    this.held.clear();
    this.sustained.clear();
    this.pedalDown = false;
  }

  cancel(wall: number) {
    this.held.clear();
    this.sustained.clear();
    this.pedalDown = false;
    this.audio.cancel(wall);
  }
}

export class PianoOut implements SoundOut {
  private counts = new Map<number, number>();
  private lastOn = new Map<number, number>();
  private pedalSent = false;

  constructor(
    private readonly midi: MidiManager,
    private readonly velScale: () => number,
    private readonly sendPedal: () => boolean,
  ) {}

  noteOn(midi: number, vel: number, wall: number) {
    const v = Math.max(1, Math.min(127, Math.round(vel * 127 * this.velScale())));
    this.midi.send([0x90, midi, v], wall);
    this.counts.set(midi, (this.counts.get(midi) ?? 0) + 1);
    this.lastOn.set(midi, wall);
  }

  noteOff(midi: number, wall: number) {
    const c = (this.counts.get(midi) ?? 0) - 1;
    if (c > 0) {
      this.counts.set(midi, c);
      return;
    }
    this.counts.delete(midi);
    this.midi.send([0x80, midi, 0], wall);
  }

  pedal(down: boolean, wall: number) {
    if (!this.sendPedal()) return;
    this.midi.send([0xb0, 64, down ? 127 : 0], wall);
    this.pedalSent = down;
  }

  release(wall: number) {
    for (const m of this.counts.keys()) this.midi.send([0x80, m, 0], Math.max(wall, (this.lastOn.get(m) ?? 0) + 1));
    this.counts.clear();
    if (this.pedalSent) this.midi.send([0xb0, 64, 0], wall + 2);
    this.pedalSent = false;
  }

  cancel(wall: number) {
    this.release(wall);
  }
}

export class ComputerClick implements ClickOut {
  constructor(private readonly audio: AudioEngine) {}

  click(wall: number, accent: boolean) {
    this.audio.click(wall, accent);
  }
}

export class PianoClick implements ClickOut {
  constructor(
    private readonly midi: MidiManager,
    private readonly velScale: () => number,
  ) {}

  click(wall: number, accent: boolean) {
    const note = accent ? 108 : 103;
    const v = Math.max(1, Math.round((accent ? 72 : 52) * this.velScale()));
    this.midi.send([0x90, note, v], wall);
    this.midi.send([0x80, note, 0], wall + 60);
  }
}
