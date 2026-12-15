import { app } from '../app/app';
import type { PassStats } from '../core/scoring';
import { measureLabel } from '../core/types';
import { useStore } from '../engine/store';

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

export function OverlayView() {
  const { overlay } = useStore(app.ui);
  if (!overlay) return null;
  const cls = ['overlay', overlay.compact ? 'compact' : '', overlay.tone ?? ''].join(' ');
  return (
    <div className={cls}>
      <h2>{overlay.title}</h2>
      {overlay.subtitle && <div className="subtitle">{overlay.subtitle}</div>}
      {overlay.detail && <div className="detail">{overlay.detail}</div>}
      {overlay.stats && overlay.range && <HeatRow stats={overlay.stats} range={overlay.range} />}
      {overlay.actions && overlay.actions.length > 0 && (
        <div className="actions">
          {overlay.actions.map((a) => (
            <button key={a.label} className={`btn ${a.primary ? 'primary' : ''}`} onClick={a.run}>
              {a.label}
              {a.key && <kbd>{a.key}</kbd>}
            </button>
          ))}
        </div>
      )}
      {overlay.hint === 'space' && (
        <div className="hint">
          <kbd>Пробел</kbd> начать
        </div>
      )}
      {overlay.hint === 'again' && (
        <div className="hint">
          <kbd>Пробел</kbd> ещё раз
        </div>
      )}
      {overlay.hint && overlay.hint !== 'space' && overlay.hint !== 'again' && <div className="hint">{overlay.hint}</div>}
    </div>
  );
}
