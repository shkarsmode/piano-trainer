import { Store } from './store';
import type { PlayEvent } from './types';

export type MidiStatus = 'init' | 'unsupported' | 'denied' | 'error' | 'no-device' | 'busy' | 'connected';

export interface MidiPortInfo {
  id: string;
  name: string;
}

export interface MidiState {
  status: MidiStatus;
  inputs: MidiPortInfo[];
  outputs: MidiPortInfo[];
  inputId: string | null;
  outputId: string | null;
  deviceName: string;
  error: string;
}

export interface MidiPrefs {
  input: string | null;
  output: string | null;
}

const PIANO_RE = /p-?45|yamaha|digital\s*piano|clavinova|arius|privia|kawai|roland|casio|piano/i;
const SOFT_SYNTH_RE = /wavetable|microsoft gs|loopmidi|virtual/i;

const info = (p: MIDIPort): MidiPortInfo => ({ id: p.id, name: p.name ?? 'MIDI' });

/** iPhone и iPad (iPad представляется как Mac, но с сенсорным экраном). Там Web MIDI нет ни в одном браузере. */
const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export class MidiManager {
  readonly state = new Store<MidiState>({
    status: 'init',
    inputs: [],
    outputs: [],
    inputId: null,
    outputId: null,
    deviceName: '',
    error: '',
  });
  readonly test = new Store<{ last: { midi: number; vel: number } | null }>({ last: null });
  onEvent: (e: PlayEvent) => void = () => {};
  onPrefs: (p: MidiPrefs) => void = () => {};
  private access: MIDIAccess | null = null;
  private input: MIDIInput | null = null;
  private output: MIDIOutput | null = null;
  private echo = new Map<number, number[]>();
  private echoOff = new Set<number>();
  private refreshing = Promise.resolve();

  constructor(private prefs: MidiPrefs) {}

  setPrefs(prefs: MidiPrefs) {
    this.prefs = prefs;
  }

  get hasOutput() {
    return !!this.output && this.state.get().status === 'connected';
  }

  get connected() {
    return this.state.get().status === 'connected';
  }

  async init() {
    if (!('requestMIDIAccess' in navigator)) {
      this.state.set({
        status: 'unsupported',
        error: isIos()
          ? 'На iPhone и iPad браузеры не видят пианино. Здесь можно слушать, смотреть ноты и играть пальцами по экрану. Чтобы приложение слышало пианино, откройте сайт в Chrome на компьютере или на Android.'
          : 'Этот браузер не поддерживает Web MIDI. Откройте приложение в Chrome или Edge.',
      });
      return;
    }
    this.state.set({ status: 'init', error: '' });
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
    } catch (e) {
      const name = (e as DOMException).name;
      if (name === 'SecurityError' || name === 'NotAllowedError') {
        this.state.set({
          status: 'denied',
          error: 'Нет разрешения на MIDI. Нажмите на значок слева от адреса сайта, разрешите «MIDI-устройства» и нажмите «Повторить».',
        });
      } else {
        this.state.set({ status: 'error', error: `Не удалось включить MIDI: ${(e as Error).message}` });
      }
      return;
    }
    this.access.onstatechange = () => this.queueRefresh();
    this.queueRefresh();
  }

  private queueRefresh() {
    this.refreshing = this.refreshing.then(() => this.refresh()).catch(() => undefined);
  }

  private async refresh() {
    const access = this.access;
    if (!access) return;
    const inputs = [...access.inputs.values()].filter((p) => p.state === 'connected');
    const outputs = [...access.outputs.values()].filter((p) => p.state === 'connected');
    const wanted = this.prefs.input ? inputs.find((p) => p.name === this.prefs.input) : undefined;
    const next = wanted ?? inputs.find((p) => PIANO_RE.test(p.name ?? '')) ?? inputs.find((p) => !SOFT_SYNTH_RE.test(p.name ?? '')) ?? null;
    const stillBusy = !!next && next === this.input && this.state.get().status === 'busy';
    if (!stillBusy && (next !== this.input || (next && next.connection !== 'open'))) await this.attach(next);
    const outWanted = this.prefs.output ? outputs.find((p) => p.name === this.prefs.output) : undefined;
    this.output =
      outWanted ??
      (this.input ? outputs.find((p) => p.name === this.input!.name) : undefined) ??
      outputs.find((p) => PIANO_RE.test(p.name ?? '') && !SOFT_SYNTH_RE.test(p.name ?? '')) ??
      null;
    this.state.set({
      inputs: inputs.map(info),
      outputs: outputs.map(info),
      inputId: this.input?.id ?? null,
      outputId: this.output?.id ?? null,
    });
  }

  private async attach(port: MIDIInput | null) {
    if (this.input && this.input !== port) {
      this.input.onmidimessage = null;
      try {
        await this.input.close();
      } catch {
        /* порт уже закрыт */
      }
    }
    this.input = port;
    if (!port) {
      this.state.set({ status: 'no-device', deviceName: '', error: '' });
      return;
    }
    try {
      await port.open();
      if (port.connection !== 'open') throw new Error('port not open');
      port.onmidimessage = this.onMessage;
      this.state.set({ status: 'connected', deviceName: port.name ?? 'MIDI', error: '' });
    } catch {
      port.onmidimessage = null;
      this.state.set({
        status: 'busy',
        deviceName: port.name ?? 'MIDI',
        error: `«${port.name}» занято другой программой (DAW, другая вкладка или Synthesia). Закройте её и нажмите «Повторить».`,
      });
    }
  }

  retry() {
    if (!this.access) return this.init();
    if (this.input) {
      const p = this.input;
      this.input = null;
      p.onmidimessage = null;
    }
    this.queueRefresh();
    return this.refreshing;
  }

  selectInput(id: string) {
    const port = this.access?.inputs.get(id);
    if (!port) return;
    this.prefs = { input: port.name ?? null, output: null };
    this.onPrefs(this.prefs);
    this.input = null;
    this.queueRefresh();
  }

  selectOutput(id: string | null) {
    const port = id ? this.access?.outputs.get(id) : undefined;
    this.prefs = { ...this.prefs, output: port?.name ?? null };
    this.onPrefs(this.prefs);
    this.queueRefresh();
  }

  send(data: number[], wall: number) {
    const out = this.output;
    if (!out) return;
    try {
      out.send(data, Math.max(wall, performance.now()));
    } catch {
      /* устройство отключилось на ходу */
    }
    if ((data[0] & 0xf0) === 0x90 && data[2] > 0) {
      const list = this.echo.get(data[1]) ?? [];
      list.push(wall);
      while (list.length > 8) list.shift();
      this.echo.set(data[1], list);
    }
  }

  private isEcho(midi: number, wall: number) {
    const list = this.echo.get(midi);
    if (!list) return false;
    const i = list.findIndex((w) => wall >= w - 5 && wall <= w + 150);
    if (i < 0) return false;
    list.splice(i, 1);
    this.echoOff.add(midi);
    return true;
  }

  private onMessage = (e: MIDIMessageEvent) => {
    const d = e.data;
    if (!d || d.length < 2) return;
    const now = performance.now();
    const wall = e.timeStamp > 0 && e.timeStamp <= now + 1 && now - e.timeStamp < 1000 ? e.timeStamp : now;
    const st = d[0] & 0xf0;
    if (st === 0x90 && d[2] > 0) {
      if (this.isEcho(d[1], wall)) return;
      this.test.set({ last: { midi: d[1], vel: d[2] } });
      this.onEvent({ type: 'on', midi: d[1], vel: d[2] / 127, wall, source: 'midi' });
    } else if (st === 0x80 || st === 0x90) {
      if (this.echoOff.delete(d[1])) return;
      this.onEvent({ type: 'off', midi: d[1], vel: 0, wall, source: 'midi' });
    } else if (st === 0xb0 && d[1] === 64) {
      this.onEvent({ type: 'pedal', down: (d[2] ?? 0) >= 64, wall, source: 'midi' });
    }
  };
}
