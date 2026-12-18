import type { Session } from '../engine/session';

/** В ожидании нажатия экран держим недолго: вдруг от пианино уже отошли. */
const WAIT_IDLE_MS = 3 * 60_000;

/** Пока идёт игра, экран не гаснет: руки на пианино, а самого экрана никто не касается. */
export function keepScreenOn(session: Session) {
  if (!('wakeLock' in navigator)) return;
  let lock: WakeLockSentinel | null = null;
  let asking = false;
  const wanted = () => session.running && !document.hidden && session.idleMs() < WAIT_IDLE_MS;
  const sync = async () => {
    if (!wanted()) {
      void lock?.release();
      lock = null;
      return;
    }
    if (lock || asking) return;
    asking = true;
    try {
      const got = await navigator.wakeLock.request('screen');
      got.addEventListener('release', () => {
        if (lock === got) lock = null;
      });
      if (wanted()) lock = got;
      else void got.release();
    } catch {
      /* экономия заряда: экран погаснет как обычно */
    } finally {
      asking = false;
    }
  };
  session.events.on('state', () => void sync());
  setInterval(() => void sync(), 10_000);
}
