import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WINDOWS } from '../core/scoring';
import type { Note, Song } from '../core/types';
import { Session, type PassConfig } from './session';

// 120 BPM, 4/4: доля 0.5 с, такт 2 с, четыре такта, по ноте на каждую долю.
function song(): Song {
  const beats = Array.from({ length: 16 }, (_, i) => ({ time: i * 0.5, downbeat: i % 4 === 0 }));
  const notes: Note[] = beats.map((b, i) => ({ id: i, midi: 60 + (i % 12), time: b.time, dur: 0.4, vel: 0.8, part: 'R', measure: Math.floor(i / 4) }));
  return {
    id: 'test',
    title: 'Тест',
    composer: '',
    level: 'easy',
    builtin: true,
    bpm: 120,
    meter: [4, 4],
    notes,
    measures: [0, 2, 4, 6, 8],
    pickup: false,
    beats,
    pedal: [],
    duration: 8,
    hasFingers: false,
  };
}

const listen: PassConfig = { mode: 'listen', hands: 'both', otherHand: 'computer', from: 0, to: 4, tempo: 1, countIn: true, metronome: false };

function setup() {
  const clicks: number[] = [];
  const out = { noteOn() {}, noteOff() {}, pedal() {}, release() {}, cancel() {} };
  const session = new Session({
    out: () => out,
    clicks: () => ({ click: (wall: number) => clicks.push(wall) }),
    latencyMs: () => 0,
    windows: () => WINDOWS.normal,
  });
  session.load(song());
  return { session, clicks };
}

/** Ждём ms и даём сессии отработать свой таймер. */
const wait = (ms: number) => vi.advanceTimersByTime(ms);

describe('пауза как у видео', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
  });
  afterEach(() => vi.useRealTimers());

  it('продолжает с того же места и сразу, без отсчёта', () => {
    const { session, clicks } = setup();
    session.start(listen);
    wait(2000 + 2300); // отсчёт 2 с, потом 2.3 с песни: между долями 2.0 и 2.5
    session.pause();
    const at = session.viewTime();
    expect(at).toBeCloseTo(2.3, 1);
    expect(session.state).toBe('paused');

    wait(5000);
    expect(session.viewTime()).toBeCloseTo(at, 6);

    clicks.length = 0;
    session.resume();
    expect(session.state).toBe('playing');
    expect(session.countdown(performance.now())).toBeNull();
    wait(700);
    expect(session.viewTime()).toBeCloseTo(at + 0.7, 6);
    expect(clicks).toEqual([]);
  });

  it('пауза во время отсчёта: дальше ноты долетают сами, без щелчков', () => {
    const { session, clicks } = setup();
    session.start({ ...listen, from: 1 });
    wait(700);
    expect(session.state).toBe('countin');
    session.pause();
    expect(session.viewTime()).toBeCloseTo(0.7, 6);
    // Стоим перед вторым тактом: стрелки считают от него, а не от первого.
    expect(session.position()).toBeCloseTo(2, 6);
    clicks.length = 0;
    session.resume();
    wait(300);
    expect(session.state).toBe('playing');
    expect(session.viewTime()).toBeCloseTo(1, 6);
    expect(session.position()).toBeCloseTo(2, 6);
    wait(1500);
    expect(session.viewTime()).toBeCloseTo(2.5, 6);
    expect(clicks).toEqual([]);
  });

  it('в режиме ожидания продолжает сразу, без отсчёта', () => {
    const { session } = setup();
    session.start({ ...listen, mode: 'wait', countIn: false });
    wait(300);
    session.pause();
    const at = session.viewTime();
    session.resume();
    expect(session.state).toBe('playing');
    expect(session.viewTime()).toBeCloseTo(at, 6);
  });
});

describe('старт', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
  });
  afterEach(() => vi.useRealTimers());

  it('с отсчётом: четыре щелчка по долям, цифры меняются вместе с ними', () => {
    const { session, clicks } = setup();
    const t0 = performance.now();
    session.start(listen);
    for (const [ms, n] of [[100, 4], [600, 3], [1100, 2], [1600, 1]] as const) {
      wait(ms - (performance.now() - t0));
      expect(session.countdown(performance.now())).toBe(n);
    }
    wait(2050 - (performance.now() - t0));
    expect(session.state).toBe('playing');
    expect(session.viewTime()).toBeCloseTo(0.05, 6);
    expect(clicks.map((w) => Math.round(w - t0))).toEqual([0, 500, 1000, 1500]);
  });

  it('в темпе без отсчёта первая нота подлетает чуть больше секунды, и без щелчков', () => {
    const { session, clicks } = setup();
    session.start({ ...listen, mode: 'tempo', countIn: false, tempo: 0.5, from: 1 });
    expect(session.state).toBe('playing');
    expect(session.countdown(performance.now())).toBeNull();
    expect(session.position()).toBeCloseTo(2, 6);
    wait(1200);
    expect(session.viewTime()).toBeCloseTo(2, 6);
    expect(clicks).toEqual([]);
  });

  it('с места, куда пролистали: слушать и ждать нажатия можно сразу', () => {
    for (const mode of ['listen', 'wait'] as const) {
      const { session } = setup();
      session.start({ ...listen, mode, countIn: false, startAt: 2.5 });
      expect(session.viewTime()).toBeCloseTo(2.5, 6);
    }
  });

  it('в оценку идут только ноты после этого места', () => {
    const { session } = setup();
    let total = -1;
    session.events.on('pass', (s) => (total = s!.total));
    session.start({ ...listen, mode: 'tempo', countIn: false, to: 2, startAt: 2.5 });
    wait(5000);
    // Второй такт: доли 2.0, 2.5, 3.0 и 3.5. Первая осталась позади.
    expect(total).toBe(3);
  });
});

describe('листание', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance', 'Date'] });
  });
  afterEach(() => vi.useRealTimers());

  function paused() {
    const { session } = setup();
    session.start({ ...listen, mode: 'tempo', countIn: false });
    wait(1200 + 2300);
    session.pause();
    return { session, at: session.viewTime() };
  }

  it('двигает только картинку: вернулись к месту паузы, и проход продолжается со своим счётом', () => {
    const { session, at } = paused();
    const scorer = session.tempoScorer;
    session.look(6.5);
    expect(session.viewTime()).toBe(6.5);
    expect(session.position()).toBe(6.5);
    expect(session.hud.get()).toMatchObject({ state: 'paused', looking: true, measure: 3 });
    expect(session.isPausedAt(6.5)).toBe(false);

    session.look(at);
    expect(session.isPausedAt(at)).toBe(true);
    session.resume();
    expect(session.looking).toBeNull();
    expect(session.hud.get().looking).toBe(false);
    expect(session.tempoScorer).toBe(scorer);
    wait(500);
    expect(session.viewTime()).toBeCloseTo(at + 0.5, 6);
  });

  it('пока музыка идёт, не работает, а старт и переход его заканчивают', () => {
    const { session } = paused();
    session.look(5);
    session.start({ ...listen, countIn: false, startAt: 5 });
    expect(session.looking).toBeNull();
    session.look(1);
    expect(session.looking).toBeNull();
    session.pause();
    session.look(1);
    session.seek(4);
    expect(session.looking).toBeNull();
  });

  it('сменили руку, пока листали: паузы больше нет, а ноты остались где были', () => {
    const { session, at } = paused();
    session.look(5);
    session.forget();
    expect(session.state).toBe('idle');
    expect(session.viewTime()).toBe(5);
    expect(session.isPausedAt(at)).toBe(false);
  });
});
