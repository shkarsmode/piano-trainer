import { useEffect, useMemo, useRef, useState } from 'react';
import { app } from '../app/app';
import { HAND_NAME, repeatMarks, type RepeatMark } from '../app/repeatText';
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
  const { repeats } = useStore(app.settings);
  const barRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<[number, number] | null>(null);
  /** В учёбе петли нет: там полоску тянут, чтобы быстро пролистать ноты. */
  const scrub = useRef<{ x: number; moved: boolean } | null>(null);
  const total = song.measures.length - 1;
  const t0 = song.measures[0];
  const span = song.measures[total] - t0 || 1;
  const pos = (m: number) => ((song.measures[m] - t0) / span) * 100;

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const t = app.session.viewTime(performance.now());
      if (headRef.current) headRef.current.style.left = `${Math.max(0, Math.min(100, ((t - t0) / span) * 100))}%`;
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [t0, span]);

  const timeAtX = (clientX: number) => {
    const r = barRef.current!.getBoundingClientRect();
    return t0 + Math.max(0, Math.min(0.99999, (clientX - r.left) / r.width)) * span;
  };
  const measureAtX = (clientX: number) => measureAt(song, timeAtX(clientX));

  const ranges = chunkRanges(view.boundaries, total);
  // Повторы показываем для одного открытого куска, у склейки и всей песни их нет.
  const open = segments?.filter((s) => s.current).length === 1 ? segments.findIndex((s) => s.current) : -1;
  const marks = useMemo(() => (repeats && open >= 0 ? repeatMarks(view.repeats[open] ?? null) : []), [repeats, open, view.repeats]);
  const own = open >= 0 ? (['R', 'L'] as const).filter((h) => marks.some((m) => m.hand === h)).map((hand): RepeatMark => ({ from: ranges[open][0], to: ranges[open][1], hand, exact: true })) : [];
  const sel = drag ? ([Math.min(drag[0], drag[1]), Math.max(drag[0], drag[1]) + 1] as [number, number]) : selection;
  const heatCells = heat.measures
    ? Object.entries(heat.measures)
        .map(([m, v]) => [Number(m), v] as const)
        .filter(([m, v]) => v >= 0.2 && m < total)
    : [];

  return (
    <div className={`progress ${repeats ? 'lanes' : ''}`} title={onSelect ? 'Клик: перейти к такту. Протянуть: выбрать петлю' : 'Клик: открыть кусок. Протянуть: пролистать ноты'}>
      <div
        className="progress-bar"
        ref={barRef}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          if (!onSelect) {
            scrub.current = { x: e.clientX, moved: false };
            return;
          }
          const m = measureAtX(e.clientX);
          setDrag([m, m]);
        }}
        onPointerMove={(e) => {
          const s = scrub.current;
          if (s && (s.moved || Math.abs(e.clientX - s.x) > 5)) {
            s.moved = true;
            app.look.scrub(timeAtX(e.clientX));
          }
          if (!drag) return;
          const m = measureAtX(e.clientX);
          if (m !== drag[1]) setDrag([drag[0], m]);
        }}
        onPointerUp={(e) => {
          const s = scrub.current;
          scrub.current = null;
          if (s?.moved) app.look.release();
          else if (s) onSeek(measureAtX(e.clientX));
          if (!drag) return;
          const [a, b] = drag;
          setDrag(null);
          if (a === b || !onSelect) onSeek(a);
          else onSelect([Math.min(a, b), Math.max(a, b) + 1]);
        }}
        onPointerCancel={() => {
          if (scrub.current?.moved) app.look.release();
          scrub.current = null;
          setDrag(null);
        }}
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
        {[...own, ...marks].map((m) => (
          <div
            key={`r${m.hand}${m.from}`}
            className={`lane ${m.hand} ${m.exact ? '' : 'almost'}`}
            style={{ left: `${pos(m.from)}%`, width: `${pos(m.to) - pos(m.from)}%` }}
            title={own.includes(m) ? `${HAND_NAME[m.hand]}: этот кусок` : `${HAND_NAME[m.hand]}: ${m.exact ? 'то же' : 'почти то же'}, что в куске ${open + 1}`}
          />
        ))}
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
