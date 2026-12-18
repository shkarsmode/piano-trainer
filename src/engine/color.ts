/** Цвет как [r, g, b, a]. Понимает #rgb, #rrggbb, rgb() и rgba(). Остальное null. */
export function parseColor(color: string): [number, number, number, number] | null {
  const c = color.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((x) => x + x).join('') : hex[1];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
  }
  const fn = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/i.exec(c);
  if (fn) {
    const a = fn[4] === undefined ? 1 : fn[4].endsWith('%') ? parseFloat(fn[4]) / 100 : parseFloat(fn[4]);
    return [Number(fn[1]), Number(fn[2]), Number(fn[3]), a];
  }
  return null;
}

/** Тот же оттенок, только темнее: яркость каждого канала умножается на k. */
export function darken(color: string, k: number): string {
  const rgb = parseColor(color);
  if (!rgb) return color;
  const [r, g, b, a] = rgb;
  const f = (v: number) => Math.round(Math.max(0, Math.min(255, v * k)));
  return a < 1 ? `rgba(${f(r)}, ${f(g)}, ${f(b)}, ${a})` : `rgb(${f(r)}, ${f(g)}, ${f(b)})`;
}
