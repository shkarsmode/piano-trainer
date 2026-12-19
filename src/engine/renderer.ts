import { keyAt, layoutSpan, spanOf, type KeyboardLayout, type KeySpan } from '../core/keyboard';
import { A0, C8, noteName, type NameStyle } from '../core/music';
import type { Note, Part, Song } from '../core/types';
import { measureLabel } from '../core/types';
import { darken } from './color';
import type { KeyColor, Session } from './session';

export interface RenderOptions {
  names: NameStyle;
  fingers: boolean;
  pedal: boolean;
  lookahead: number;
  keyLabels: Map<number, string> | null;
  chunkStarts: number[];
  heat: Record<number, number> | null;
}

interface Palette {
  bg: string;
  grid: string;
  text: string;
  dim: string;
  rh: string;
  lh: string;
  bgNote: string;
  /** Ноты на чёрных клавишах (диезы и бемоли): тот же цвет руки, только темнее. */
  rhDark: string;
  lhDark: string;
  bgNoteDark: string;
  wrong: string;
  neutral: string;
  white: string;
  whiteShade: string;
  black: string;
  blackTop: string;
  accent: string;
  noteText: string;
}

/** За сколько клавиатура плавно меняет масштаб. */
const ZOOM_MS = 260;
const FONT = '"Segoe UI Variable Text", "Segoe UI", system-ui, -apple-system, sans-serif';
/** Насколько темнее нота на чёрной клавише. */
const BLACK_SHADE = 0.58;
/** Подписи на тёмной ноте светлые в любой теме. */
const TEXT_ON_DARK = 'rgba(255, 255, 255, 0.95)';

function readPalette(): Palette {
  const cs = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  const rh = v('--rh', '#5b9dff');
  const lh = v('--lh', '#f0a640');
  const bgNote = v('--bg-note', '#6c7380');
  return {
    bg: v('--canvas-bg', '#0c0d10'),
    grid: v('--canvas-grid', 'rgba(255,255,255,0.07)'),
    text: v('--text', '#e9ebef'),
    dim: v('--text-dim', '#8b919c'),
    rh,
    lh,
    bgNote,
    rhDark: darken(rh, BLACK_SHADE),
    lhDark: darken(lh, BLACK_SHADE),
    bgNoteDark: darken(bgNote, BLACK_SHADE),
    wrong: v('--wrong', '#ef5350'),
    neutral: v('--neutral-key', '#9aa4b5'),
    white: v('--key-white', '#e8e9ec'),
    whiteShade: v('--key-white-shade', '#c9ccd3'),
    black: v('--key-black', '#15171b'),
    blackTop: v('--key-black-top', '#2a2d34'),
    accent: v('--accent', '#5b9dff'),
    noteText: v('--note-text', 'rgba(8,10,14,0.78)'),
  };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function lowerBound(notes: Note[], time: number) {
  let lo = 0;
  let hi = notes.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (notes[mid].time < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export class Renderer {
  opts: RenderOptions = {
    names: 'off',
    fingers: true,
    pedal: true,
    lookahead: 3,
    keyLabels: null,
    chunkStarts: [],
    heat: null,
  };
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private range: [number, number] = [48, 84];
  private span: KeySpan = spanOf(48, 84);
  private layout: KeyboardLayout = layoutSpan(this.span, 48, 84, 100);
  /** Клавиатура едет от прежнего масштаба к новому: на телефоне он меняется от шага к шагу. */
  private zoom: { from: KeySpan; keys: [number, number]; wall: number } | null = null;
  private drawn = false;
  private pal: Palette = readPalette();
  private raf = 0;
  private keyH = 120;
  private hitY = 300;
  private shown = 0;
  private jumpFrom = 0;
  private jumpAt = -1;
  private lastJumps = -1;
  private maxDur = 0;
  private song: Song | null = null;
  private lit = new Map<number, Part>();
  hover: number | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly session: Session,
  ) {
    this.ctx = canvas.getContext('2d', { alpha: false })!;
  }

  start() {
    const loop = () => {
      this.draw(performance.now());
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop() {
    cancelAnimationFrame(this.raf);
  }

  refreshPalette() {
    this.pal = readPalette();
  }

  resize(cssW: number, cssH: number) {
    // На маленьком экране рисуем в полную чёткость, на большом это лишняя работа.
    this.dpr = Math.min(cssW * cssH < 600_000 ? 3 : 2, window.devicePixelRatio || 1);
    this.w = cssW;
    this.h = cssH;
    this.canvas.width = Math.round(cssW * this.dpr);
    this.canvas.height = Math.round(cssH * this.dpr);
    this.zoom = null;
    this.relayout();
  }

  setRange(lo: number, hi: number) {
    const [lo0, hi0] = this.range;
    if (lo0 === lo && hi0 === hi) return;
    this.range = [lo, hi];
    if (this.drawn) this.zoom = { from: this.span, keys: [Math.min(lo0, lo), Math.max(hi0, hi)], wall: performance.now() };
    else this.relayout();
  }

  private stepZoom(wall: number) {
    if (!this.zoom) return;
    const { from, keys } = this.zoom;
    const p = (wall - this.zoom.wall) / ZOOM_MS;
    if (p >= 1) {
      this.zoom = null;
      this.relayout();
      return;
    }
    const k = 1 - Math.pow(1 - Math.max(0, p), 3);
    const to = spanOf(this.range[0], this.range[1]);
    this.relayout({ start: from.start + (to.start - from.start) * k, count: from.count + (to.count - from.count) * k }, keys);
  }

  private relayout(span = spanOf(this.range[0], this.range[1]), keys = this.range) {
    this.span = span;
    // По клавише сверх диапазона: чёрная на самом краю видна наполовину, как у настоящей клавиатуры.
    this.layout = layoutSpan(span, Math.max(A0, keys[0] - 1), Math.min(C8, keys[1] + 1), this.w);
    this.keyH = Math.round(Math.max(72, Math.min(this.layout.whiteW * 4.8, this.h * 0.3)));
    this.hitY = this.h - this.keyH;
  }

  keyAtPoint(x: number, y: number): number | null {
    if (y < this.hitY) return null;
    return keyAt(this.layout, x, (y - this.hitY) / this.keyH);
  }

  /** Сколько секунд песни в одном пикселе над клавишами. */
  secondsPerPixel(): number {
    return (this.opts.lookahead * this.session.clock.tempo) / Math.max(1, this.hitY);
  }

  private displayTime(wall: number) {
    const clock = this.session.clock;
    const target = this.session.viewTime(wall);
    if (clock.jumps !== this.lastJumps) {
      const first = this.lastJumps < 0;
      this.lastJumps = clock.jumps;
      this.jumpFrom = this.shown;
      this.jumpAt = first || Math.abs(target - this.shown) > 4 ? -1 : wall;
    }
    let t = target;
    if (this.jumpAt >= 0) {
      const p = (wall - this.jumpAt) / 160;
      if (p >= 1) this.jumpAt = -1;
      else t = this.jumpFrom + (target - this.jumpFrom) * (1 - Math.pow(1 - p, 3));
    }
    this.shown = t;
    return t;
  }

  private draw(wall: number) {
    const { ctx, pal, w, h } = this;
    if (!w || !h) return;
    this.drawn = true;
    this.stepZoom(wall);
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, w, h);
    const s = this.session;
    const song = s.song;
    if (song !== this.song) {
      this.song = song;
      this.maxDur = song ? Math.max(0, ...song.notes.map((n) => n.dur)) : 0;
    }
    this.drawLanes();
    this.lit.clear();
    let t = 0;
    if (song) {
      t = this.displayTime(wall);
      const tempo = s.clock.tempo;
      const visible = this.opts.lookahead * tempo;
      const pps = this.hitY / visible;
      this.drawMeasures(song, t, pps, visible);
      if (this.opts.pedal && song.pedal.length) this.drawPedalLane(song, t, pps, visible);
      this.drawNotes(song, t, pps, visible);
      this.drawRangeShade(t, pps);
    }
    this.drawHitLine(wall);
    this.drawKeyboard(t, wall);
    if (song) {
      this.drawLabels(wall);
      if (this.opts.pedal && song.pedal.length) this.drawPedalBadge(song, t);
      this.drawCountdown(wall);
    }
  }

  private drawLanes() {
    const { ctx, layout, hitY } = this;
    ctx.fillStyle = this.pal.grid;
    for (const k of layout.keys) {
      if (k.black) continue;
      const pc = k.midi % 12;
      if (pc === 0) ctx.fillRect(Math.round(k.x), 0, 1, hitY);
      else if (pc === 5) {
        ctx.globalAlpha = 0.5;
        ctx.fillRect(Math.round(k.x), 0, 1, hitY);
        ctx.globalAlpha = 1;
      }
    }
  }

  private drawMeasures(song: Song, t: number, pps: number, visible: number) {
    const { ctx, w, hitY, pal } = this;
    const chunkSet = new Set(this.opts.chunkStarts);
    ctx.font = `600 ${Math.round(Math.max(12, Math.min(17, w / 100)))}px ${FONT}`;
    ctx.textBaseline = 'bottom';
    for (let i = 0; i < song.measures.length; i++) {
      const mt = song.measures[i];
      if (mt < t - 0.05) continue;
      if (mt > t + visible) break;
      const y = Math.round(hitY - (mt - t) * pps) + 0.5;
      const strong = chunkSet.has(i);
      ctx.globalAlpha = strong ? 0.55 : 0.22;
      ctx.fillStyle = strong ? pal.accent : pal.dim;
      ctx.fillRect(0, y, w, strong ? 2 : 1);
      if (i < song.measures.length - 1) {
        ctx.globalAlpha = strong ? 0.9 : 0.5;
        ctx.fillStyle = strong ? pal.accent : pal.dim;
        ctx.fillText(String(measureLabel(song, i)), 8, y - 3);
      }
      const heat = this.opts.heat?.[i];
      if (heat && heat > 0 && i < song.measures.length - 1) {
        const y2 = hitY - (song.measures[i + 1] - t) * pps;
        ctx.globalAlpha = Math.min(0.35, 0.08 + heat * 0.27);
        ctx.fillStyle = pal.wrong;
        ctx.fillRect(w - 6, y2, 6, y - y2);
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawRangeShade(t: number, pps: number) {
    const s = this.session;
    if (s.state === 'idle' || !s.cfg || s.looking !== null) return;
    const { ctx, w, hitY } = this;
    ctx.fillStyle = this.pal.bg;
    ctx.globalAlpha = 0.55;
    const yEnd = hitY - (s.passTo - t) * pps;
    if (yEnd > 0) ctx.fillRect(0, 0, w, Math.min(hitY, yEnd));
    const yStart = hitY - (s.passFrom - t) * pps;
    if (yStart < hitY) ctx.fillRect(0, Math.max(0, yStart), w, hitY - Math.max(0, yStart));
    ctx.globalAlpha = 1;
  }

  private drawPedalLane(song: Song, t: number, pps: number, visible: number) {
    const { ctx, hitY, pal } = this;
    ctx.fillStyle = pal.dim;
    ctx.globalAlpha = 0.45;
    for (const p of song.pedal) {
      if (p.end < t || p.start > t + visible) continue;
      const y0 = Math.min(hitY, hitY - (p.start - t) * pps);
      const y1 = hitY - (p.end - t) * pps;
      if (y0 - y1 > 2) {
        roundRect(ctx, 2, y1 + 1, 4, y0 - y1 - 2, 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawNotes(song: Song, t: number, pps: number, visible: number) {
    const { ctx, hitY, layout, pal, opts } = this;
    const s = this.session;
    const listen = s.cfg?.mode === 'listen';
    // Листаем: все ноты яркие, а клавиши под линией загораются для обеих рук.
    const look = s.looking !== null;
    const inPass = s.state !== 'idle' && !!s.cfg && !look;
    const notes = song.notes;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = lowerBound(notes, t - this.maxDur - 0.1); i < notes.length; i++) {
      const n = notes[i];
      if (n.time > t + visible) break;
      const end = n.time + n.dur;
      if (end < t - 0.01) continue;
      const k = layout.byMidi.get(n.midi);
      const computer = inPass ? s.isComputer(n.part) : false;
      const outside = inPass && (n.time < s.passFrom - 1e-6 || n.time >= s.passTo - 1e-6);
      if (!outside && n.time <= t && end > t && (computer || listen || look)) this.lit.set(n.midi, n.part);
      if (!k) continue;
      const y0 = Math.min(hitY, hitY - (n.time - t) * pps);
      const y1 = hitY - (end - t) * pps;
      const hh = y0 - y1;
      if (hh < 1) continue;
      const inset = k.black ? 1 : Math.max(1.5, k.w * 0.06);
      const x = k.x + inset;
      const nw = k.w - inset * 2;
      const color = n.part === 'R' ? pal.rh : n.part === 'L' ? pal.lh : pal.bgNote;
      const black = k.black;
      const fill = black ? (n.part === 'R' ? pal.rhDark : n.part === 'L' ? pal.lhDark : pal.bgNoteDark) : color;
      let alpha = 1;
      if (inPass && !listen && !s.isUser(n.part)) alpha = 0.32;
      const v = s.verdict(n.id);
      if (v === 'missed') alpha = Math.min(alpha, 0.28);
      if (outside) alpha *= 0.3;
      const radius = Math.min(6, nw / 3);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fill;
      roundRect(ctx, x, y1, nw, hh, radius);
      ctx.fill();
      if (v && v !== 'missed' && alpha > 0.5) {
        ctx.globalAlpha = 0.28;
        ctx.fillStyle = '#ffffff';
        ctx.fill();
      }
      if (black && hh > 3) {
        // Яркая рамка цвета руки: тёмную ноту сразу видно как диез или бемоль, а руку узнаёшь по цвету.
        ctx.globalAlpha = alpha < 0.5 ? Math.min(1, alpha * 1.8) : alpha;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5;
        roundRect(ctx, x + 0.75, y1 + 0.75, nw - 1.5, hh - 1.5, radius - 0.75);
        ctx.stroke();
      } else if (alpha < 0.5) {
        ctx.globalAlpha = Math.min(1, alpha * 1.8);
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
      ctx.globalAlpha = alpha < 0.5 ? alpha * 1.6 : 1;
      let labelY = y0 - 10;
      if (opts.fingers && n.finger && hh > 20 && nw >= 12) {
        const r = Math.min(Math.max(8, nw * 0.2), 15, nw / 2 - 1, hh / 2 - 2);
        ctx.fillStyle = black ? TEXT_ON_DARK : pal.noteText;
        ctx.beginPath();
        ctx.arc(x + nw / 2, y0 - r - 3, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = fill;
        ctx.font = `700 ${Math.round(r * 1.25)}px ${FONT}`;
        ctx.fillText(String(n.finger), x + nw / 2, y0 - r - 2.5);
        labelY = y0 - 2 * r - 14;
      }
      if (opts.names !== 'off' && nw >= 15 && y0 - y1 > (labelY === y0 - 10 ? 18 : 40)) {
        ctx.fillStyle = black ? TEXT_ON_DARK : pal.noteText;
        const label = noteName(n.midi, opts.names, n.flat);
        const size = Math.max(9, Math.min(20, nw * 0.3, nw * 0.42 - (label.length > 2 ? 2 : 0)));
        ctx.font = `700 ${size}px ${FONT}`;
        ctx.fillText(label, x + nw / 2, labelY);
      }
      ctx.globalAlpha = 1;
    }
    ctx.textAlign = 'left';
  }

  private drawHitLine(wall: number) {
    const { ctx, w, hitY, pal } = this;
    const waiting = this.session.hud.get().waiting;
    const pulse = waiting ? 0.55 + 0.35 * Math.sin(wall / 180) : 0.6;
    const g = ctx.createLinearGradient(0, hitY - 14, 0, hitY);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, pal.accent);
    ctx.globalAlpha = 0.18 * pulse;
    ctx.fillStyle = g;
    ctx.fillRect(0, hitY - 14, w, 14);
    ctx.globalAlpha = pulse;
    ctx.fillStyle = pal.accent;
    ctx.fillRect(0, hitY - 2, w, 2);
    ctx.globalAlpha = 1;
  }

  private keyFill(midi: number, nextMap: Map<number, { part: Part; s: number }>, wall: number): { color: string; alpha: number } | null {
    const pal = this.pal;
    const down = this.session.userDown.get(midi);
    if (down) {
      const map: Record<KeyColor, string> = { R: pal.rh, L: pal.lh, wrong: pal.wrong, neutral: pal.neutral };
      return { color: map[down.color], alpha: 0.95 };
    }
    const lit = this.lit.get(midi);
    if (lit) return { color: lit === 'R' ? pal.rh : lit === 'L' ? pal.lh : pal.bgNote, alpha: 0.55 };
    const nx = nextMap.get(midi);
    if (nx) {
      const waiting = this.session.hud.get().waiting;
      const pulse = waiting ? 0.75 + 0.25 * Math.sin(wall / 160) : 1;
      return { color: nx.part === 'L' ? pal.lh : pal.rh, alpha: (0.18 + 0.32 * nx.s) * pulse };
    }
    if (this.hover === midi) return { color: pal.neutral, alpha: 0.25 };
    return null;
  }

  private drawKeyboard(t: number, wall: number) {
    const { ctx, layout, hitY, keyH, pal, opts } = this;
    const nextMap = new Map<number, { part: Part; s: number }>();
    for (const n of this.session.nextKeys(t)) nextMap.set(n.midi, { part: n.part, s: n.s });
    const blackH = Math.round(keyH * 0.62);
    ctx.fillStyle = pal.black;
    ctx.fillRect(0, hitY, this.w, keyH);
    ctx.textAlign = 'center';
    const grad = ctx.createLinearGradient(0, hitY, 0, hitY + keyH);
    grad.addColorStop(0, pal.whiteShade);
    grad.addColorStop(0.12, pal.white);
    grad.addColorStop(1, pal.white);
    for (const k of layout.keys) {
      if (k.black) continue;
      const x = k.x + 0.5;
      const kw = k.w - 1;
      ctx.fillStyle = grad;
      roundRect(ctx, x, hitY - 4, kw, keyH + 4 - 1, 4);
      ctx.fill();
      const f = this.keyFill(k.midi, nextMap, wall);
      if (f) {
        ctx.globalAlpha = f.alpha;
        ctx.fillStyle = f.color;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      const nx = nextMap.get(k.midi);
      if (nx && !this.session.userDown.has(k.midi)) this.drawPad(k.x, k.w, nx.part, nx.s, wall);
      this.drawWhiteLabels(k.midi, x, kw, blackH);
    }
    for (const k of layout.keys) {
      if (!k.black) continue;
      ctx.fillStyle = pal.black;
      roundRect(ctx, k.x, hitY - 4, k.w, blackH + 4, 3);
      ctx.fill();
      ctx.fillStyle = pal.blackTop;
      roundRect(ctx, k.x + 2, hitY + blackH - 9, k.w - 4, 6, 2);
      ctx.fill();
      const f = this.keyFill(k.midi, nextMap, wall);
      if (f) {
        ctx.globalAlpha = Math.min(1, f.alpha + 0.1);
        ctx.fillStyle = f.color;
        roundRect(ctx, k.x, hitY - 4, k.w, blackH + 4, 3);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      const nx = nextMap.get(k.midi);
      if (nx && !this.session.userDown.has(k.midi)) this.drawPad(k.x, k.w, nx.part, nx.s, wall);
      const label = opts.keyLabels?.get(k.midi);
      if (label && k.w > 11) {
        ctx.fillStyle = pal.dim;
        ctx.font = `600 ${Math.min(12, k.w * 0.5)}px ${FONT}`;
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(label, k.x + k.w / 2, hitY + blackH - 14);
      }
    }
    ctx.textAlign = 'left';
  }

  private drawWhiteLabels(midi: number, x: number, kw: number, blackH: number) {
    const { ctx, hitY, keyH, opts } = this;
    const cx = x + kw / 2;
    ctx.textBaseline = 'alphabetic';
    const isC = midi % 12 === 0;
    if (opts.names !== 'off' || isC) {
      const name = opts.names === 'solfege' ? noteName(midi, 'solfege') : noteName(midi, 'latin');
      const text = isC && opts.names !== 'solfege' ? `${name}${Math.floor(midi / 12) - 1}` : name;
      const size = Math.max(9, Math.min(15, kw * 0.36));
      if (kw >= 12) {
        ctx.font = `${isC ? 700 : 600} ${size}px ${FONT}`;
        ctx.fillStyle = isC ? '#5d6370' : '#8a8f99';
        ctx.fillText(text, cx, hitY + keyH - Math.max(8, kw * 0.22));
      }
    }
    const label = opts.keyLabels?.get(midi);
    if (label && kw >= 12) {
      ctx.font = `600 ${Math.max(10, Math.min(13, kw * 0.32))}px ${FONT}`;
      ctx.fillStyle = '#9aa0ab';
      ctx.fillText(label, cx, hitY + blackH + 18);
    }
  }

  private drawPad(x: number, w: number, part: Part, s: number, wall: number) {
    const { ctx, hitY, pal } = this;
    const waiting = this.session.hud.get().waiting;
    const pulse = waiting ? 0.7 + 0.3 * Math.sin(wall / 160) : 1;
    ctx.globalAlpha = (0.45 + 0.55 * s) * pulse;
    ctx.fillStyle = part === 'L' ? pal.lh : pal.rh;
    roundRect(ctx, x + 2, hitY - 8, w - 4, 6, 3);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  private drawLabels(wall: number) {
    const s = this.session;
    if (!s.labels.length) return;
    const { ctx, layout, hitY, pal } = this;
    s.labels = s.labels.filter((l) => wall - l.wall < 800);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.font = `600 13px ${FONT}`;
    for (const l of s.labels) {
      const k = layout.byMidi.get(l.midi);
      if (!k) continue;
      const p = (wall - l.wall) / 800;
      ctx.globalAlpha = 1 - p;
      ctx.fillStyle = pal.text;
      ctx.fillText(l.text, k.x + k.w / 2, hitY - 14 - p * 18);
    }
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }

  private drawPedalBadge(song: Song, t: number) {
    const { ctx, hitY, pal } = this;
    const expected = song.pedal.some((p) => p.start <= t && p.end > t);
    const user = this.session.userPedal;
    if (!expected && !user) return;
    const x = 14;
    const y = hitY - 40;
    const label = 'Педаль';
    ctx.font = `600 12px ${FONT}`;
    const tw = ctx.measureText(label).width + 20;
    roundRect(ctx, x, y, tw, 24, 12);
    if (user) {
      ctx.fillStyle = expected ? pal.accent : pal.neutral;
      ctx.fill();
      ctx.fillStyle = pal.bg;
    } else {
      ctx.strokeStyle = pal.lh;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.fillStyle = pal.lh;
    }
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + 10, y + 12.5);
  }

  private drawCountdown(wall: number) {
    const n = this.session.countdown(wall);
    if (n === null) return;
    const { ctx, w, hitY, pal } = this;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(Math.min(160, hitY * 0.4))}px ${FONT}`;
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = pal.text;
    ctx.fillText(String(n), w / 2, hitY * 0.45);
    ctx.globalAlpha = 1;
    ctx.textAlign = 'left';
  }
}
