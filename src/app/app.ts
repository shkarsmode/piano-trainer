import { autoChunks, chunkIndexAt, chunkRanges, normalize } from '../core/chunks';
import { bestBase, computerKeyMidi, DEFAULT_BASE, keyCode } from '../core/computerKeys';
import { fitRange } from '../core/keyboard';
import type { buildSong, MidiAnalysis } from '../core/midiImport';
import { pitchLabel } from '../core/music';
import { findRepeats, type ChunkRepeats } from '../core/repeats';
import { WINDOWS, type PassStats } from '../core/scoring';
import type { Hand, Note, Song } from '../core/types';
import { dbAll, dbDelete, dbGet, dbPut } from '../data/db';
import { builtinSongs } from '../data/songs';
import { AudioEngine } from '../engine/audio';
import { MidiManager } from '../engine/midi';
import { ComputerClick, ComputerOut, PianoClick, PianoOut } from '../engine/outputs';
import { Session, type HandSel } from '../engine/session';
import { Store } from '../engine/store';
import type { ClickOut, PlayEvent, SoundOut } from '../engine/types';
import { Calibration } from './calibration';
import { FreeController } from './free';
import { LearnController } from './learn';
import { updateMeasureStats } from './learnPlan';
import { LookController } from './look';
import { dayKey, loadAllProgress, loadDays, loadProgress, saveDay, saveProgress, type SongProgress } from './progress';
import type { RepeatContext, RepeatRow } from './repeatText';
import { watchScreen } from './screen';
import { DEFAULT_SETTINGS, type Settings } from './settings';
import { keepScreenOn } from './wakeLock';

export type Screen = 'library' | 'player';
export type PlayerMode = 'learn' | 'free';
export type Panel = null | 'settings' | 'device' | 'menu' | 'chunks' | 'import';

export interface OverlayAction {
  label: string;
  key?: string;
  primary?: boolean;
  run: () => void;
}

export interface Overlay {
  title: string;
  subtitle?: string;
  /** Было ли это в песне раньше и будет ли ещё. */
  repeats?: RepeatRow[];
  detail?: string;
  hint?: string;
  tone?: 'info' | 'good' | 'warn';
  stats?: PassStats | null;
  range?: [number, number];
  compact?: boolean;
  /** Маленькая плашка сверху вместо карточки, ноты под ней видно: пауза или «готово к старту». */
  pill?: 'pause' | 'start';
  actions?: OverlayAction[];
}

export interface UiState {
  screen: Screen;
  songId: string | null;
  playerMode: PlayerMode;
  panel: Panel;
  overlay: Overlay | null;
  toast: { text: string; id: number } | null;
}

export interface ViewState {
  range: [number, number];
  keysBase: number;
  boundaries: number[];
  /** Повторы для каждого куска, в том же порядке, что и boundaries. */
  repeats: ChunkRepeats[];
}

/** Что сейчас играем: такты и руки. */
export interface Focus {
  from: number;
  to: number;
  hands: HandSel;
}

interface Controller {
  focus(): Focus | null;
  toggle(): void;
  /** Заново, с отсчётом. */
  restart(): void;
  /** countIn: если это возврат в начало куска и музыка пойдёт сразу, то с отсчётом. */
  chunk(delta: number, countIn?: boolean): void;
  /** На месте t компьютер играет сам, а мы слушаем. */
  listensAt(t: number): boolean;
  tempo(delta: number): void;
  hand(): void;
  loop(): void;
  stopTimers(): void;
}

export class App {
  readonly settings = new Store<Settings>(DEFAULT_SETTINGS);
  readonly screen = watchScreen();
  readonly ui = new Store<UiState>({
    screen: 'library',
    songId: null,
    playerMode: 'learn',
    panel: null,
    overlay: null,
    toast: null,
  });
  readonly view = new Store<ViewState>({ range: [48, 84], keysBase: DEFAULT_BASE, boundaries: [0], repeats: [] });
  readonly library = new Store<{ songs: Song[]; ready: boolean }>({ songs: [], ready: false });
  readonly heat = new Store<{ measures: Record<number, number> | null }>({ measures: null });
  readonly progress = new Store<{ data: SongProgress | null }>({ data: null });
  readonly records = new Store<{ days: Record<string, number>; songs: Record<string, SongProgress> }>({ days: {}, songs: {} });
  readonly importing = new Store<{ analysis: MidiAnalysis | null; build: typeof buildSong | null }>({ analysis: null, build: null });
  readonly audio = new AudioEngine();
  readonly midi = new MidiManager({ input: null, output: null });
  readonly session: Session;
  readonly free: FreeController;
  readonly learn: LearnController;
  readonly look: LookController;
  readonly calibration: Calibration;
  private readonly computerOut: ComputerOut;
  private readonly inputOut: ComputerOut;
  private readonly pianoOut: PianoOut;
  private readonly inputPiano: PianoOut;
  private readonly computerClick: ComputerClick;
  private readonly pianoClick: PianoClick;
  private readonly keysDown = new Map<string, number>();
  private readonly controlKeys = new Set<number>();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private progressTimer: ReturnType<typeof setTimeout> | undefined;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;
  private toastId = 0;
  private opening = 0;

  constructor() {
    this.computerOut = new ComputerOut(this.audio);
    this.inputOut = new ComputerOut(this.audio);
    const vel = () => 0.55 + 0.45 * this.settings.get().volume;
    this.pianoOut = new PianoOut(this.midi, vel, () => this.session.cfg?.mode === 'listen');
    this.inputPiano = new PianoOut(this.midi, vel, () => false);
    this.computerClick = new ComputerClick(this.audio);
    this.pianoClick = new PianoClick(this.midi, () => 0.6 + 0.4 * this.settings.get().clickVolume);
    this.session = new Session({
      out: () => this.playbackOut(),
      clicks: () => this.clickOut(),
      latencyMs: () => this.settings.get().latencyMs,
      windows: () => WINDOWS[this.settings.get().strictness],
    });
    this.midi.onEvent = (e) => this.handleInput(e);
    this.midi.onPrefs = (p) => this.updateSettings({ midiInput: p.input, midiOutput: p.output });
    this.free = new FreeController(this);
    this.learn = new LearnController(this);
    this.look = new LookController(this);
    this.calibration = new Calibration(() => this.clickOut());
    keepScreenOn(this.session);
    // На телефоне клавиши подстраиваются под то, что сейчас играем.
    const follow = () => {
      if (this.screen.get().compact) this.refreshView();
    };
    this.learn.state.subscribe(follow);
    this.free.state.subscribe(follow);
    this.progress.subscribe(follow);
    this.screen.subscribe(() => this.refreshView());
  }

  clickOut(): ClickOut {
    return this.settings.get().clickOutput === 'piano' && this.midi.hasOutput ? this.pianoClick : this.computerClick;
  }

  private pianoPlayback() {
    return this.settings.get().output === 'piano' && this.midi.hasOutput;
  }

  playbackOut(): SoundOut {
    return this.pianoPlayback() ? this.pianoOut : this.computerOut;
  }

  async init() {
    const saved = await dbGet<Partial<Settings>>('kv', 'settings');
    if (saved) this.settings.set({ ...DEFAULT_SETTINGS, ...saved });
    const s = this.settings.get();
    this.applyTheme();
    this.audio.setVolume(s.volume);
    this.audio.setClickVolume(s.clickVolume);
    this.midi.setPrefs({ input: s.midiInput, output: s.midiOutput });
    void this.midi.init();
    void this.audio.load();
    const [user, songs, days] = await Promise.all([dbAll<Song>('songs'), loadAllProgress(), loadDays()]);
    this.library.set({ songs: [...builtinSongs(), ...user.filter((x) => x?.id && x.notes?.length)], ready: true });
    this.records.set({ songs, days });
    setInterval(() => this.flushPractice(), 10000);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.session.running) this.toggle();
      if (document.hidden) this.flushPractice();
    });
    window.addEventListener('pagehide', () => this.flushPractice());
  }

  updateSettings(patch: Partial<Settings>) {
    const prev = this.settings.get();
    this.settings.set(patch);
    const s = this.settings.get();
    if (patch.theme && patch.theme !== prev.theme) this.applyTheme();
    if (patch.volume !== undefined) this.audio.setVolume(s.volume);
    if (patch.clickVolume !== undefined) this.audio.setClickVolume(s.clickVolume);
    if (patch.fullKeyboard !== undefined || patch.keysBase !== undefined) this.refreshView();
    if (patch.chunkSize !== undefined && patch.chunkSize !== prev.chunkSize && !this.progress.get().data?.boundaries) {
      this.refreshChunks();
      if (this.ui.get().screen === 'player' && this.ui.get().playerMode === 'learn') this.learn.replan();
    }
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void dbPut('kv', 'settings', this.settings.get()), 300);
  }

  applyTheme() {
    const theme = this.settings.get().theme;
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('pt-theme', theme);
    } catch {
      /* без localStorage тема просто применится после загрузки */
    }
  }

  findSong(id: string) {
    return this.library.get().songs.find((s) => s.id === id) ?? null;
  }

  ctrl(): Controller {
    return this.ui.get().playerMode === 'learn' ? this.learn : this.free;
  }

  async openSong(id: string, mode?: PlayerMode) {
    const song = this.findSong(id);
    if (!song) return;
    const ticket = ++this.opening;
    this.flushPractice();
    this.free.stopTimers();
    this.learn.stopTimers();
    const data = this.records.get().songs[id] ?? (await loadProgress(id));
    if (ticket !== this.opening) return;
    this.session.load(song);
    this.progress.set({ data: { ...data } });
    this.heat.set({ measures: data.measureStats });
    this.ui.set({ screen: 'player', songId: id, panel: null, overlay: null, playerMode: mode ?? this.ui.get().playerMode });
    this.refreshChunks();
    this.refreshView();
    this.free.reset();
    if (this.ui.get().playerMode === 'learn') this.learn.enter(true);
    else this.showFreeIntro();
    this.patchProgress({ lastPlayed: Date.now() });
    void dbPut('kv', 'lastSong', id);
  }

  showFreeIntro() {
    const song = this.session.song;
    if (!song) return;
    this.showOverlay({
      title: 'Свободная игра',
      subtitle: song.title,
      detail: 'Свой режим, рука, темп и петля. Протяните по полосе сверху, чтобы выбрать такты для петли.',
      hint: 'space',
    });
  }

  setPlayerMode(mode: PlayerMode) {
    if (this.ui.get().playerMode === mode) return;
    this.free.stopTimers();
    this.learn.stopTimers();
    this.session.stop();
    this.ui.set({ playerMode: mode, overlay: null });
    if (mode === 'learn') this.learn.enter(false);
    else {
      this.free.reset();
      this.showFreeIntro();
    }
    this.refreshView();
  }

  closeSong() {
    this.opening++;
    this.free.stopTimers();
    this.learn.stopTimers();
    this.session.stop();
    this.flushPractice();
    this.saveProgressNow();
    this.progress.set({ data: null });
    this.heat.set({ measures: null });
    this.ui.set({ screen: 'library', songId: null, panel: null, overlay: null });
  }

  patchProgress(patch: Partial<SongProgress> | ((p: SongProgress) => Partial<SongProgress>)) {
    const cur = this.progress.get().data;
    if (!cur) return;
    const next: SongProgress = { ...cur, ...(typeof patch === 'function' ? patch(cur) : patch) };
    this.progress.set({ data: next });
    this.records.set((r) => ({ songs: { ...r.songs, [next.songId]: next } }));
    clearTimeout(this.progressTimer);
    this.progressTimer = setTimeout(() => this.saveProgressNow(), 400);
  }

  private saveProgressNow() {
    clearTimeout(this.progressTimer);
    const data = this.progress.get().data;
    if (data) void saveProgress(data);
  }

  refreshChunks() {
    const song = this.session.song;
    if (!song) return;
    const total = song.measures.length - 1;
    const custom = this.progress.get().data?.boundaries;
    const valid = custom && custom.length > 0 && custom.every((m) => Number.isInteger(m) && m >= 0 && m < total);
    const boundaries = valid ? normalize(custom, total) : autoChunks(song, this.settings.get().chunkSize);
    this.view.set({ boundaries, repeats: findRepeats(song, boundaries) });
  }

  setBoundaries(boundaries: number[] | null) {
    const song = this.session.song;
    if (!song) return;
    this.patchProgress({ boundaries: boundaries ? normalize(boundaries, song.measures.length - 1) : null });
    this.refreshChunks();
    if (this.ui.get().playerMode === 'learn') this.learn.replan();
    else {
      this.free.stopTimers();
      this.session.stop();
      this.free.setAB(null);
    }
  }

  /** Какие клавиши на экране. На телефоне только нужные сейчас: чем их меньше, тем они крупнее. */
  refreshView() {
    const song = this.session.song;
    if (!song) return;
    const s = this.settings.get();
    const { compact, portrait } = this.screen.get();
    const midis = (compact ? this.focusNotes(song) : song.notes).map((n) => n.midi);
    const next: [number, number] = s.fullKeyboard ? [21, 108] : fitRange(Math.min(...midis), Math.max(...midis), compact && portrait ? 10 : 15, compact);
    const cur = this.view.get().range;
    const range = cur[0] === next[0] && cur[1] === next[1] ? cur : next;
    const userMidis = song.notes.filter((n) => n.part !== 'bg').map((n) => n.midi);
    this.view.set({ range, keysBase: s.keysBase ?? bestBase(userMidis) });
  }

  private focusNotes(song: Song): Note[] {
    const f = this.ctrl().focus();
    if (!f) return song.notes;
    const within = (n: Note, from: number, to: number) => n.time >= song.measures[from] - 1e-6 && n.time < song.measures[to] - 1e-6;
    const { seen } = this.look;
    const mine = song.notes.filter((n) => {
      if (within(n, f.from, f.to)) return f.hands === 'both' ? n.part !== 'bg' : n.part === f.hands;
      // Листаем: из других кусков нужны обе руки.
      return !!seen && n.part !== 'bg' && within(n, seen[0], seen[1]);
    });
    return mine.length ? mine : song.notes;
  }

  chunkCount() {
    return this.view.get().boundaries.length;
  }

  chunkRange(i: number): [number, number] {
    const song = this.session.song!;
    const ranges = chunkRanges(this.view.get().boundaries, song.measures.length - 1);
    return ranges[Math.max(0, Math.min(ranges.length - 1, i))];
  }

  chunkIndexAt(measure: number) {
    return chunkIndexAt(this.view.get().boundaries, measure);
  }

  repeatsOf(chunk: number): ChunkRepeats | null {
    return this.view.get().repeats[chunk] ?? null;
  }

  repeatContext(): RepeatContext {
    const song = this.session.song!;
    const ranges = chunkRanges(this.view.get().boundaries, song.measures.length - 1);
    const units = this.progress.get().data?.units ?? {};
    return { song, ranges, learned: (i) => !!units[`chunk:${ranges[i][0]}-${ranges[i][1]}`]?.learned };
  }

  availableHands(): HandSel[] {
    const song = this.session.song;
    if (!song) return ['both'];
    const has = (h: Hand) => song.notes.some((n) => n.part === h);
    const res: HandSel[] = [];
    if (has('R') && has('L')) res.push('both');
    if (has('R')) res.push('R');
    if (has('L')) res.push('L');
    return res.length ? res : ['both'];
  }

  /** part: сыграли не с начала, а с места, куда пролистали. Ошибки по тактам запоминаем, а в рекорды это не идёт. */
  recordPass(stats: PassStats | null, from: number, to: number, part = false) {
    if (!stats) return;
    const clean = stats.accuracy >= this.settings.get().threshold;
    const record = stats.mode === 'tempo' && !part;
    this.patchProgress((sp) => ({
      measureStats: updateMeasureStats(sp.measureStats, stats, from, to),
      bestTempo: record && clean ? Math.max(sp.bestTempo, stats.tempo) : sp.bestTempo,
      bestAccuracy: record ? Math.max(sp.bestAccuracy, stats.accuracy) : sp.bestAccuracy,
      lastPlayed: Date.now(),
    }));
    this.heat.set({ measures: this.progress.get().data?.measureStats ?? null });
  }

  async addUserSong(song: Song) {
    await dbPut('songs', song.id, song);
    this.library.set((l) => ({ songs: [...l.songs.filter((s) => s.id !== song.id), song] }));
  }

  async importFile(file: File) {
    if (!/\.(mid|midi|kar)$/i.test(file.name) && !/midi/i.test(file.type)) {
      this.toast('Нужен MIDI-файл (.mid или .midi)');
      return;
    }
    if (file.size > 8_000_000) {
      this.toast('Файл слишком большой для MIDI');
      return;
    }
    try {
      const mod = await import('../core/midiImport');
      const analysis = mod.analyzeMidi(new Uint8Array(await file.arrayBuffer()), file.name);
      if (!analysis.tracks.some((t) => t.notes > 0)) throw new Error('empty');
      this.importing.set({ analysis, build: mod.buildSong });
      this.ui.set({ panel: 'import' });
    } catch (e) {
      console.warn(e);
      this.toast((e as Error).message === 'empty' ? 'В файле нет нот' : 'Не удалось прочитать MIDI-файл');
    }
  }

  async deleteUserSong(id: string) {
    await Promise.all([dbDelete('songs', id), dbDelete('progress', id)]);
    this.library.set((l) => ({ songs: l.songs.filter((s) => s.id !== id) }));
    this.records.set((r) => {
      const songs = { ...r.songs };
      delete songs[id];
      return { songs };
    });
  }

  showOverlay(o: Overlay | null) {
    this.ui.set({ overlay: o });
  }

  /** Пауза не закрывает ноты: только плашка сверху, по ней можно нажать, чтобы продолжить. */
  showPause(note?: string) {
    this.showOverlay({ title: 'Пауза', subtitle: note, pill: 'pause' });
  }

  /** Стоим в самом начале такта measure, с запасом в полдоли. Тогда «назад» ведёт на предыдущий кусок, а не на начало этого. */
  atStartOf(measure: number): boolean {
    const s = this.session;
    const start = s.song!.measures[measure];
    return s.position() <= start + 0.5 * s.countInfo(start).beat;
  }

  hideOverlay() {
    if (this.ui.get().overlay) this.ui.set({ overlay: null });
  }

  /** Взялись листать ноты: музыка встаёт, сама больше не начнётся, плашка и короткое сообщение уходят. */
  hush() {
    this.ctrl().stopTimers();
    this.session.pause();
    const o = this.ui.get().overlay;
    if (o?.pill || o?.compact) this.hideOverlay();
  }

  toast(text: string) {
    clearTimeout(this.toastTimer);
    this.ui.set({ toast: { text, id: ++this.toastId } });
    this.toastTimer = setTimeout(() => this.ui.set({ toast: null }), 1600);
  }

  openPanel(panel: Panel) {
    if (panel && this.session.running) this.toggle();
    this.ui.set({ panel });
  }

  toggle() {
    void this.audio.unlock();
    this.ctrl().toggle();
  }

  restart() {
    void this.audio.unlock();
    this.ctrl().restart();
  }

  testSound(target: 'computer' | 'piano') {
    void this.audio.unlock();
    const out: SoundOut = target === 'piano' ? this.inputPiano : this.inputOut;
    const t0 = performance.now() + 80;
    [60, 64, 67, 72].forEach((m, i) => {
      out.noteOn(m, 0.55, t0 + i * 170);
      out.noteOff(m, t0 + i * 170 + (i === 3 ? 700 : 160));
    });
  }

  private pianoCommand(ev: PlayEvent): boolean {
    if (ev.type === 'pedal' || ev.source !== 'midi' || ev.midi > 23) return false;
    if (ev.type === 'off') return this.controlKeys.delete(ev.midi);
    const song = this.session.song;
    if (!this.settings.get().pianoControl || !song || this.ui.get().screen !== 'player' || this.ui.get().panel) return false;
    if (song.notes.some((n) => n.midi <= 23)) return false;
    this.controlKeys.add(ev.midi);
    void this.audio.unlock();
    if (ev.midi === 21) this.restart();
    else if (ev.midi === 22) this.toggle();
    else this.ctrl().chunk(1);
    return true;
  }

  handleInput(ev: PlayEvent) {
    if (this.calibration.active) {
      if (ev.type === 'on') this.calibration.press(ev.wall);
      return;
    }
    if (this.pianoCommand(ev)) return;
    if (ev.type !== 'pedal' && ev.source !== 'midi') {
      const out: SoundOut = this.pianoPlayback() ? this.inputPiano : this.inputOut;
      if (ev.type === 'on') out.noteOn(ev.midi, ev.vel, ev.wall);
      else out.noteOff(ev.midi, ev.wall);
    }
    this.session.input(ev);
  }

  flushPractice() {
    const ms = this.session.takeActiveMs();
    if (ms < 500) return;
    const day = dayKey();
    const total = (this.records.get().days[day] ?? 0) + ms;
    this.records.set((r) => ({ days: { ...r.days, [day]: total } }));
    void saveDay(day, total);
    if (this.progress.get().data) this.patchProgress((sp) => ({ totalMs: sp.totalMs + ms }));
  }

  onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const target = e.target instanceof Element ? e.target : null;
    const ui = this.ui.get();
    const code = keyCode(e);
    if (code === 'Escape') {
      e.preventDefault();
      if (ui.panel) this.ui.set({ panel: null });
      else if (ui.screen === 'player') this.openPanel('menu');
      return;
    }
    if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (this.calibration.active) {
      e.preventDefault();
      if (!e.repeat) this.calibration.press(e.timeStamp || performance.now());
      return;
    }
    if (target?.closest('button') && (code === 'Space' || code === 'Enter')) return;
    void this.audio.unlock();
    if (ui.screen !== 'player' || ui.panel) return;
    if (!e.repeat) {
      const midi = computerKeyMidi(code, this.view.get().keysBase);
      if (midi !== null) {
        e.preventDefault();
        if (this.keysDown.has(code)) return;
        this.keysDown.set(code, midi);
        this.handleInput({ type: 'on', midi, vel: 0.7, wall: performance.now(), source: 'keys' });
        return;
      }
    }
    const ctrl = this.ctrl();
    // Пока листаем, карточки не видно: её кнопки клавишами не нажать.
    const actions = this.session.looking === null ? ui.overlay?.actions : undefined;
    switch (code) {
      case 'Space':
        e.preventDefault();
        if (!e.repeat) this.toggle();
        break;
      case 'KeyR':
        if (!e.repeat) {
          const again = actions?.find((a) => a.key === 'R');
          if (again) again.run();
          else ctrl.restart();
        }
        break;
      case 'ArrowLeft':
        e.preventDefault();
        if (!e.repeat) ctrl.chunk(-1);
        break;
      case 'ArrowRight':
        e.preventDefault();
        if (!e.repeat) ctrl.chunk(1);
        break;
      case 'Equal':
      case 'NumpadAdd':
        e.preventDefault();
        ctrl.tempo(0.05);
        break;
      case 'Minus':
      case 'NumpadSubtract':
        e.preventDefault();
        ctrl.tempo(-0.05);
        break;
      case 'KeyH':
        if (!e.repeat) ctrl.hand();
        break;
      case 'KeyL':
        if (!e.repeat) ctrl.loop();
        break;
      case 'ArrowUp':
      case 'ArrowDown': {
        e.preventDefault();
        const base = this.view.get().keysBase + (code === 'ArrowUp' ? 12 : -12);
        if (base >= 28 && base <= 76) {
          this.updateSettings({ keysBase: base });
          this.toast(`Клавиатура компьютера: Z = ${pitchLabel(base)}`);
        }
        break;
      }
      case 'Enter': {
        const primary = actions?.find((a) => a.primary);
        if (primary) {
          e.preventDefault();
          primary.run();
        }
        break;
      }
    }
  };

  onKeyUp = (e: KeyboardEvent) => {
    const code = keyCode(e);
    const midi = this.keysDown.get(code);
    if (midi === undefined) return;
    this.keysDown.delete(code);
    this.handleInput({ type: 'off', midi, vel: 0, wall: performance.now(), source: 'keys' });
  };

  releaseAllKeys() {
    for (const [code, midi] of this.keysDown) {
      this.keysDown.delete(code);
      this.handleInput({ type: 'off', midi, vel: 0, wall: performance.now(), source: 'keys' });
    }
  }
}

export const app = new App();
