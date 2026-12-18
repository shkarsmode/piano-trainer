import { app } from '../app/app';
import { useStore } from '../engine/store';
import { Drawer, Row, Switch } from './controls';
import { deviceSummary } from './DevicePill';
import { Icon } from './Icon';
import { ModeSeg } from './playerParts';

/** Всё, чему не нашлось места на панели телефона. */
export function PhoneMenu({ onClose }: { onClose: () => void }) {
  const settings = useStore(app.settings);
  const midi = useStore(app.midi.state);
  const device = deviceSummary(midi.status, midi.deviceName);
  return (
    <Drawer title={app.session.song?.title ?? ''} onClose={onClose}>
      <Row name="Режим">
        <ModeSeg />
      </Row>
      <Row name="Метроном">
        <Switch label="Метроном" on={settings.metronome} onChange={(v) => app.updateSettings({ metronome: v })} />
      </Row>
      <div className="pmenu">
        <button className="btn" onClick={() => app.openPanel('chunks')}>
          <Icon name="scissors" size={16} />
          Границы кусков
        </button>
        <button className="btn" onClick={() => app.openPanel('settings')}>
          <Icon name="settings" size={16} />
          Настройки
        </button>
        <button className="btn wide" onClick={() => app.openPanel('device')}>
          <Icon name="piano" size={16} />
          Пианино и звук
          <span className="state">
            <i className={`dot ${device.dot}`} />
            {device.text}
          </span>
        </button>
      </div>
    </Drawer>
  );
}
