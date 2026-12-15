import { Fragment } from 'react';
import { app, type PlayerMode } from '../app/app';
import { formatPct } from '../app/format';
import { HAND_LABEL, MODE_LABEL } from '../app/free';
import { needFor, stepLabel } from '../app/learnPlan';
import { measureLabel } from '../core/types';
import type { HandSel, PlayMode } from '../engine/session';
import { useStore } from '../engine/store';
import { Seg } from './controls';
import { DevicePill } from './DevicePill';
import { Hints } from './Hints';
import { Icon } from './Icon';
import { ProgressBar } from './ProgressBar';
import { Stage } from './Stage';

function Stat({ label, value, unit, tone }: { label: string; value: string; unit?: string; tone?: 'good' | 'bad' }) {
  return (
    <div className="stat">
      <span className="label">{label}</span>
      <span className={`value ${tone ?? ''}`}>
        {value}
        {unit && <small>{unit}</small>}
      </span>
    </div>
  );
}

function accTone(acc: number | null, threshold: number): 'good' | 'bad' | undefined {
  if (acc === null) return undefined;
  return acc >= threshold ? 'good' : acc < threshold - 0.2 ? 'bad' : undefined;
}

function useRunning() {
  const hud = useStore(app.session.hud);
  return { hud, running: hud.state === 'playing' || hud.state === 'countin' };
}

function ModeSeg() {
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

function TempoCtl({ value, onDelta }: { value: number; onDelta: (d: number) => void }) {
  return (
    <div className="tempo-ctl" title="Темп (+ и −)">
      <button onClick={() => onDelta(-0.05)} aria-label="Медленнее">
        −
      </button>
      <span>{formatPct(value)}</span>
      <button onClick={() => onDelta(0.05)} aria-label="Быстрее">
        +
      </button>
    </div>
  );
}

function PlayButtons({ running, paused, onRestart }: { running: boolean; paused: boolean; onRestart: () => void }) {
  return (
    <>
      <button className="btn icon" onClick={onRestart} title="Заново (R)">
        <Icon name="restart" />
      </button>
      <button className="btn primary play-btn" onClick={() => app.toggle()}>
        <Icon name={running ? 'pause' : 'play'} size={16} />
        {running ? 'Пауза' : paused ? 'Дальше' : 'Старт'}
      </button>
    </>
  );
}

function MetronomeBtn() {
  const settings = useStore(app.settings);
  return (
    <button className={`toggle-btn ${settings.metronome ? 'on' : ''}`} onClick={() => app.updateSettings({ metronome: !settings.metronome })}>
      Метроном
    </button>
  );
}

function FreeStats() {
  const { hud } = useRunning();
  const free = useStore(app.free.state);
  const view = useStore(app.view);
  const settings = useStore(app.settings);
  const chunk = app.chunkIndexAt(hud.measure);
  const acc = hud.live ?? free.last?.accuracy ?? null;
  return (
    <div className="stats">
      <Stat label="Кусок" value={String(chunk + 1)} unit={`/${view.boundaries.length}`} />
      <Stat label="Повтор" value={String(free.passes)} />
      <Stat label="Темп" value={formatPct(free.tempo)} />
      <Stat label="Точность" value={acc === null ? '-' : formatPct(acc)} tone={accTone(acc, settings.threshold)} />
    </div>
  );
}

function FreeToolbar() {
  const free = useStore(app.free.state);
  const { hud, running } = useRunning();
  const song = app.session.song!;
  const hands = app.availableHands();
  return (
    <div className={`toolbar ${running ? 'dimmed' : ''}`}>
      <ModeSeg />
      <div className="divider" />
      <Seg<PlayMode>
        label="Как играть"
        value={free.mode}
        options={(['listen', 'wait', 'tempo'] as PlayMode[]).map((m) => [m, MODE_LABEL[m]])}
        onChange={(m) => app.free.setMode(m)}
      />
      <Seg<HandSel>
        label="Рука"
        value={free.hands}
        options={(['both', 'R', 'L'] as HandSel[]).map((h) => [h, HAND_LABEL[h], !hands.includes(h) || free.mode === 'listen'])}
        onChange={(h) => app.free.setHands(h)}
      />
      <TempoCtl value={free.tempo} onDelta={(d) => app.free.tempo(d)} />
      <MetronomeBtn />
      <button className={`toggle-btn ${free.loop ? 'on' : ''}`} onClick={() => app.free.loop()} title="Петля (L)">
        {free.ab ? `Петля: такты ${measureLabel(song, free.ab[0])}-${measureLabel(song, free.ab[1] - 1)}` : free.loop ? 'Петля: кусок' : 'Петля'}
      </button>
      {free.ab && (
        <button className="btn ghost small" onClick={() => app.free.setAB(null)} title="Убрать выбор тактов">
          <Icon name="close" size={14} />
        </button>
      )}
      <div className="spacer" />
      <PlayButtons running={running} paused={hud.state === 'paused'} onRestart={() => app.free.restart()} />
    </div>
  );
}

function FreeProgress() {
  const free = useStore(app.free.state);
  const hud = useStore(app.session.hud);
  const view = useStore(app.view);
  const current = app.chunkIndexAt(hud.measure);
  const segments = view.boundaries.map((_, i) => ({ current: i === current }));
  return <ProgressBar segments={segments} selection={free.loop ? app.free.range() : null} onSeek={(m) => app.free.setCursor(m)} onSelect={(r) => app.free.setAB(r)} />;
}

function LearnStats() {
  const st = useStore(app.learn.state);
  useStore(app.progress);
  const { hud } = useRunning();
  const settings = useStore(app.settings);
  const view = useStore(app.view);
  const u = app.learn.unit();
  if (!u) return <div className="stats" />;
  const p = app.learn.progressOf(u);
  const step = app.learn.currentStep(u);
  const need = needFor(u, step, app.learn.cfg());
  const song = app.session.song!;
  const acc = hud.live ?? st.last?.accuracy ?? null;
  const tempo = app.learn.displayTempo();
  let unitStat;
  if (st.warm) unitStat = <Stat label="Разминка" value={String(st.warmIndex + 1)} unit={`/${st.warm.length}`} />;
  else if (u.kind === 'chunk') unitStat = <Stat label="Кусок" value={String(u.chunk + 1)} unit={`/${view.boundaries.length}`} />;
  else if (u.kind === 'glue') unitStat = <Stat label="Склейка" value={`${u.chunk + 1}+${u.chunkTo + 1}`} />;
  else if (u.kind === 'whole') unitStat = <Stat label="Песня" value="вся" />;
  else unitStat = <Stat label="Трудное" value={`${measureLabel(song, u.from)}-${measureLabel(song, u.to - 1)}`} />;
  const repeat = st.warm || step === 'listen' ? <Stat label="Повтор" value="-" /> : <Stat label="Повтор" value={String(p.streak)} unit={` из ${need}`} />;
  return (
    <div className="stats">
      {unitStat}
      {repeat}
      <Stat label="Темп" value={formatPct(tempo)} />
      <Stat label="Точность" value={acc === null ? '-' : formatPct(acc)} tone={accTone(acc, settings.threshold)} />
    </div>
  );
}

function LearnToolbar() {
  const st = useStore(app.learn.state);
  useStore(app.progress);
  const { hud, running } = useRunning();
  const song = app.session.song!;
  const u = app.learn.unit();
  if (!u) return null;
  const p = app.learn.progressOf(u);
  const tempo = app.learn.displayTempo();
  return (
    <div className={`toolbar ${running ? 'dimmed' : ''}`}>
      <ModeSeg />
      <div className="divider" />
      {st.warm ? (
        <div className="ladder">
          <span className="chip on">
            Разминка {st.warmIndex + 1} из {st.warm.length}
          </span>
          <button className="btn ghost small" onClick={() => app.learn.endWarmup()}>
            Пропустить
          </button>
        </div>
      ) : (
        <div className="ladder" role="group" aria-label="Шаги">
          {u.steps.map((s, i) => {
            const done = p.learned || i < p.step;
            const on = !p.learned && i === p.step;
            return (
              <Fragment key={s}>
                {i > 0 && <span className="ladder-sep">›</span>}
                <button className={`chip ${done ? 'done' : ''} ${on ? 'on' : ''}`} onClick={() => app.learn.setStep(i)} title="Перейти к шагу">
                  {done && <Icon name="check" size={13} />}
                  {stepLabel(u, s)}
                </button>
              </Fragment>
            );
          })}
        </div>
      )}
      <TempoCtl value={tempo} onDelta={(d) => app.learn.tempo(d)} />
      <MetronomeBtn />
      {st.hard ? (
        <button className="toggle-btn on warn" onClick={() => app.learn.exitHard()} title="Вернуться к куску">
          Трудное: такты {measureLabel(song, st.hard.from)}-{measureLabel(song, st.hard.to - 1)}
          <Icon name="close" size={14} />
        </button>
      ) : (
        st.hardList.length > 0 &&
        !st.warm && (
          <button className="toggle-btn warn" onClick={() => app.learn.practiceHard()} title="Отработать такты с ошибками">
            <Icon name="target" size={15} />
            Трудное место
          </button>
        )
      )}
      <button className="btn ghost small" onClick={() => app.openPanel('chunks')} title="Границы кусков">
        <Icon name="scissors" size={15} />
        Куски
      </button>
      <div className="spacer" />
      <PlayButtons running={running} paused={hud.state === 'paused'} onRestart={() => app.learn.restart()} />
    </div>
  );
}

function LearnProgress() {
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

export function Player() {
  const ui = useStore(app.ui);
  const song = app.session.song;
  if (!song) return null;
  const learn = ui.playerMode === 'learn';
  return (
    <div className="player">
      <header className="topbar">
        <button className="btn ghost icon back" onClick={() => app.closeSong()} title="Библиотека">
          <Icon name="back" size={20} />
        </button>
        <div className="song-title">
          <h1>{song.title}</h1>
          <div className="sub">
            {song.composer}
            {song.info ? ` · ${song.info}` : ''}
          </div>
        </div>
        {learn ? <LearnStats /> : <FreeStats />}
        <div className="top-actions">
          <DevicePill />
          <button className="btn ghost icon" onClick={() => app.openPanel('settings')} title="Настройки">
            <Icon name="settings" size={20} />
          </button>
        </div>
      </header>
      {learn ? <LearnToolbar /> : <FreeToolbar />}
      {learn ? <LearnProgress /> : <FreeProgress />}
      <Stage />
      <Hints />
    </div>
  );
}
