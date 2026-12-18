import { Store } from '../engine/store';

export interface ScreenState {
  /** Телефон: мало высоты (лежит на боку) или мало ширины (стоит). */
  compact: boolean;
  portrait: boolean;
  /** Управляют пальцем, клавиатуры компьютера рядом нет. */
  touch: boolean;
}

const QUERIES: Record<keyof ScreenState, string> = {
  compact: '(max-height: 480px), (max-width: 640px)',
  portrait: '(orientation: portrait)',
  touch: '(hover: none) and (pointer: coarse)',
};

/** Следит за экраном. Стили смотрят на атрибуты data-compact и data-touch у <html>. */
export function watchScreen(): Store<ScreenState> {
  const media = { compact: matchMedia(QUERIES.compact), portrait: matchMedia(QUERIES.portrait), touch: matchMedia(QUERIES.touch) };
  const store = new Store<ScreenState>({ compact: false, portrait: false, touch: false });
  const read = () => {
    const s = { compact: media.compact.matches, portrait: media.portrait.matches, touch: media.touch.matches };
    document.documentElement.toggleAttribute('data-compact', s.compact);
    document.documentElement.toggleAttribute('data-touch', s.touch);
    store.set(s);
  };
  read();
  for (const m of Object.values(media)) m.addEventListener('change', read);
  return store;
}
