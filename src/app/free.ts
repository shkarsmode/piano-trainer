import type { PassStats } from '../core/scoring';
import type { HandSel, PlayMode } from '../engine/session';
import { Store } from '../engine/store';
import type { App } from './app';
import { formatPct, passLine } from './format';

export interface FreeState {
  mode: PlayMode;
  hands: HandSel;
  tempo: number;
  loop: boolean;
  ab: [number, number] | null;
  cursor: number;
  passes: number;
  last: PassStats | null;
}

const HAND_ORDER: HandSel[] = ['both', 'R', 'L'];

export const HAND_LABEL: Record<HandSel, string> = { both: 'Обе руки', R: 'Правая', L: 'Левая' };
export const MODE_LABEL: Record<PlayMode, string> = { listen: 'Слушать', wait: 'Ожидание', tempo: 'В темпе' };

export class FreeController {
  readonly state = new Store<FreeState>({
    mode: 'wait',
    hands: 'both',
    tempo: 1,
    loop: false,
    ab: null,
    cursor: 0,
    passes: 0,
    last: null,
  });
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly app: App) {
    app.session.events.on('pass', (s) => this.onPass(s));
  }

  get active() {
    return this.app.ui.get().playerMode === 'free';
  }

  reset() {
    clearTimeout(this.timer);
    const hands = this.app.availableHands();
    this.state.set((s) => ({ cursor: 0, ab: null, passes: 0, last: null, hands: hands.includes(s.hands) ? s.hands : hands[0] }));
  }

  range(): [number, number] {
    const song = this.app.session.song!;
    const total = song.measures.length - 1;
    const s = this.state.get();
    if (s.loop) return s.ab ?? this.app.chunkRange(this.app.chunkIndexAt(s.cursor));
    return [Math.min(s.cursor, total - 1), total];
  }

  play() {
    clearTimeout(this.timer);
    const s = this.state.get();
    const set = this.app.settings.get();
    const [from, to] = this.range();
    this.app.hideOverlay();
    this.app.session.start({
      mode: s.mode,
      hands: s.hands,
      otherHand: set.otherHand,
      from,
      to,
      tempo: s.tempo,
      countIn: set.countIn,
      metronome: set.metronome,
    });
  }

  toggle() {
    const session = this.app.session;
    if (session.running) {
      clearTimeout(this.timer);
      session.pause();
      this.app.showOverlay({ title: 'Пауза', hint: 'space' });
    } else if (session.state === 'paused') {
      this.app.hideOverlay();
      session.resume();
    } else this.play();
  }

  restart() {
    this.play();
  }

  stopTimers() {
    clearTimeout(this.timer);
  }

  chunk(delta: number) {
    const total = this.app.chunkCount();
    const s = this.state.get();
    const cur = this.app.chunkIndexAt(s.cursor);
    const next = Math.max(0, Math.min(total - 1, cur + delta));
    const [from] = this.app.chunkRange(next);
    const wasRunning = this.app.session.running;
    this.state.set({ cursor: from, ab: null });
    if (wasRunning || this.app.session.state === 'paused') this.play();
    else {
      this.app.session.stop();
      this.app.session.seek(this.app.session.song!.measures[from]);
      this.app.showOverlay({ title: `Кусок ${next + 1} из ${total}`, hint: 'space' });
    }
  }

  setCursor(measure: number) {
    const song = this.app.session.song;
    if (!song) return;
    this.state.set({ cursor: measure });
    if (this.app.session.running) this.play();
    else {
      this.app.session.stop();
      this.app.session.seek(song.measures[measure]);
    }
  }

  setAB(ab: [number, number] | null) {
    this.state.set({ ab, loop: ab ? true : this.state.get().loop, cursor: ab ? ab[0] : this.state.get().cursor });
    if (ab && !this.app.session.running) {
      this.app.session.stop();
      this.app.session.seek(this.app.session.song!.measures[ab[0]]);
    }
  }

  setTempo(tempo: number) {
    const t = Math.round(Math.max(0.3, Math.min(1.5, tempo)) * 100) / 100;
    this.state.set({ tempo: t });
    this.app.session.setTempo(t);
  }

  tempo(delta: number) {
    this.setTempo(this.state.get().tempo + delta);
    this.app.toast(`Темп ${formatPct(this.state.get().tempo)}`);
  }

  setMode(mode: PlayMode) {
    this.state.set({ mode });
    if (this.app.session.running || this.app.session.state === 'paused') this.play();
  }

  setHands(hands: HandSel) {
    this.state.set({ hands });
    if (this.app.session.running || this.app.session.state === 'paused') this.play();
  }

  hand() {
    const avail = this.app.availableHands();
    const i = avail.indexOf(this.state.get().hands);
    const next = avail[(i + 1) % avail.length];
    this.setHands(next);
    this.app.toast(HAND_LABEL[next]);
  }

  loop() {
    const loop = !this.state.get().loop;
    this.state.set({ loop, ab: loop ? this.state.get().ab : null });
    this.app.toast(loop ? 'Петля включена' : 'Петля выключена');
  }

  private onPass(stats: PassStats | null) {
    if (!this.active) return;
    const s = this.state.get();
    this.state.set({ passes: s.passes + 1, last: stats });
    const [from, to] = this.range();
    this.app.recordPass(stats, from, to);
    if (s.loop) {
      this.app.showOverlay({
        title: stats ? `Точность ${formatPct(stats.accuracy)}` : 'Ещё раз',
        detail: stats ? passLine(stats) : undefined,
        tone: stats && stats.accuracy >= this.app.settings.get().threshold ? 'good' : 'info',
        compact: true,
      });
      this.timer = setTimeout(() => this.play(), 1100);
      return;
    }
    this.app.session.seek(this.app.session.song!.measures[from]);
    this.app.showOverlay({
      title: stats ? `Точность ${formatPct(stats.accuracy)}` : 'Готово',
      detail: stats ? passLine(stats) : undefined,
      stats,
      range: [from, to],
      hint: 'again',
      tone: stats && stats.accuracy >= this.app.settings.get().threshold ? 'good' : 'info',
    });
  }

  handOrder() {
    return HAND_ORDER;
  }
}
