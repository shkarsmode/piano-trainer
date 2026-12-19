import { app } from '../app/app';
import { pitchLabel } from '../core/music';
import { useStore } from '../engine/store';

export function Hints() {
  const midi = useStore(app.midi.state);
  const view = useStore(app.view);
  const settings = useStore(app.settings);
  const { playerMode } = useStore(app.ui);
  const keys = midi.status !== 'connected';
  const free = playerMode === 'free';
  return (
    <footer className="hints">
      <span>
        <kbd>Пробел</kbd> старт и пауза
      </span>
      <span>
        <kbd>R</kbd> заново
      </span>
      <span>
        <kbd>←</kbd>
        <kbd>→</kbd> куски
      </span>
      <span>
        <kbd>Колесо</kbd> листать
      </span>
      <span>
        <kbd>+</kbd>
        <kbd>−</kbd> темп
      </span>
      {free && (
        <>
          <span>
            <kbd>H</kbd> рука
          </span>
          <span>
            <kbd>L</kbd> петля
          </span>
        </>
      )}
      <span>
        <kbd>Esc</kbd> меню
      </span>
      {keys && (
        <span className="right">
          Играть с клавиатуры: <kbd>Z</kbd>…<kbd>/</kbd> и <kbd>T</kbd>…<kbd>P</kbd> от {pitchLabel(view.keysBase)}, <kbd>↑</kbd>
          <kbd>↓</kbd> октава
        </span>
      )}
      {!keys && settings.pianoControl && (
        <span className="right">С пианино: A0 заново · A♯0 пауза · B0 дальше</span>
      )}
    </footer>
  );
}
