const PATHS: Record<string, string> = {
  back: 'M15 18l-6-6 6-6',
  settings: 'M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4',
  play: 'M8 5.5v13l11-6.5z',
  pause: 'M7.5 6h2v12h-2zM14.5 6h2v12h-2z',
  prev: 'M18 6.5v11L9.5 12zM6.5 6v12',
  skip: 'M6 6.5v11l8.5-5.5zM17.5 6v12',
  sound: 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11',
  restart: 'M4 12a8 8 0 1 0 2.3-5.6M4 4v4h4',
  loop: 'M17 2l3 3-3 3M4 11V9a4 4 0 0 1 4-4h12M7 22l-3-3 3-3M20 13v2a4 4 0 0 1-4 4H4',
  metronome: 'M9 3h6l4 18H5zM12 17l5-9M8 17h8',
  piano: 'M3 5h18v14H3zM8 5v14M13 5v14M18 5v14M6 5v8M11 5v8M16 5v8',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  close: 'M6 6l12 12M18 6L6 18',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  scissors: 'M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM8.1 8.1L20 20M8.1 15.9L20 4',
  check: 'M5 12l5 5 9-10',
  next: 'M4 12h15M13 6l6 6-6 6',
  new: 'M12 3l2.1 6.9L21 12l-6.9 2.1L12 21l-2.1-6.9L3 12l6.9-2.1z',
};

const SOLID = new Set(['play', 'pause', 'prev', 'skip']);

export function Icon({ name, size = 18 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={PATHS[name] ?? ''} fill={SOLID.has(name) ? 'currentColor' : 'none'} />
    </svg>
  );
}
