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
  const pressed = useRef<number | null>(null);
  const view = useStore(app.view);
  const settings = useStore(app.settings);
  const midi = useStore(app.midi.state);
  const heat = useStore(app.heat);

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
      lookahead: settings.lookahead,
      keyLabels: midi.status === 'connected' ? null : computerKeyLabels(view.keysBase),
      chunkStarts: view.boundaries,
      heat: heat.measures,
    };
  }, [view, settings, midi.status, heat]);

  useEffect(() => {
    requestAnimationFrame(() => rendererRef.current?.refreshPalette());
  }, [settings.theme]);

  const point = (e: React.PointerEvent) => {
    const rect = canvasRef.current!.getBoundingClientRect();
    return rendererRef.current?.keyAtPoint(e.clientX - rect.left, e.clientY - rect.top) ?? null;
  };

  const press = (midi: number | null) => {
    if (pressed.current === midi) return;
    if (pressed.current !== null) app.handleInput({ type: 'off', midi: pressed.current, vel: 0, wall: performance.now(), source: 'mouse' });
    pressed.current = midi;
    if (midi !== null) app.handleInput({ type: 'on', midi, vel: 0.7, wall: performance.now(), source: 'mouse' });
  };

  return (
    <div className="stage" ref={wrapRef}>
      <canvas
        ref={canvasRef}
        onPointerDown={(e) => {
          const k = point(e);
          if (k === null) return;
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          void app.audio.unlock();
          press(k);
        }}
        onPointerMove={(e) => {
          const k = point(e);
          if (rendererRef.current) rendererRef.current.hover = k;
          if (pressed.current !== null && k !== null) press(k);
        }}
        onPointerUp={() => press(null)}
        onPointerCancel={() => press(null)}
        onPointerLeave={() => {
          if (rendererRef.current) rendererRef.current.hover = null;
        }}
      />
      <OverlayView />
    </div>
  );
}
