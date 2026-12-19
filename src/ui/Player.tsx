import { Fragment } from 'react';
import { app } from '../app/app';
import { formatPct } from '../app/format';
import { HAND_LABEL, MODE_LABEL } from '../app/free';
import { stepLabel } from '../app/learnPlan';
import { measureLabel } from '../core/types';
import type { HandSel, PlayMode } from '../engine/session';
import { useStore } from '../engine/store';
import { Seg } from './controls';
import { DevicePill } from './DevicePill';
import { Hints } from './Hints';
import { Icon } from './Icon';
import { PhonePlayer } from './PhonePlayer';
import { FreeProgress, LearnProgress, ModeSeg, TempoCtl, useFreeFigures, useLearnFigures, useRunning, type Figure, type Figures } from './playerParts';
import { Stage } from './Stage';

function Stat({ label, value, unit, tone }: Figure) {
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

function Stats({ figures }: { figures: Figures | null }) {
  return <div className="stats">{figures && [figures.unit, figures.repeat, figures.tempo, figures.accuracy].map((f, i) => <Stat key={i} {...f} />)}</div>;
}

const FreeStats = () => <Stats figures={useFreeFigures()} />;
const LearnStats = () => <Stats figures={useLearnFigures()} />;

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
      <TempoCtl value={formatPct(free.tempo)} onDelta={(d) => app.free.tempo(d)} />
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
      <PlayButtons running={running} paused={hud.state === 'paused' && !hud.looking} onRestart={() => app.restart()} />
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
      <TempoCtl value={formatPct(app.learn.displayTempo())} onDelta={(d) => app.learn.tempo(d)} />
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
      <PlayButtons running={running} paused={hud.state === 'paused' && !hud.looking} onRestart={() => app.restart()} />
    </div>
  );
}

export function Player() {
  const ui = useStore(app.ui);
  const { compact } = useStore(app.screen);
  const song = app.session.song;
  if (!song) return null;
  if (compact) return <PhonePlayer />;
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
