import { useEffect, useRef } from 'react';
import { app } from '../app/app';
import { computerKeyLabels } from '../core/computerKeys';
import { Renderer } from '../engine/renderer';
import { useStore } from '../engine/store';
import { OverlayView } from './OverlayView';

/** Меньше этого палец просто дрогнул, больше уже листает. Мышь точнее. */
const SLOP = { touch: 9, mouse: 4 };
/** По этому куску движения считаем скорость броска. */
const SPEED_MS = 90;
/** Быстрее, в пикселях за мс, не бросаем: дальше нескольких экранов ноты не улетают. */
const MAX_SPEED = 4;
/** Строка колеса в пикселях: так его меряет Firefox. */
const WHEEL_LINE = 33;

/** Палец или мышь на нотах. */
interface Grip {
  id: number;
  x: number;
  y: number;
  slop: number;
  /** Отпустят на том же месте: это пауза или «дальше». */
  tap: boolean;
  /** Докуда уже довели ноты. null, пока не сдвинулись. */
  last: number | null;
  trail: Array<{ y: number; t: number }>;
}

function speed(g: Grip, now: number): number {
  const trail = g.trail.filter((p) => now - p.t <= SPEED_MS);
  if (trail.length < 2) return 0;
  const a = trail[0];
  const b = trail[trail.length - 1];
  const v = (b.y - a.y) / Math.max(16, b.t - a.t);
  return Math.max(-MAX_SPEED, Math.min(MAX_SPEED, v));
}

export function Stage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<Renderer | null>(null);
  /** Кто какую клавишу держит: у каждого пальца своя, поэтому аккорды работают и на экране. */
  const pressed = useRef(new Map<number, number>());
  const grip = useRef<Grip | null>(null);
  const view = useStore(app.view);
  const settings = useStore(app.settings);
  const midi = useStore(app.midi.state);
  const heat = useStore(app.heat);
  const { compact, touch } = useStore(app.screen);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const wrap = wrapRef.current!;
    const r = new Renderer(canvas, app.session);
    rendererRef.current = r;
    app.look.scale = () => r.secondsPerPixel();
    const ro = new ResizeObserver(() => r.resize(wrap.clientWidth, wrap.clientHeight));
    ro.observe(wrap);
    r.resize(wrap.clientWidth, wrap.clientHeight);
    r.start();
    // Колесо листает ноты, где бы ни был курсор: в плеере больше нечего прокручивать.
    const area = wrap.closest<HTMLElement>('.player') ?? wrap;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || !e.deltaY || (e.target as Element).closest('[data-long]')) return;
      e.preventDefault();
      app.look.wheel(e.deltaY * (e.deltaMode === 1 ? WHEEL_LINE : e.deltaMode === 2 ? wrap.clientHeight : 1));
    };
    area.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      area.removeEventListener('wheel', onWheel);
      ro.disconnect();
      r.stop();
      rendererRef.current = null;
    };
  }, []);

  useEffect(() => {
    const r = rendererRef.current;
    if (!r) return;
    r.setRange(view.range[0], view.range[1]);
    r.opts = {
      names: settings.names,
      fingers: settings.fingers,
      pedal: settings.pedal,
      lookahead: compact ? settings.lookaheadPhone : settings.lookahead,
      keyLabels: midi.status === 'connected' || touch ? null : computerKeyLabels(view.keysBase),
      chunkStarts: view.boundaries,
      heat: heat.measures,
    };
  }, [view, settings, midi.status, heat, compact, touch]);

  useEffect(() => {
    requestAnimationFrame(() => rendererRef.current?.refreshPalette());
  }, [settings.theme]);

  /** Клавиша под курсором. Карточки и плашки лежат сверху, под ними клавиш нет. */
  const keyUnder = (e: React.PointerEvent) => {
    if (e.target !== canvasRef.current) return null;
    const rect = canvasRef.current!.getBoundingClientRect();
    return rendererRef.current?.keyAtPoint(e.clientX - rect.left, e.clientY - rect.top) ?? null;
  };

  const hold = (id: number, midi: number | null) => {
    const held = pressed.current;
    const cur = held.get(id) ?? null;
    if (cur === midi) return;
    held.delete(id);
    const others = new Set(held.values());
    if (cur !== null && !others.has(cur)) app.handleInput({ type: 'off', midi: cur, vel: 0, wall: performance.now(), source: 'mouse' });
    if (midi === null) return;
    held.set(id, midi);
    if (!others.has(midi)) app.handleInput({ type: 'on', midi, vel: 0.7, wall: performance.now(), source: 'mouse' });
  };

  const down = (e: React.PointerEvent) => {
    const k = keyUnder(e);
    if (k !== null) {
      canvasRef.current!.setPointerCapture(e.pointerId);
      void app.audio.unlock();
      hold(e.pointerId, k);
      return;
    }
    if (e.button !== 0 || grip.current || (e.target as Element).closest('[data-long]')) return;
    const mouse = e.pointerType === 'mouse';
    const rolling = app.look.stopRolling();
    grip.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      slop: mouse ? SLOP.mouse : SLOP.touch,
      tap: !rolling && e.target === canvasRef.current && (compact || !mouse),
      last: null,
      trail: [],
    };
  };

  const move = (e: React.PointerEvent) => {
    const g = grip.current;
    // Кнопку мыши отпустили где-то в стороне.
    if (g?.id === e.pointerId && e.pointerType === 'mouse' && !e.buttons) up(e);
    else if (g?.id === e.pointerId) {
      if (g.last === null) {
        const dy = e.clientY - g.y;
        if (Math.abs(dy) < g.slop) return;
        if (!app.look.grab()) {
          grip.current = null;
          return;
        }
        // Дальше движение идёт сюда, даже если под пальцем была карточка, а она уже ушла.
        wrapRef.current!.setPointerCapture(e.pointerId);
        g.last = g.y + Math.sign(dy) * g.slop;
      }
      g.trail = [...g.trail.filter((p) => e.timeStamp - p.t <= SPEED_MS), { y: e.clientY, t: e.timeStamp }];
      app.look.drag(e.clientY - g.last);
      g.last = e.clientY;
      return;
    }
    // Палец держит свою клавишу, пока не поднимется: дрогнул, и соседняя не сработает.
    if (e.pointerType !== 'mouse') return;
    const k = keyUnder(e);
    if (rendererRef.current) rendererRef.current.hover = k;
    canvasRef.current!.style.cursor = k === null ? '' : 'pointer';
    if (pressed.current.has(e.pointerId) && k !== null) hold(e.pointerId, k);
  };

  const up = (e: React.PointerEvent) => {
    hold(e.pointerId, null);
    const g = grip.current;
    if (g?.id !== e.pointerId) return;
    grip.current = null;
    // Касание нот ставит на паузу и продолжает, как у видео.
    if (g.last === null && g.tap && e.type === 'pointerup' && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 12) app.toggle();
    else app.look.release(g.last === null || e.type !== 'pointerup' ? 0 : speed(g, e.timeStamp));
  };

  return (
    <div
      className="stage"
      ref={wrapRef}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={() => {
        if (rendererRef.current) rendererRef.current.hover = null;
      }}
    >
      <canvas ref={canvasRef} />
      <OverlayView />
    </div>
  );
}
