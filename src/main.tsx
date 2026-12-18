import { createRoot } from 'react-dom/client';
import { app } from './app/app';
import './styles.css';
import { Root } from './ui/Root';

window.addEventListener('keydown', app.onKeyDown);
window.addEventListener('keyup', app.onKeyUp);
window.addEventListener('blur', () => app.releaseAllKeys());
// Звук можно включить только по жесту: для мышки это нажатие, для пальца отпускание.
for (const type of ['pointerdown', 'pointerup']) window.addEventListener(type, () => void app.audio.unlock(), { capture: true });
document.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement | null)?.closest('button');
  if (el && e.detail > 0) el.blur();
});

if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) Object.assign(window, { app });

createRoot(document.getElementById('root')!).render(<Root />);
void app.init();
