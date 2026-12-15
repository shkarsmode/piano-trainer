import { app } from '../app/app';
import { useStore } from '../engine/store';
import { Library } from './Library';
import { Panels } from './Panels';
import { Player } from './Player';

export function Root() {
  const ui = useStore(app.ui);
  return (
    <>
      {ui.screen === 'player' && ui.songId ? <Player key={ui.songId} /> : <Library />}
      <Panels />
      {ui.toast && (
        <div className="toast" key={ui.toast.id}>
          {ui.toast.text}
        </div>
      )}
    </>
  );
}
