import { app, type Overlay } from '../app/app';
import { HAND_NAME, type RepeatRow } from '../app/repeatText';
import type { PassStats } from '../core/scoring';
import { measureLabel } from '../core/types';
import { useStore } from '../engine/store';
import { Icon } from './Icon';

function HeatRow({ stats, range }: { stats: PassStats; range: [number, number] }) {
  const song = app.session.song;
  if (!song) return null;
  const cells = [];
  for (let m = range[0]; m < range[1]; m++) {
    const notes = stats.measureNotes[m] ?? 0;
    const errs = stats.measureErrors[m] ?? 0;
    const v = notes + errs > 0 ? Math.min(1, errs / Math.max(1, notes)) : 0;
    cells.push(
      <div key={m} title={`Такт ${measureLabel(song, m)}: ошибок ${errs}`}>
        <i
          style={
            v > 0
              ? { background: `color-mix(in srgb, var(--wrong) ${Math.round(25 + v * 75)}%, var(--surface-3))` }
              : notes
                ? { background: 'color-mix(in srgb, var(--accent) 35%, var(--surface-3))' }
                : undefined
          }
        />
        {measureLabel(song, m)}
      </div>,
    );
  }
  if (cells.length > 40) return null;
  return <div className="heat">{cells}</div>;
}

/** Был ли этот кусок раньше и будет ли ещё: про весь кусок или про каждую руку. */
function RepeatRows({ rows }: { rows: RepeatRow[] }) {
  return (
    <ul className="repeats">
      {rows.map((r, i) => (
        <li key={i} className={r.icon}>
          <Icon name={r.icon} size={17} />
          <span>
            {r.hand && <b className={r.hand}>{HAND_NAME[r.hand]} </b>}
            {r.text}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** away: ноты листают, карточка не мешает. Из страницы её не убираем: палец мог начать движение с неё. */
function Card({ overlay, keys, away }: { overlay: Overlay; keys: boolean; away: boolean }) {
  const { repeats } = useStore(app.settings);
  const cls = ['overlay', overlay.compact ? 'compact' : '', overlay.tone ?? '', away ? 'away' : ''].join(' ');
  const hint = overlay.hint === 'space' ? 'начать' : overlay.hint === 'again' ? 'ещё раз' : null;
  const actions = overlay.actions?.length ? overlay.actions : !keys && hint ? [{ label: hint === 'начать' ? 'Начать' : 'Ещё раз', primary: true, run: () => app.toggle() }] : [];
  return (
    <div className={cls}>
      <div
        className="ov-main"
        ref={(el) => {
          // Не поместилась целиком: палец прокручивает саму карточку, а не ноты.
          el?.toggleAttribute('data-long', el.scrollHeight > el.clientHeight + 1);
        }}
      >
        <h2>{overlay.title}</h2>
        {overlay.subtitle && <div className="subtitle">{overlay.subtitle}</div>}
        {repeats && !!overlay.repeats?.length && <RepeatRows rows={overlay.repeats} />}
        {overlay.detail && <div className="detail">{overlay.detail}</div>}
        {overlay.stats && overlay.range && <HeatRow stats={overlay.stats} range={overlay.range} />}
      </div>
      {actions.length > 0 && (
        <div className="actions">
          {actions.map((a) => (
            <button key={a.label} className={`btn ${a.primary ? 'primary' : ''}`} onClick={a.run}>
              {a.label}
              {a.key && keys && <kbd>{a.key}</kbd>}
            </button>
          ))}
        </div>
      )}
      {hint && keys && (
        <div className="hint">
          <kbd>Пробел</kbd> {hint}
        </div>
      )}
    </div>
  );
}

/** Плашка сверху: что сейчас и что сделает касание или пробел. На телефоне рядом «заново», на компьютере это R. */
function Pill({ icon, title, note, go, keys }: { icon: 'play' | 'pause'; title: string; note?: string; go: string; keys: boolean }) {
  const { compact } = useStore(app.screen);
  return (
    <div className="pills">
      <button className="status-pill" onClick={() => app.toggle()}>
        <Icon name={icon} size={14} />
        <span>{title}</span>
        {note && <span className="note">{note}</span>}
        <span className="go">
          {keys && <kbd>Пробел</kbd>}
          {go}
        </span>
      </button>
      {compact && (
        <button className="again" onClick={() => app.restart()} aria-label="Заново">
          <Icon name="restart" size={18} />
        </button>
      )}
    </div>
  );
}

/** Листаем: где мы в песне и что отсюда будет. */
function LookPill({ keys }: { keys: boolean }) {
  const { measure } = useStore(app.session.hud);
  const { compact, portrait } = useStore(app.screen);
  useStore(app.free.state);
  const song = app.session.song!;
  const go = app.ctrl().listensAt(app.session.position()) ? 'слушать' : 'играть';
  return (
    <Pill
      icon="play"
      title={`Такт ${measureLabel(song, measure)}`}
      note={app.chunkCount() > 1 ? `кусок ${app.chunkIndexAt(measure) + 1}` : undefined}
      go={compact && portrait ? go : `${go} отсюда`}
      keys={keys}
    />
  );
}

export function OverlayView() {
  const { overlay } = useStore(app.ui);
  const { looking } = useStore(app.session.hud);
  const { compact, touch } = useStore(app.screen);
  // На телефоне клавиш нет: вместо подсказок про них кнопки.
  const keys = !touch && !compact;
  return (
    <>
      {overlay && !overlay.pill && <Card overlay={overlay} keys={keys} away={looking} />}
      {looking && <LookPill keys={keys} />}
      {!looking && overlay?.pill && (
        <Pill
          icon={overlay.pill === 'pause' ? 'pause' : 'play'}
          title={overlay.title}
          note={overlay.subtitle}
          go={overlay.pill === 'pause' ? 'дальше' : 'старт'}
          keys={keys}
        />
      )}
    </>
  );
}
