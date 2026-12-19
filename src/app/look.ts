import { Roll, songStops } from '../core/scroll';
import { measureAt, type Song } from '../core/types';
import { Store } from '../engine/store';
import type { App } from './app';

/** Колесо молчит столько мс: докрутили, встаём на ноту рядом. */
const WHEEL_QUIET_MS = 140;
/** Ноты встали: через столько мс на телефоне возвращается панель. */
const REST_MS = 350;
/** Отпустили почти на месте или бросили: как далеко ищем ноту, в пикселях. */
const NEAR_PX = 28;
const FLING_REACH_PX = 60;
/** Медленнее этого, в пикселях за мс, это не бросок. */
const MIN_FLING = 0.1;
/** Осталось меньше, значит, ноты уже встали: касание запускает игру, а не ловит их. */
const ALMOST_PX = 14;

/** Листание нот колесом, пальцем и по полоске сверху. Музыка стоит, счёт не меняется. */
export class LookController {
  /** Ноты едут или их держат. */
  readonly state = new Store<{ moving: boolean }>({ moving: false });
  /** Такты, которые успели увидеть: на телефоне клавиатура вмещает и их ноты. */
  seen: [number, number] | null = null;
  /** Сколько секунд песни в одном пикселе. Знает отрисовка. */
  scale = () => 0.01;
  private roll: Roll | null = null;
  private held = false;
  /** Тянут полоску сверху: панель, в которой она лежит, остаётся на месте. */
  private strip = false;
  private raf = 0;
  private lastFrame = 0;
  private wheelTimer: ReturnType<typeof setTimeout> | undefined;
  private restTimer: ReturnType<typeof setTimeout> | undefined;
  private cache: { song: Song; stops: number[] } | null = null;

  constructor(private readonly app: App) {
    // Заиграли или перешли к другому куску: листание закончилось.
    app.session.hud.subscribe(() => {
      if (this.roll && app.session.looking === null) this.leave();
    });
  }

  private begin(): Roll | null {
    if (this.roll) return this.roll;
    const { session } = this.app;
    const song = session.song;
    if (!song || this.app.ui.get().panel) return null;
    this.app.hush();
    if (this.cache?.song !== song) this.cache = { song, stops: songStops(song) };
    const { stops } = this.cache;
    const pause = session.pausePlace;
    // К месту паузы ноты тоже прилипают: вернулись туда, и игра продолжается как ни в чём не бывало.
    const roll = new Roll(pause === null || pause <= stops[0] ? stops : [...stops, pause].sort((a, b) => a - b), session.viewTime());
    this.roll = roll;
    this.show();
    return roll;
  }

  private leave() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.wheelTimer);
    clearTimeout(this.restTimer);
    this.raf = 0;
    this.roll = null;
    this.held = false;
    this.seen = null;
    this.state.set({ moving: false });
    this.app.refreshView();
  }

  private show() {
    const { session, screen } = this.app;
    session.look(this.roll!.at);
    if (screen.get().compact) this.widen();
  }

  /** Впереди показались ноты другого куска: клавиатура расширяется, чтобы они поместились. */
  private widen() {
    const { app } = this;
    const song = app.session.song!;
    const at = this.roll!.at;
    const ahead = 0.7 * app.settings.get().lookaheadPhone * app.session.clock.tempo;
    let [from] = app.chunkRange(app.chunkIndexAt(measureAt(song, at)));
    let [, to] = app.chunkRange(app.chunkIndexAt(measureAt(song, at + ahead)));
    if (this.seen) {
      from = Math.min(from, this.seen[0]);
      to = Math.max(to, this.seen[1]);
      if (from === this.seen[0] && to === this.seen[1]) return;
    }
    this.seen = [from, to];
    app.refreshView();
  }

  private go() {
    clearTimeout(this.restTimer);
    this.state.set({ moving: !this.strip });
    if (this.raf) return;
    this.lastFrame = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private halt() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.wheelTimer);
    clearTimeout(this.restTimer);
    this.raf = 0;
  }

  private frame = (now: number) => {
    this.raf = 0;
    if (!this.roll) return;
    const ms = Math.max(0, Math.min(50, now - this.lastFrame));
    this.lastFrame = now;
    const going = this.roll.step(ms, this.scale());
    this.show();
    if (going) this.raf = requestAnimationFrame(this.frame);
    else if (!this.held) this.restTimer = setTimeout(() => this.state.set({ moving: false }), REST_MS);
  };

  /** Колесо, как у страницы: вверх к тому, что выше, то есть вперёд по песне, вниз назад. */
  wheel(px: number) {
    const roll = px && !this.held ? this.begin() : null;
    if (!roll) return;
    this.strip = false;
    roll.aim(roll.goal - px * this.scale());
    this.go();
    clearTimeout(this.wheelTimer);
    this.wheelTimer = setTimeout(() => {
      roll.settle(NEAR_PX * this.scale());
      this.go();
    }, WHEEL_QUIET_MS);
  }

  /** Коснулись нот, пока они катятся сами: останавливаем. true, если было что останавливать. */
  stopRolling(): boolean {
    if (!this.raf || !this.roll) return false;
    const { roll } = this;
    const almost = Math.abs(roll.goal - roll.at) < ALMOST_PX * this.scale();
    this.halt();
    roll.place(almost ? roll.goal : roll.at);
    this.show();
    this.held = true;
    return !almost;
  }

  /** Палец или мышь взяли ноты. */
  grab(): boolean {
    const roll = this.begin();
    if (!roll) return false;
    this.halt();
    roll.place(roll.at);
    this.held = true;
    this.strip = false;
    this.state.set({ moving: true });
    return true;
  }

  /** Увели ещё на px вниз. */
  drag(px: number) {
    if (!this.held || !this.roll) return;
    this.roll.place(this.roll.at + px * this.scale());
    this.show();
  }

  /** Палец на полоске сверху: ноты едут к этому месту. */
  scrub(time: number) {
    const roll = this.begin();
    if (!roll) return;
    this.held = true;
    this.strip = true;
    roll.aim(time, 45);
    this.go();
  }

  /** Отпустили. v: скорость в пикселях за мс, вниз больше нуля. */
  release(v = 0) {
    if (!this.held || !this.roll) return;
    this.held = false;
    const s = this.scale();
    if (Math.abs(v) > MIN_FLING) this.roll.fling(v * s, FLING_REACH_PX * s);
    else this.roll.settle(NEAR_PX * s);
    this.go();
  }
}
