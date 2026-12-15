import { useEffect, useRef, useState } from 'react';
import { app } from '../app/app';
import { chunkRanges } from '../core/chunks';
import { measureAt, measureLabel } from '../core/types';
import { useStore } from '../engine/store';

export interface SegmentState {
  learned?: boolean;
  current?: boolean;
  partial?: boolean;
}

export function ProgressBar({ segments, onSeek, onSelect, selection }: {
  segments?: SegmentState[];
  onSeek: (measure: number) => void;
  onSelect?: (range: [number, number]) => void;
  selection: [number, number] | null;
}) {
  const song = app.session.song!;
  const view = useStore(app.view);
  const heat = useStore(app.heat);
  const barRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<[number, number] | null>(null);
  const total = song.measures.length - 1;
  const t0 = song.measures[0];
  const span = song.measures[total] - t0 || 1;
  const pos = (m: number) => ((song.measures[m] - t0) / span) * 100;

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const t = app.session.clock.now(performance.now());
      if (headRef.current) headRef.current.style.left = `${Math.max(0, Math.min(100, ((t - t0) / span) * 100))}%`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [t0, span]);

  const measureAtX = (clientX: number) => {
    const r = barRef.current!.getBoundingClientRect();
    const f = Math.max(0, Math.min(0.99999, (clientX - r.left) / r.width));
    return measureAt(song, t0 + f * span);
  };

  const ranges = chunkRanges(view.boundaries, total);
  const sel = drag ? ([Math.min(drag[0], drag[1]), Math.max(drag[0], drag[1]) + 1] as [number, number]) : selection;
  const heatCells = heat.measures
    ? Object.entries(heat.measures)
        .map(([m, v]) => [Number(m), v] as const)
        .filter(([m, v]) => v >= 0.2 && m < total)
    : [];

  return (
    <div className="progress" title="Клик: перейти к такту. Протянуть: выбрать петлю">
      <div
        className="progress-bar"
        ref={barRef}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          const m = measureAtX(e.clientX);
          setDrag([m, m]);
        }}
        onPointerMove={(e) => {
          if (!drag) return;
          const m = measureAtX(e.clientX);
          if (m !== drag[1]) setDrag([drag[0], m]);
        }}
        onPointerUp={() => {
          if (!drag) return;
          const [a, b] = drag;
          setDrag(null);
          if (a === b || !onSelect) onSeek(a);
          else onSelect([Math.min(a, b), Math.max(a, b) + 1]);
        }}
        onPointerCancel={() => setDrag(null)}
      >
        {ranges.map(([a, b], i) => {
          const st = segments?.[i];
          const cls = ['seg-chunk', st?.learned ? 'learned' : '', st?.current ? 'current' : '', st?.partial ? 'partial' : ''].join(' ');
          return (
            <div key={a} className={cls} style={{ left: `${pos(a)}%`, width: `${pos(b) - pos(a)}%` }}>
              <span>{i + 1}</span>
            </div>
          );
        })}
        {heatCells.map(([m, v]) => (
          <div key={`h${m}`} className="heat-mark" style={{ left: `${pos(m)}%`, width: `${pos(m + 1) - pos(m)}%`, opacity: Math.min(1, 0.35 + v) }} />
        ))}
        {sel && <div className="sel" style={{ left: `${pos(sel[0])}%`, width: `${pos(sel[1]) - pos(sel[0])}%` }} />}
        <div className="head" ref={headRef} />
      </div>
      <div className="progress-labels">
        <span>{measureLabel(song, 0)}</span>
        {sel && (
          <span className="sel-label">
            Такты {measureLabel(song, sel[0])}-{measureLabel(song, sel[1] - 1)}
          </span>
        )}
        <span>{measureLabel(song, total - 1)}</span>
      </div>
    </div>
  );
}
