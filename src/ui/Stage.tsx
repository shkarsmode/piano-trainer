import { useEffect, useRef } from 'react';
import { app } from '../app/app';
import { computerKeyLabels } from '../core/computerKeys';
import { Renderer } from '../engine/renderer';
import { useStore } from '../engine/store';
import { OverlayView } from './OverlayView';

export function Stage() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<Renderer | null>(null);
  /** Кто какую клавишу держит: у каждого пальца своя, поэтому аккорды работают и на экране. */
  const pressed = useRef(new Map<number, number>());
  const tap = useRef<{ id: number; x: number; y: number } | null>(null);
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
    const ro = new ResizeObserver(() => r.resize(wrap.clientWidth, wrap.clientHeight));
    ro.observe(wrap);
    r.resize(wrap.clientWidth, wrap.clientHeight);
    r.start();
    return () => {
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

  const point = (e: React.PointerEvent) => {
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

  const release = (e: React.PointerEvent) => {
    hold(e.pointerId, null);
    const t = tap.current;
    if (t?.id !== e.pointerId) return;
    tap.current = null;
    // Касание нот ставит на паузу и продолжает, как у видео.
    if (e.type === 'pointerup' && Math.hypot(e.clientX - t.x, e.clientY - t.y) < 12) app.toggle();
  };

  return (
    <div className="stage" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        onPointerDown={(e) => {
          const k = point(e);
          if (k === null) {
            if (compact || e.pointerType !== 'mouse') tap.current = { id: e.pointerId, x: e.clientX, y: e.clientY };
            return;
          }
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          void app.audio.unlock();
          hold(e.pointerId, k);
        }}
        onPointerMove={(e) => {
          // Палец держит свою клавишу, пока не поднимется: дрогнул, и соседняя не сработает.
          if (e.pointerType !== 'mouse') return;
          const k = point(e);
          if (rendererRef.current) rendererRef.current.hover = k;
          if (pressed.current.has(e.pointerId) && k !== null) hold(e.pointerId, k);
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={() => {
          if (rendererRef.current) rendererRef.current.hover = null;
        }}
      />
      <OverlayView />
    </div>
  );
}
