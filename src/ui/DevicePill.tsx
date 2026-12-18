import { app } from '../app/app';
import { useStore } from '../engine/store';

export function deviceSummary(status: string, name: string): { text: string; dot: string } {
  switch (status) {
    case 'connected':
      return { text: name || 'Пианино', dot: 'ok' };
    case 'no-device':
      return { text: 'Пианино не подключено', dot: '' };
    case 'busy':
      return { text: 'Пианино занято', dot: 'err' };
    case 'denied':
      return { text: 'Нет доступа к MIDI', dot: 'err' };
    case 'unsupported':
      return { text: 'Браузер без Web MIDI', dot: 'err' };
    case 'error':
      return { text: 'Ошибка MIDI', dot: 'err' };
    default:
      return { text: 'Поиск пианино', dot: 'warn' };
  }
}

export function DevicePill() {
  const midi = useStore(app.midi.state);
  const { text, dot } = deviceSummary(midi.status, midi.deviceName);
  return (
    <button className="device-pill" onClick={() => app.openPanel('device')} title={`Пианино и звук: ${text}`}>
      <span className={`dot ${dot}`} />
      <span>{text}</span>
    </button>
  );
}
