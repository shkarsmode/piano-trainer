/** Плеер для телефона: одна панель сверху, а пока идёт игра, только ноты и клавиши. */
import { app } from '../app/app';
import { HAND_LABEL, MODE_LABEL } from '../app/free';
import { stepLabel, type StepKind, type Unit } from '../app/learnPlan';
import type { HandSel, PlayMode } from '../engine/session';
import { useStore } from '../engine/store';
import { Icon } from './Icon';
import { FreeProgress, LearnProgress, TempoCtl, useFreeFigures, useLearnFigures, useRunning, type Figure, type Figures } from './playerParts';
import { Stage } from './Stage';

/** Закрытые шаги подписаны коротко, открытый полностью: так вся лестница помещается в строку. */
const stepShort = (u: Unit, s: StepKind) => ({ listen: '', waitR: 'П', waitL: 'Л', waitBoth: u.hands === 'both' ? 'Обе' : 'Ждать', tempo: 'Темп' })[s];

/** Есть ли что показать: прочерк и «ни одного повтора» только занимают место. */
const filled = (f: Figure) => f.value !== '-' && (f.value !== '0' || !!f.unit);

function Mini({ label, value, unit, tone }: Figure) {
  return (
    <span className="mini">
      <small>{label}</small>
      <b className={tone}>
        {value}
        {unit}
      </b>
    </span>
  );
}

/** Панель управления. Видна, пока музыка стоит. */
function Bar({ figures, onChunk, onTempo, children }: { figures: Figures; onChunk: (d: number) => void; onTempo: (d: number) => void; children: React.ReactNode }) {
  const midi = useStore(app.midi.state);
  return (
    <div className="pbar-row">
      <button className="btn ghost icon" onClick={() => app.closeSong()} aria-label="Библиотека">
        <Icon name="back" size={20} />
      </button>
      <div className="pnav">
        <button onClick={() => onChunk(-1)} aria-label="В начало куска или к предыдущему">
          <Icon name="prev" size={18} />
        </button>
        <Mini {...figures.unit} />
        <button onClick={() => onChunk(1)} aria-label="К следующему куску">
          <Icon name="skip" size={18} />
        </button>
      </div>
      <div className="pmid">{children}</div>
      <div className="pstats">
        {[figures.repeat, figures.accuracy].filter(filled).map((f) => (
          <Mini key={f.label} {...f} />
        ))}
      </div>
      <TempoCtl value={figures.tempo.value} onDelta={onTempo} />
      <button className="btn primary icon pplay" onClick={() => app.toggle()} aria-label="Играть">
        <Icon name="play" size={20} />
      </button>
      <button className="btn ghost icon" onClick={() => app.openPanel('menu')} aria-label="Ещё">
        <Icon name="more" size={22} />
        {midi.status === 'connected' && <i className="dot ok" />}
      </button>
    </div>
  );
}

function LearnBar({ figures }: { figures: Figures }) {
  const st = useStore(app.learn.state);
  const u = app.learn.unit()!;
  const p = app.learn.progressOf(u);
  return (
    <Bar figures={figures} onChunk={(d) => app.learn.chunk(d, true)} onTempo={(d) => app.learn.tempo(d)}>
      {st.warm ? (
        <button className="chip" onClick={() => app.learn.endWarmup()}>
          Пропустить разминку
        </button>
      ) : (
        <div className={`psteps ${u.steps.length <= 3 ? 'few' : ''}`} role="group" aria-label="Шаги">
          {u.steps.map((s, i) => {
            const state = p.learned || i < p.step ? 'done' : i === p.step ? 'on' : '';
            return (
              <button key={s} className={`chip ${state} ${s}`} onClick={() => app.learn.setStep(i)} aria-label={stepLabel(u, s)}>
                <span className="short">{s === 'listen' ? <Icon name="sound" size={17} /> : stepShort(u, s)}</span>
                <span className="long">{stepLabel(u, s)}</span>
              </button>
            );
          })}
        </div>
      )}
      {st.hard ? (
        <button className="btn icon warn" onClick={() => app.learn.exitHard()} aria-label="Вернуться к куску">
          <Icon name="close" />
        </button>
      ) : (
        st.hardList.length > 0 &&
        !st.warm && (
          <button className="btn icon warn" onClick={() => app.learn.practiceHard()} aria-label="Отработать трудное место">
            <Icon name="target" />
          </button>
        )
      )}
    </Bar>
  );
}

function FreeBar({ figures }: { figures: Figures }) {
  const free = useStore(app.free.state);
  const hands = app.availableHands();
  return (
    <Bar figures={figures} onChunk={(d) => app.free.chunk(d, true)} onTempo={(d) => app.free.tempo(d)}>
      <div className="seg" role="group" aria-label="Как играть">
        {(['listen', 'wait', 'tempo'] as PlayMode[]).map((m) => (
          <button key={m} className={free.mode === m ? 'on' : ''} onClick={() => app.free.setMode(m)} aria-label={MODE_LABEL[m]}>
            {m === 'listen' ? <Icon name="sound" size={17} /> : m === 'wait' ? 'Ждать' : 'Темп'}
          </button>
        ))}
      </div>
      {free.mode !== 'listen' && hands.length > 1 && (
        <div className="seg" role="group" aria-label="Рука">
          {(['both', 'R', 'L'] as HandSel[]).map((h) => (
            <button key={h} className={`${free.hands === h ? 'on' : ''} ${h}`} onClick={() => app.free.setHands(h)} aria-label={HAND_LABEL[h]}>
              {h === 'both' ? 'Обе' : h === 'R' ? 'П' : 'Л'}
            </button>
          ))}
        </div>
      )}
      <button className={`btn icon ${free.loop ? 'on' : ''}`} onClick={() => app.free.loop()} aria-label="Петля" aria-pressed={free.loop}>
        <Icon name="loop" />
      </button>
    </Bar>
  );
}

/** Пока идёт игра: мелкие цифры слева, «заново» и пауза справа. Паузу ставит и касание нот. */
function Hud({ figures }: { figures: Figures }) {
  return (
    <div className="phud">
      <div className="phud-figures">
        {[figures.unit, figures.repeat, figures.tempo, figures.accuracy]
          .filter(filled)
          .map((f) => (
            <span key={f.label}>
              {f.label} <b className={f.tone}>{f.value + (f.unit ?? '')}</b>
            </span>
          ))}
      </div>
      <div className="phud-buttons">
        <button onClick={() => app.restart()} aria-label="Заново">
          <Icon name="restart" size={20} />
        </button>
        <button onClick={() => app.toggle()} aria-label="Пауза">
          <Icon name="pause" size={22} />
        </button>
      </div>
    </div>
  );
}

function Learn({ playing }: { playing: boolean }) {
  const figures = useLearnFigures();
  if (!figures) return null;
  return (
    <>
      <div className="pbar">
        {!playing && <LearnBar figures={figures} />}
        <LearnProgress />
      </div>
      {playing && <Hud figures={figures} />}
    </>
  );
}

function Free({ playing }: { playing: boolean }) {
  const figures = useFreeFigures();
  return (
    <>
      <div className="pbar">
        {!playing && <FreeBar figures={figures} />}
        <FreeProgress />
      </div>
      {playing && <Hud figures={figures} />}
    </>
  );
}

export function PhonePlayer() {
  const { overlay, playerMode } = useStore(app.ui);
  const { running } = useRunning();
  const { moving } = useStore(app.look.state);
  // Между повторами панель не мигает: короткое сообщение, и снова ноты.
  const playing = running || !!overlay?.compact;
  return (
    <div className={`player phone ${playing ? 'playing' : ''} ${moving ? 'moving' : ''}`}>
      <Stage />
      {playerMode === 'learn' ? <Learn playing={playing} /> : <Free playing={playing} />}
    </div>
  );
}
