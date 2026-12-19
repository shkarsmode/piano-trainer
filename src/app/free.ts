import type { PassStats } from '../core/scoring';
import { measureAt } from '../core/types';
import type { HandSel, PlayMode } from '../engine/session';
import { Store } from '../engine/store';
import type { App, Focus } from './app';
import { formatPct, passLine } from './format';
import { repeatShort } from './repeatText';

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
  /** Начали с места, куда пролистали, посреди такта или петли. */
  private part = false;
  /** Проход по петле закончился, и она вот-вот начнётся заново. */
  private again = false;

  constructor(private readonly app: App) {
    app.session.events.on('pass', (s) => this.onPass(s));
  }

  get active() {
    return this.app.ui.get().playerMode === 'free';
  }

  reset() {
    this.stopTimers();
    const hands = this.app.availableHands();
    this.state.set((s) => ({ cursor: 0, ab: null, passes: 0, last: null, hands: hands.includes(s.hands) ? s.hands : hands[0] }));
  }

  focus(): Focus | null {
    const s = this.state.get();
    const song = this.app.session.song;
    if (!song) return null;
    const [from, to] = s.loop ? this.range() : [0, song.measures.length - 1];
    return { from, to, hands: s.mode === 'listen' ? 'both' : s.hands };
  }

  range(): [number, number] {
    const song = this.app.session.song!;
    const total = song.measures.length - 1;
    const s = this.state.get();
    if (s.loop) return s.ab ?? this.app.chunkRange(this.app.chunkIndexAt(s.cursor));
    return [Math.min(s.cursor, total - 1), total];
  }

  /** Отсчёт только по просьбе: клавиша R и кнопки «в начало». at: начать с места, куда пролистали. */
  play({ at, countIn = false }: { at?: number; countIn?: boolean } = {}) {
    this.stopTimers();
    const s = this.state.get();
    const set = this.app.settings.get();
    const [from, to] = this.range();
    this.part = at !== undefined && at > this.app.session.song!.measures[from] + 1e-6;
    this.app.hideOverlay();
    this.app.session.start({
      mode: s.mode,
      hands: s.hands,
      otherHand: set.otherHand,
      from,
      to,
      tempo: s.tempo,
      countIn: countIn && set.countIn,
      metronome: set.metronome,
      startAt: at,
    });
  }

  listensAt(): boolean {
    return this.state.get().mode === 'listen';
  }

  /** Переставить начало на такт measure. Выбранная петля остаётся, только если он внутри неё. */
  private moveTo(measure: number) {
    const { ab } = this.state.get();
    this.state.set({ cursor: measure, ab: ab && measure >= ab[0] && measure < ab[1] ? ab : null });
  }

  toggle() {
    const session = this.app.session;
    if (session.running) {
      this.stopTimers();
      session.pause();
      this.app.showPause();
      return;
    }
    const at = session.looking;
    if (at !== null && !session.isPausedAt(at)) {
      this.moveTo(measureAt(session.song!, at));
      this.play({ at });
    } else if (session.state === 'paused') {
      this.app.hideOverlay();
      session.resume();
    } else this.play();
  }

  /** Заново с отсчётом. Если пролистали, то с начала куска, который сейчас видно. */
  restart() {
    const { looking, song } = this.app.session;
    if (looking !== null) {
      const m = measureAt(song!, looking);
      this.moveTo(m);
      if (!this.state.get().ab) this.state.set({ cursor: this.app.chunkRange(this.app.chunkIndexAt(m))[0] });
    }
    this.play({ countIn: true });
  }

  stopTimers() {
    clearTimeout(this.timer);
    this.again = false;
  }

  chunk(delta: number, countIn = false) {
    const session = this.app.session;
    const song = session.song;
    if (!song) return;
    const total = this.app.chunkCount();
    // Петля сейчас перезапустится сама: считаем, что стоим в её начале.
    const again = this.again;
    this.stopTimers();
    const pos = again ? song.measures[this.range()[0]] : session.position();
    // Считаем от того места, где играем сейчас, а не от начала прохода.
    const cur = this.app.chunkIndexAt(measureAt(song, pos));
    const [curFrom] = this.app.chunkRange(cur);
    // «Назад» как в плеере: из середины куска на его начало, из самого начала на предыдущий кусок.
    const step = delta < 0 && !this.app.atStartOf(curFrom) ? 0 : delta;
    const next = Math.max(0, Math.min(total - 1, cur + step));
    const [from] = this.app.chunkRange(next);
    const live = again || session.running || session.state === 'paused';
    this.state.set({ cursor: from, ab: null });
    if (live) this.play({ countIn: countIn && delta < 0 });
    else {
      session.stop();
      session.seek(song.measures[from]);
      const rep = this.app.settings.get().repeats ? this.app.repeatsOf(next) : null;
      this.app.showOverlay({
        title: `Кусок ${next + 1} из ${total}`,
        subtitle: (rep && repeatShort(rep, this.app.repeatContext())) || undefined,
        pill: 'start',
      });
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
    this.changed();
  }

  setHands(hands: HandSel) {
    this.state.set({ hands });
    this.changed();
  }

  /** Сменили руку или режим: проход начинается заново. Но если листали, музыка ждёт, пока её не пустят. */
  private changed() {
    const { session } = this.app;
    if (session.looking !== null) session.forget();
    else if (session.running || session.state === 'paused') this.play();
  }

  hand() {
    const avail = this.app.availableHands();
    const i = avail.indexOf(this.state.get().hands);
    const next = avail[(i + 1) % avail.length];
    this.setHands(next);
    this.app.toast(HAND_LABEL[next]);
  }

  loop() {
    const s = this.state.get();
    const session = this.app.session;
    const loop = !s.loop;
    const looking = session.looking !== null;
    if (loop && (looking || session.running || session.state === 'paused')) {
      // Петля сразу берёт кусок, в котором мы сейчас, а не ждёт конца песни.
      const [from] = this.app.chunkRange(this.app.chunkIndexAt(measureAt(session.song!, session.position())));
      this.state.set({ loop, cursor: from });
      if (looking) session.forget();
      else this.play();
    } else this.state.set({ loop, ab: loop ? s.ab : null });
    this.app.toast(loop ? 'Петля включена' : 'Петля выключена');
  }

  private onPass(stats: PassStats | null) {
    if (!this.active) return;
    const s = this.state.get();
    this.state.set({ passes: s.passes + 1, last: stats });
    const [from, to] = this.range();
    this.app.recordPass(stats, from, to, this.part);
    if (s.loop) {
      this.app.showOverlay({
        title: stats ? `Точность ${formatPct(stats.accuracy)}` : 'Ещё раз',
        detail: stats ? passLine(stats) : undefined,
        tone: stats && stats.accuracy >= this.app.settings.get().threshold ? 'good' : 'info',
        compact: true,
      });
      this.again = true;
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
