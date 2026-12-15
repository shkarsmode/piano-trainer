import { readFileSync } from 'node:fs';
import { Midi } from '@tonejs/midi';
import { pitchLabel } from '../src/core/music';

const args = process.argv.slice(2);
const file = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

if (!file) {
  console.log('Использование: npm run midi-dump -- <file.mid> [--tracks 1,2] [--bars 1-16] [--pickup <четверти>]');
  process.exit(1);
}

const midi = new Midi(readFileSync(file));
const ppq = midi.header.ppq;
console.log(`ppq ${ppq}, длительность ${midi.duration.toFixed(1)} c`);
console.log('темпы:', midi.header.tempos.map((t) => `${t.ticks}:${t.bpm.toFixed(1)}`).join(' ') || 'нет');
console.log('размеры:', midi.header.timeSignatures.map((t) => `${t.ticks}:${t.timeSignature.join('/')}`).join(' ') || 'нет');
console.log('тональности:', midi.header.keySignatures.map((k) => `${k.ticks}:${k.key} ${k.scale}`).join(' ') || 'нет');

midi.tracks.forEach((t, i) => {
  const ns = t.notes;
  const lo = ns.length ? Math.min(...ns.map((n) => n.midi)) : 0;
  const hi = ns.length ? Math.max(...ns.map((n) => n.midi)) : 0;
  const ped = t.controlChanges[64]?.length ?? 0;
  console.log(
    `дорожка ${i}: "${t.name}" канал ${t.channel} инстр. ${t.instrument.number} ${t.instrument.name}${t.instrument.percussion ? ' (ударные)' : ''}, нот ${ns.length}` +
      (ns.length ? `, ${pitchLabel(lo)}..${pitchLabel(hi)}` : '') +
      (ped ? `, педаль ${ped}` : ''),
  );
});

const sigs = midi.header.timeSignatures.length
  ? midi.header.timeSignatures.map((s) => ({ ticks: s.ticks, n: s.timeSignature[0], d: s.timeSignature[1] }))
  : [{ ticks: 0, n: 4, d: 4 }];
const pickup = Math.round(Number(opt('pickup') ?? 0) * ppq);
const lastTick = Math.max(0, ...midi.tracks.flatMap((t) => t.notes.map((n) => n.ticks + n.durationTicks)));
const starts: number[] = [];
let tick = 0;
if (pickup > 0) {
  starts.push(0);
  tick = pickup;
}
while (tick <= lastTick) {
  starts.push(tick);
  const sig = [...sigs].reverse().find((s) => s.ticks <= tick) ?? sigs[0];
  tick += (ppq * 4 * sig.n) / sig.d;
}
starts.push(tick);

const barNo = (i: number) => (pickup > 0 ? i : i + 1);
const [from, to] = (opt('bars') ?? `1-${starts.length}`).split('-').map(Number);
const trackList = (opt('tracks') ?? midi.tracks.map((_, i) => i).join(',')).split(',').map(Number);
const fmt = (q: number) => (Number.isInteger(q) ? String(q) : q.toFixed(3).replace(/0+$/, ''));

for (const ti of trackList) {
  const t = midi.tracks[ti];
  if (!t || !t.notes.length) continue;
  console.log(`\n=== дорожка ${ti} "${t.name}" ===`);
  for (let i = 0; i < starts.length - 1; i++) {
    const no = barNo(i);
    if (no < from || no > to) continue;
    const ns = t.notes.filter((n) => n.ticks >= starts[i] && n.ticks < starts[i + 1]);
    if (!ns.length) continue;
    const groups = new Map<number, string[]>();
    for (const n of ns) {
      const at = (n.ticks - starts[i]) / ppq;
      groups.set(at, [...(groups.get(at) ?? []), `${pitchLabel(n.midi)}/${fmt(n.durationTicks / ppq)}`]);
    }
    const body = [...groups.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([at, ls]) => `${fmt(at)}:${ls.length > 1 ? '[' + ls.join(' ') + ']' : ls[0]}`);
    console.log(`такт ${no}: ${body.join('  ')}`);
  }
}
