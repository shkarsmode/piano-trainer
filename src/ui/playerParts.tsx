/** Части плеера, общие для компьютера и телефона. */
import { app, type PlayerMode } from '../app/app';
import { formatPct } from '../app/format';
import { needFor } from '../app/learnPlan';
import { measureLabel } from '../core/types';
import { useStore } from '../engine/store';
import { Seg } from './controls';
import { ProgressBar } from './ProgressBar';

/** Показатель: кусок, повтор, темп, точность. */
export interface Figure {
  label: string;
  value: string;
  unit?: string;
  tone?: 'good' | 'bad';
}

export interface Figures {
  unit: Figure;
  repeat: Figure;
  tempo: Figure;
  accuracy: Figure;
}

function accuracyFigure(acc: number | null, threshold: number): Figure {
  if (acc === null) return { label: 'Точность', value: '-' };
  return { label: 'Точность', value: formatPct(acc), tone: acc >= threshold ? 'good' : acc < threshold - 0.2 ? 'bad' : undefined };
}

export function useRunning() {
  const hud = useStore(app.session.hud);
  return { hud, running: hud.state === 'playing' || hud.state === 'countin' };
}

export function useFreeFigures(): Figures {
  const hud = useStore(app.session.hud);
  const free = useStore(app.free.state);
  const view = useStore(app.view);
  const { threshold } = useStore(app.settings);
  return {
    unit: { label: 'Кусок', value: String(app.chunkIndexAt(hud.measure) + 1), unit: `/${view.boundaries.length}` },
    repeat: { label: 'Повтор', value: String(free.passes) },
    tempo: { label: 'Темп', value: formatPct(free.tempo) },
    accuracy: accuracyFigure(hud.live ?? free.last?.accuracy ?? null, threshold),
  };
}

export function useLearnFigures(): Figures | null {
  const st = useStore(app.learn.state);
  useStore(app.progress);
  const hud = useStore(app.session.hud);
  const { threshold } = useStore(app.settings);
  const view = useStore(app.view);
  const u = app.learn.unit();
  if (!u) return null;
  const song = app.session.song!;
  const step = app.learn.currentStep(u);
  let unit: Figure;
  if (st.ahead !== null) unit = { label: 'Кусок', value: String(app.chunkIndexAt(hud.measure) + 1), unit: `/${view.boundaries.length}` };
  else if (st.warm) unit = { label: 'Разминка', value: String(st.warmIndex + 1), unit: `/${st.warm.length}` };
  else if (u.kind === 'chunk') unit = { label: 'Кусок', value: String(u.chunk + 1), unit: `/${view.boundaries.length}` };
  else if (u.kind === 'glue') unit = { label: 'Склейка', value: `${u.chunk + 1}+${u.chunkTo + 1}` };
  else if (u.kind === 'whole') unit = { label: 'Песня', value: 'вся' };
  else unit = { label: 'Трудное', value: `${measureLabel(song, u.from)}-${measureLabel(song, u.to - 1)}` };
  return {
    unit,
    repeat: st.ahead !== null || st.warm || step === 'listen' ? { label: 'Повтор', value: '-' } : { label: 'Повтор', value: String(app.learn.progressOf(u).streak), unit: ` из ${needFor(u, step, app.learn.cfg())}` },
    tempo: { label: 'Темп', value: formatPct(app.learn.displayTempo()) },
    accuracy: accuracyFigure(st.ahead !== null ? null : (hud.live ?? st.last?.accuracy ?? null), threshold),
  };
}

export function ModeSeg() {
  const { playerMode } = useStore(app.ui);
  return (
    <Seg<PlayerMode>
      label="Режим плеера"
      value={playerMode}
      options={[
        ['learn', 'Учить'],
        ['free', 'Свободно'],
      ]}
      onChange={(m) => app.setPlayerMode(m)}
    />
  );
}

export function TempoCtl({ value, onDelta }: { value: string; onDelta: (d: number) => void }) {
  return (
    <div className="tempo-ctl" title="Темп (+ и −)">
      <button onClick={() => onDelta(-0.05)} aria-label="Медленнее">
        −
      </button>
      <span>{value}</span>
      <button onClick={() => onDelta(0.05)} aria-label="Быстрее">
        +
      </button>
    </div>
  );
}

export function FreeProgress() {
  const free = useStore(app.free.state);
  const hud = useStore(app.session.hud);
  const view = useStore(app.view);
  const current = app.chunkIndexAt(hud.measure);
  const segments = view.boundaries.map((_, i) => ({ current: i === current }));
  return <ProgressBar segments={segments} selection={free.loop ? app.free.range() : null} onSeek={(m) => app.free.setCursor(m)} onSelect={(r) => app.free.setAB(r)} />;
}

export function LearnProgress() {
  const st = useStore(app.learn.state);
  const { data } = useStore(app.progress);
  const view = useStore(app.view);
  const u = app.learn.unit();
  const units = data?.units ?? {};
  const segments = view.boundaries.map((_, i) => {
    const cu = st.plan.find((x) => x.kind === 'chunk' && x.chunk === i);
    const pr = cu ? units[cu.key] : undefined;
    const current = !!u && !st.hard && u.chunk >= 0 && i >= u.chunk && i <= u.chunkTo;
    return { learned: !!pr?.learned, partial: !!pr && !pr.learned && (pr.step > 0 || pr.passes > 0), current };
  });
  const selection = st.hard ? ([st.hard.from, st.hard.to] as [number, number]) : null;
  return <ProgressBar segments={segments} selection={selection} onSeek={(m) => app.learn.openChunk(app.chunkIndexAt(m))} />;
}
