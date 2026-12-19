import type { PassStats } from '../core/scoring';
import { measureAt, measureLabel } from '../core/types';
import { Store } from '../engine/store';
import type { App, Focus } from './app';
import { formatPct, passLine, plural } from './format';
import { learnedOriginal, repeatRows } from './repeatText';
import {
  buildPlan,
  evaluatePass,
  freshProgress,
  hardSpots,
  initialTempo,
  makeUnit,
  needFor,
  skipsNotes,
  stepLabel,
  stepPlay,
  type LearnConfig,
  type PassOutcome,
  type StepKind,
  type Unit,
  type UnitProgress,
} from './learnPlan';

export interface WarmItem {
  unit: Unit;
  mode: 'wait' | 'tempo';
  tempo: number;
}

export interface LearnState {
  plan: Unit[];
  index: number;
  hard: Unit | null;
  hardProgress: UnitProgress | null;
  warm: WarmItem[] | null;
  warmIndex: number;
  hardList: Array<[number, number]>;
  last: PassStats | null;
  /** Слушаем то, до чего ещё не дошли: с какого такта. Учёба при этом стоит на своём куске. */
  ahead: number | null;
}

const round2 = (v: number) => Math.round(v * 100) / 100;
const WARMUP_GAP_MS = 2 * 3600 * 1000;

export class LearnController {
  readonly state = new Store<LearnState>({
    plan: [],
    index: 0,
    hard: null,
    hardProgress: null,
    warm: null,
    warmIndex: 0,
    hardList: [],
    last: null,
    ahead: null,
  });
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pending = false;
  /** Начали с места, куда пролистали, и часть нот осталась позади: в счёт такой проход не идёт. */
  private part = false;

  constructor(private readonly app: App) {
    app.session.events.on('pass', (s) => this.onPass(s));
  }

  get active() {
    return this.app.ui.get().playerMode === 'learn';
  }

  cfg(): LearnConfig {
    const s = this.app.settings.get();
    return { passes: s.passes, threshold: s.threshold, startTempo: s.startTempo, tempoStep: s.tempoStep, target: 1 };
  }

  private get song() {
    return this.app.session.song!;
  }

  focus(): Focus | null {
    const { ahead } = this.state.get();
    if (ahead !== null) return { from: ahead, to: this.song.measures.length - 1, hands: 'both' };
    const u = this.unit();
    if (!u) return null;
    return { from: u.from, to: u.to, hands: this.state.get().warm ? u.hands : stepPlay(u, this.currentStep(u)).hands };
  }

  private units() {
    return this.app.progress.get().data?.units ?? {};
  }

  unit(): Unit | null {
    const st = this.state.get();
    if (st.warm) return st.warm[st.warmIndex]?.unit ?? null;
    return st.hard ?? st.plan[st.index] ?? null;
  }

  progressOf(unit: Unit): UnitProgress {
    const st = this.state.get();
    if (unit.kind === 'hard' && st.hard === unit) return st.hardProgress ?? freshProgress(this.cfg().startTempo);
    return this.units()[unit.key] ?? freshProgress(initialTempo(unit, st.plan, this.units(), this.cfg()));
  }

  currentStep(unit: Unit): StepKind {
    const p = this.progressOf(unit);
    return unit.steps[Math.min(p.step, unit.steps.length - 1)];
  }

  isLearned(unit: Unit) {
    return !!this.units()[unit.key]?.learned;
  }

  frontier(plan = this.state.get().plan) {
    const i = plan.findIndex((u) => !this.isLearned(u));
    return i < 0 ? plan.length - 1 : i;
  }

  private saveUnit(unit: Unit, p: UnitProgress) {
    if (unit.kind === 'hard') {
      this.state.set({ hardProgress: p });
      return;
    }
    this.app.patchProgress((sp) => ({ units: { ...sp.units, [unit.key]: p } }));
  }

  private refreshHard() {
    const data = this.app.progress.get().data;
    this.state.set({ hardList: data ? hardSpots(data.measureStats, this.song.measures.length - 1) : [] });
  }

  stopTimers() {
    clearTimeout(this.timer);
    this.pending = false;
  }

  private later(ms: number, fn: () => void) {
    clearTimeout(this.timer);
    this.pending = true;
    this.timer = setTimeout(() => {
      this.pending = false;
      fn();
    }, ms);
  }

  enter(withWarmup: boolean) {
    this.stopTimers();
    const data = this.app.progress.get().data;
    const plan = buildPlan(this.song, this.app.view.get().boundaries);
    let index = plan.findIndex((u) => u.key === data?.current);
    const front = this.frontier(plan);
    if (index < 0 || index > front) index = front;
    this.state.set({ plan, index, hard: null, hardProgress: null, warm: null, warmIndex: 0, last: null, ahead: null });
    this.refreshHard();
    this.app.session.stop();
    const warm = withWarmup ? this.buildWarmup() : [];
    if (warm.length) {
      this.state.set({ warm, warmIndex: 0 });
      this.seek();
      this.showWarmupIntro();
      return;
    }
    this.seek();
    this.showIntro();
  }

  replan() {
    const cur = this.state.get().plan[this.state.get().index];
    const plan = buildPlan(this.song, this.app.view.get().boundaries);
    let index = cur ? plan.findIndex((u) => u.key === cur.key) : -1;
    if (index < 0 && cur) index = plan.findIndex((u) => u.kind === 'chunk' && u.from <= cur.from && u.to > cur.from);
    index = Math.max(0, Math.min(index < 0 ? 0 : index, this.frontier(plan)));
    this.stopTimers();
    this.app.session.stop();
    this.state.set({ plan, index, hard: null, hardProgress: null, warm: null, warmIndex: 0, ahead: null });
    this.app.patchProgress({ current: plan[index]?.key ?? null });
    this.seek();
    this.showIntro();
  }

  private buildWarmup(): WarmItem[] {
    const data = this.app.progress.get().data;
    if (!data || !data.lastPlayed || Date.now() - data.lastPlayed < WARMUP_GAP_MS) return [];
    const cfg = this.cfg();
    const st = this.state.get();
    const learned = st.plan.slice(0, this.frontier()).filter((u) => this.isLearned(u) && u.kind !== 'whole');
    const items: WarmItem[] = learned.slice(-2).map((u) => ({
      unit: u,
      mode: 'tempo',
      tempo: round2(Math.max(cfg.startTempo, (this.units()[u.key]?.bestTempo || cfg.startTempo) - 0.1)),
    }));
    const spot = st.hardList[0];
    if (spot) items.push({ unit: makeUnit(this.song, 'hard', spot[0], spot[1]), mode: 'wait', tempo: cfg.startTempo });
    return items;
  }

  private seek() {
    this.state.set({ ahead: null });
    const u = this.unit();
    if (u) this.app.session.seek(this.song.measures[u.from]);
  }

  measuresText(u: Unit) {
    const a = measureLabel(this.song, u.from);
    const b = measureLabel(this.song, u.to - 1);
    return a === b ? `такт ${a}` : `такты ${a}-${b}`;
  }

  unitTitle(u: Unit): string {
    const count = this.app.chunkCount();
    switch (u.kind) {
      case 'chunk':
        return count === 1 ? 'Вся песня' : `Кусок ${u.chunk + 1} из ${count}`;
      case 'glue':
        return u.from === 0 && u.to === this.song.measures.length - 1 ? 'Вся песня' : `Склейка ${u.chunk + 1} и ${u.chunkTo + 1}`;
      case 'whole':
        return 'Вся песня';
      case 'hard':
        return 'Трудное место';
    }
  }

  private stepHint(u: Unit, step: StepKind, p: UnitProgress): string {
    const cfg = this.cfg();
    const other = this.app.settings.get().otherHand === 'computer';
    switch (step) {
      case 'listen':
        return 'Сначала послушайте: компьютер сыграет кусок, клавиши подсветятся.';
      case 'waitR':
        return `Правая рука. Ноты ждут верную клавишу.${other && u.hands === 'both' ? ' Левую сыграет компьютер.' : ''}`;
      case 'waitL':
        return `Левая рука. Ноты ждут верную клавишу.${other && u.hands === 'both' ? ' Правую сыграет компьютер.' : ''}`;
      case 'waitBoth':
        return u.kind === 'hard'
          ? `${this.measuresText(u)}: здесь больше всего ошибок. Сначала без спешки, ноты ждут.`
          : u.hands === 'both'
            ? 'Обе руки вместе. Ноты ждут верные клавиши.'
            : 'Ноты ждут верную клавишу.';
      case 'tempo': {
        const need = needFor(u, step, cfg);
        const ramp = p.tempo < cfg.target - 1e-6 ? ` Начнём с ${formatPct(p.tempo)}, после чистых проходов темп вырастет.` : '';
        const glue = u.kind === 'glue' ? 'Сыграйте оба куска подряд. ' : u.kind === 'whole' ? 'Вся песня целиком. ' : '';
        return `${glue}В темпе, нужно ${need} ${plural(need, 'чистый проход', 'чистых прохода', 'чистых проходов')} подряд от ${formatPct(cfg.threshold)}.${ramp}`;
      }
    }
  }

  showIntro() {
    const u = this.unit();
    if (!u) return;
    const p = this.progressOf(u);
    const step = this.currentStep(u);
    const learned = p.learned && u.kind !== 'hard';
    const rep = u.kind === 'chunk' ? this.app.repeatsOf(u.chunk) : null;
    const ctx = this.app.repeatContext();
    const last = u.steps.length - 1;
    // Точно такое же место уже выучено: шаги с ожиданием можно пропустить.
    const known = !!rep && !learned && p.step < last && this.app.settings.get().repeats && !!learnedOriginal(rep, ctx);
    const st = this.state.get();
    const more = learned && !st.hard && st.index < st.plan.length - 1;
    this.app.showOverlay({
      title: this.unitTitle(u),
      subtitle: `${this.measuresText(u)} · ${learned ? 'выучено' : `шаг ${p.step + 1} из ${u.steps.length}: ${stepLabel(u, step).toLowerCase()}`}`,
      repeats: rep ? repeatRows(rep, ctx) : undefined,
      detail: learned ? undefined : this.stepHint(u, step, p),
      hint: known || more ? undefined : 'space',
      actions: known
        ? [
            { label: 'Начать', key: 'Пробел', primary: true, run: () => this.play() },
            { label: 'Сразу в темпе', run: () => this.setStep(last) },
          ]
        : more
          ? [
              { label: 'Повторить', key: 'Пробел', primary: true, run: () => this.play() },
              { label: 'Дальше', key: '→', run: () => this.chunk(1) },
            ]
          : undefined,
    });
  }

  private showWarmupIntro() {
    const n = this.state.get().warm?.length ?? 0;
    this.app.showOverlay({
      title: 'Разминка',
      subtitle: `${n} ${plural(n, 'короткий проход', 'коротких прохода', 'коротких проходов')} по выученному и трудным местам`,
      detail: 'Потом продолжим с того места, где остановились.',
      actions: [
        { label: 'Начать', key: 'Пробел', primary: true, run: () => this.play() },
        { label: 'Пропустить', key: '→', run: () => this.endWarmup() },
      ],
    });
  }

  private plannedTempo(u: Unit): number {
    const st = this.state.get();
    if (st.warm) return st.warm[st.warmIndex]?.tempo ?? 1;
    const p = this.progressOf(u);
    return this.currentStep(u) === 'listen' ? Math.max(p.tempo, this.cfg().target) : p.tempo;
  }

  displayTempo(): number {
    const s = this.app.session;
    if ((s.running || s.state === 'paused') && s.cfg) return s.cfg.tempo;
    const u = this.unit();
    return u ? this.plannedTempo(u) : 1;
  }

  /** Отсчёт только по просьбе: клавиша R и кнопки «в начало». at: начать с места, куда пролистали. */
  play({ at, countIn = false }: { at?: number; countIn?: boolean } = {}) {
    this.stopTimers();
    const st = this.state.get();
    const u = this.unit();
    if (!u) return;
    const s = this.app.settings.get();
    let mode: 'listen' | 'wait' | 'tempo';
    let hands = u.hands;
    const tempo = this.plannedTempo(u);
    if (st.warm) mode = st.warm[st.warmIndex].mode;
    else ({ mode, hands } = stepPlay(u, this.currentStep(u)));
    this.part = at !== undefined && mode !== 'listen' && skipsNotes(this.song, u, hands, at);
    this.state.set({ ahead: null });
    this.app.hideOverlay();
    this.app.session.start({
      mode,
      hands,
      otherHand: s.otherHand,
      from: u.from,
      to: u.to,
      tempo,
      countIn: countIn && s.countIn,
      metronome: s.metronome && mode !== 'listen',
      startAt: at,
    });
  }

  /** Чьё это место: текущего куска, другого открытого (номер в плане) или до него ещё не дошли. */
  private placeAt(t: number): 'here' | 'ahead' | number {
    const u = this.unit();
    const m = measureAt(this.song, t);
    if (u && m >= u.from && m < u.to) return 'here';
    const index = this.indexOfChunk(this.app.chunkIndexAt(m));
    return index <= this.frontier() ? index : 'ahead';
  }

  private indexOfChunk(chunk: number) {
    return this.state.get().plan.findIndex((u) => u.kind === 'chunk' && u.chunk === chunk);
  }

  listensAt(t: number): boolean {
    const place = this.placeAt(t);
    if (place === 'ahead') return true;
    const st = this.state.get();
    if (place === 'here' && st.warm) return false;
    return this.currentStep(place === 'here' ? this.unit()! : st.plan[place]) === 'listen';
  }

  /** Играть с места, куда пролистали. Чужой открытый кусок становится текущим, а закрытый просто слушаем. */
  private playFrom(t: number) {
    const place = this.placeAt(t);
    if (place === 'ahead') {
      this.listenAhead(t);
      return;
    }
    if (place !== 'here') this.select(place);
    this.play({ at: t });
  }

  private listenAhead(at: number) {
    this.stopTimers();
    const from = measureAt(this.song, at);
    this.state.set({ ahead: from });
    this.app.hideOverlay();
    this.app.session.start({
      mode: 'listen',
      hands: 'both',
      otherHand: 'computer',
      from,
      to: this.song.measures.length - 1,
      tempo: this.cfg().target,
      countIn: false,
      metronome: false,
      startAt: at,
    });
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
      this.playFrom(at);
      return;
    }
    if (session.state === 'paused') {
      this.app.hideOverlay();
      session.resume();
      return;
    }
    if (this.pending) {
      this.stopTimers();
      this.app.showPause(this.unit() ? this.unitTitle(this.unit()!) : undefined);
      return;
    }
    const primary = this.app.ui.get().overlay?.actions?.find((a) => a.primary);
    if (primary) primary.run();
    else this.play();
  }

  /** Весь кусок с начала и с отсчётом. Если пролистали к другому открытому куску, то его. */
  restart() {
    const at = this.app.session.looking;
    const place = at === null ? 'here' : this.placeAt(at);
    if (typeof place === 'number') this.select(place);
    this.play({ countIn: true });
  }

  chunk(delta: number, countIn = false) {
    const at = this.app.session.looking;
    if (at !== null && this.placeAt(at) !== 'here') {
      this.chunkFrom(at, delta);
      return;
    }
    if (delta < 0 && this.backToStart(countIn)) return;
    const st = this.state.get();
    if (st.warm) {
      if (delta > 0) this.endWarmup();
      return;
    }
    if (st.hard) {
      this.exitHard();
      return;
    }
    const target = st.index + delta;
    if (target < 0 || target >= st.plan.length) return;
    if (delta > 0 && target > this.frontier()) {
      this.app.toast('Дальше откроется, когда этот кусок будет выучен');
      return;
    }
    this.goTo(target);
  }

  /** Пролистали к другому куску: стрелки считают от него. Если он закрыт, «назад» возвращает к своему. */
  private chunkFrom(at: number, delta: number) {
    const c = this.app.chunkIndexAt(measureAt(this.song, at));
    const target = delta < 0 && !this.app.atStartOf(this.app.chunkRange(c)[0]) ? c : c + delta;
    if (target < 0 || target >= this.app.chunkCount()) return;
    if (delta < 0 && this.indexOfChunk(target) > this.frontier()) this.goTo(this.state.get().index);
    else this.openChunk(target);
  }

  /** «Назад» как в плеере: из середины куска сначала на его начало, и только из самого начала на предыдущий кусок. */
  private backToStart(countIn: boolean): boolean {
    const u = this.unit();
    if (!u || this.app.atStartOf(u.from)) return false;
    const s = this.app.session;
    if (s.running || s.state === 'paused') this.play({ countIn });
    else {
      this.stopTimers();
      s.stop();
      this.seek();
      this.showIntro();
    }
    return true;
  }

  goTo(index: number) {
    if (!this.state.get().plan[index]) return;
    this.select(index);
    this.seek();
    this.showIntro();
  }

  private select(index: number) {
    this.stopTimers();
    this.app.session.stop();
    this.state.set({ index, hard: null, hardProgress: null, warm: null, warmIndex: 0, last: null });
    this.app.patchProgress({ current: this.state.get().plan[index].key });
    this.refreshHard();
  }

  openChunk(chunk: number) {
    const index = this.indexOfChunk(chunk);
    if (index < 0) return;
    if (index > this.frontier()) {
      this.app.toast('Этот кусок откроется, когда выучите предыдущие');
      return;
    }
    this.goTo(index);
  }

  setStep(i: number) {
    const u = this.unit();
    if (!u || this.state.get().warm || i < 0 || i >= u.steps.length) return;
    const p = this.progressOf(u);
    this.saveUnit(u, { ...p, step: i, streak: 0 });
    this.play();
  }

  tempo(delta: number) {
    const u = this.unit();
    if (!u) return;
    const st = this.state.get();
    const session = this.app.session;
    const next = round2(Math.max(0.3, Math.min(1.5, this.displayTempo() + delta)));
    session.setTempo(next);
    if (!st.warm && st.ahead === null && this.currentStep(u) !== 'listen') this.saveUnit(u, { ...this.progressOf(u), tempo: next });
    this.app.toast(`Темп ${formatPct(next)}`);
  }

  hand() {
    this.app.toast('В учёбе руки меняются по шагам. Свободная игра: кнопка «Свободно»');
  }

  loop() {
    this.app.toast('В учёбе кусок и так повторяется');
  }

  practiceHard(range?: [number, number]) {
    const r = range ?? this.state.get().hardList[0];
    if (!r) return;
    this.stopTimers();
    this.app.session.stop();
    const unit = makeUnit(this.song, 'hard', r[0], r[1]);
    this.state.set({ hard: unit, hardProgress: freshProgress(this.cfg().startTempo), warm: null, warmIndex: 0 });
    this.seek();
    this.showIntro();
  }

  exitHard() {
    this.stopTimers();
    this.app.session.stop();
    this.state.set({ hard: null, hardProgress: null });
    this.refreshHard();
    this.seek();
    this.showIntro();
  }

  endWarmup() {
    this.stopTimers();
    this.app.session.stop();
    this.state.set({ warm: null, warmIndex: 0 });
    this.seek();
    this.showIntro();
  }

  private onPass(stats: PassStats | null) {
    if (!this.active) return;
    const u = this.unit();
    if (!u) return;
    const st = this.state.get();
    if (st.ahead !== null) {
      this.seek();
      this.showIntro();
      return;
    }
    this.state.set({ last: stats });
    this.app.recordPass(stats, u.from, u.to, this.part);
    this.refreshHard();
    if (stats && stats.total > 0 && stats.hit + stats.wrong === 0) {
      this.app.session.seek(this.song.measures[u.from]);
      this.app.showPause('не было ни одного нажатия');
      return;
    }
    if (st.warm) {
      this.onWarmPass(stats);
      return;
    }
    if (this.part) {
      this.onPart(u, stats);
      return;
    }
    const prev = this.progressOf(u);
    const out = evaluatePass(u, prev, stats, this.cfg());
    this.saveUnit(u, out.progress);
    if (out.event === 'learned') this.onLearned(u, stats);
    else if (out.event === 'next-step') this.onNextStep(u, out.progress);
    else this.onRepeat(u, out, stats);
  }

  /** Сыграли кусок не с начала: в счёт не идёт, дальше весь кусок. */
  private onPart(u: Unit, stats: PassStats | null) {
    const acc = stats?.total ? `Точность ${formatPct(stats.accuracy)}. ` : '';
    this.app.session.seek(this.song.measures[u.from]);
    this.app.showOverlay({ title: 'Теперь с начала', detail: `${acc}Проход с середины в счёт не идёт`, compact: true });
    this.later(1500, () => this.play());
  }

  private onRepeat(u: Unit, out: PassOutcome, stats: PassStats | null) {
    const p = out.progress;
    const cfg = this.cfg();
    const need = needFor(u, this.currentStep(u), cfg);
    const acc = stats ? formatPct(stats.accuracy) : '';
    let title = `Ещё раз · ${p.streak} из ${need}`;
    let detail = stats ? (out.clean ? `Чисто: ${acc}` : `Точность ${acc}, нужно от ${formatPct(cfg.threshold)} · ${passLine(stats)}`) : undefined;
    let tone: 'good' | 'warn' | 'info' = out.clean ? 'good' : 'warn';
    if (out.event === 'tempo-up') {
      title = `Темп ${formatPct(p.tempo)}`;
      detail = `Чисто: ${acc}. Чуть быстрее.`;
      tone = 'good';
    } else if (out.event === 'tempo-down') {
      title = `Темп ${formatPct(p.tempo)}`;
      detail = `Точность ${acc}. Чуть медленнее.`;
      tone = 'warn';
    }
    this.app.session.seek(this.song.measures[u.from]);
    this.app.showOverlay({ title, detail, tone, compact: true });
    this.later(1500, () => this.play());
  }

  private onNextStep(u: Unit, p: UnitProgress) {
    const step = u.steps[p.step];
    this.app.session.seek(this.song.measures[u.from]);
    this.app.showOverlay({
      title: stepLabel(u, step),
      subtitle: `${this.unitTitle(u)} · шаг ${p.step + 1} из ${u.steps.length}`,
      detail: this.stepHint(u, step, p),
      tone: 'good',
    });
    this.later(2600, () => this.play());
  }

  private onLearned(u: Unit, stats: PassStats | null) {
    const st = this.state.get();
    const last = !st.hard && st.index >= st.plan.length - 1;
    const title =
      u.kind === 'hard'
        ? 'Трудное место отработано'
        : last
          ? 'Песня выучена'
          : u.kind === 'glue'
            ? 'Склейка готова'
            : u.kind === 'whole'
              ? 'Песня выучена'
              : `Кусок ${u.chunk + 1} выучен`;
    this.app.session.seek(this.song.measures[u.from]);
    this.app.showOverlay({
      title,
      subtitle: this.measuresText(u),
      detail: stats ? `Точность ${formatPct(stats.accuracy)} · ${passLine(stats)}` : undefined,
      stats,
      range: [u.from, u.to],
      tone: 'good',
      actions: [
        { label: last ? 'Сыграть ещё' : 'Дальше', key: 'Пробел', primary: true, run: () => (last ? this.play() : this.advance()) },
        { label: 'Ещё раз', key: 'R', run: () => this.restart() },
      ],
    });
  }

  private advance() {
    const st = this.state.get();
    if (st.hard) {
      this.exitHard();
      return;
    }
    if (st.index + 1 < st.plan.length) this.goTo(st.index + 1);
    else this.showIntro();
  }

  private onWarmPass(stats: PassStats | null) {
    const st = this.state.get();
    const warm = st.warm!;
    const i = st.warmIndex + 1;
    const acc = stats ? `Точность ${formatPct(stats.accuracy)}` : undefined;
    if (i >= warm.length) {
      this.state.set({ warm: null, warmIndex: 0 });
      this.seek();
      this.app.showOverlay({ title: 'Разминка готова', detail: acc, tone: 'good', compact: true });
      this.later(1500, () => this.showIntro());
      return;
    }
    this.state.set({ warmIndex: i });
    this.seek();
    this.app.showOverlay({ title: `Разминка · ${i + 1} из ${warm.length}`, detail: acc, compact: true });
    this.later(1500, () => this.play());
  }
}
