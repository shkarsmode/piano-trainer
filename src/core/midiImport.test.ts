import { Midi } from '@tonejs/midi';
import { describe, expect, it } from 'vitest';
import { analyzeMidi, buildSong } from './midiImport';

function file(build: (m: Midi) => void): Uint8Array {
  const m = new Midi();
  m.header.setTempo(120);
  build(m);
  return m.toArray();
}

describe('импорт MIDI', () => {
  it('две дорожки с именами рук, ударные выключены', () => {
    const bytes = file((m) => {
      const r = m.addTrack();
      r.name = 'Right Hand';
      const l = m.addTrack();
      l.name = 'Left Hand';
      const d = m.addTrack();
      d.name = 'Drums';
      d.channel = 9;
      for (let i = 0; i < 8; i++) {
        r.addNote({ midi: 72 + (i % 3), time: i * 0.5, duration: 0.4 });
        l.addNote({ midi: 48, time: i, duration: 0.9 });
        d.addNote({ midi: 36, time: i * 0.5, duration: 0.1 });
      }
    });
    const a = analyzeMidi(bytes, 'my_song.mid');
    expect(a.title).toBe('my song');
    expect(a.roles).toEqual(['R', 'L', 'off']);
    const s = buildSong(a, a.roles, 60, { id: 'u1', title: 'Песня' });
    expect(s.notes.filter((n) => n.part === 'R')).toHaveLength(8);
    expect(s.notes.filter((n) => n.part === 'L')).toHaveLength(8);
    expect(s.notes.some((n) => n.midi === 36)).toBe(false);
    expect(s.measures).toEqual([0, 2, 4, 6, 8]);
    expect(s.beats).toHaveLength(16);
    expect(s.notes[s.notes.length - 1].measure).toBe(3);
    expect(s.level).toBe('medium');
  });

  it('одна дорожка делится на руки по границе', () => {
    const bytes = file((m) => {
      const t = m.addTrack();
      t.addNote({ midi: 64, time: 0, duration: 1 });
      t.addNote({ midi: 59, time: 0, duration: 1 });
      t.addNote({ midi: 60, time: 1, duration: 1 });
    });
    const a = analyzeMidi(bytes, 'x.mid');
    expect(a.roles).toEqual(['split']);
    const s = buildSong(a, a.roles, 60, { id: 'u2', title: '' });
    expect(s.notes.map((n) => `${n.midi}${n.part}`)).toEqual(['59L', '64R', '60R']);
    const s2 = buildSong(a, a.roles, 62, { id: 'u2', title: '' });
    expect(s2.notes.find((n) => n.midi === 60)!.part).toBe('L');
  });

  it('одна партия фортепиано среди других: делится, остальное фон', () => {
    const bytes = file((m) => {
      const p = m.addTrack();
      p.name = 'Piano';
      p.instrument.number = 0;
      const s = m.addTrack();
      s.name = 'Strings';
      s.instrument.number = 48;
      const d = m.addTrack();
      d.channel = 9;
      for (let i = 0; i < 4; i++) {
        p.addNote({ midi: 72, time: i, duration: 0.5 });
        p.addNote({ midi: 48, time: i, duration: 1 });
        s.addNote({ midi: 64, time: i, duration: 1 });
        d.addNote({ midi: 36, time: i, duration: 0.1 });
      }
    });
    expect(analyzeMidi(bytes, 'band.mid').roles).toEqual(['split', 'bg', 'off']);
  });

  it('пустые первые такты убираются, размер 3/4 учитывается', () => {
    const bytes = file((m) => {
      m.header.timeSignatures.push({ ticks: 0, timeSignature: [3, 4] });
      m.header.update();
      const t = m.addTrack();
      t.addNote({ midi: 67, time: 3, duration: 0.5 });
      t.addNote({ midi: 69, time: 4.5, duration: 1.5 });
    });
    const a = analyzeMidi(bytes, 'waltz.mid');
    expect(a.meter).toEqual([3, 4]);
    const s = buildSong(a, ['R'], 60, { id: 'u3', title: 'Вальс' });
    expect(s.notes[0].time).toBeCloseTo(0);
    expect(s.measures.map((x) => +x.toFixed(3))).toEqual([0, 1.5, 3]);
    expect(s.beats.filter((b) => b.downbeat)).toHaveLength(2);
  });

  it('педаль читается из CC64, повторы одной ноты не накладываются', () => {
    const bytes = file((m) => {
      const t = m.addTrack();
      t.addNote({ midi: 60, time: 0, duration: 1.5 });
      t.addNote({ midi: 60, time: 1, duration: 1 });
      t.addCC({ number: 64, value: 1, time: 0.1 });
      t.addCC({ number: 64, value: 0, time: 1.9 });
    });
    const a = analyzeMidi(bytes, 'p.mid');
    const s = buildSong(a, ['R'], 60, { id: 'u4', title: 'p' });
    expect(s.notes).toHaveLength(2);
    expect(s.notes[0].dur).toBeCloseTo(1);
    expect(s.pedal).toHaveLength(1);
    expect(s.pedal[0].start).toBeCloseTo(0.1);
    expect(s.pedal[0].end).toBeCloseTo(1.9);
  });

  it('без дорожек для рук понятная ошибка', () => {
    const bytes = file((m) => {
      m.addTrack().addNote({ midi: 60, time: 0, duration: 1 });
    });
    const a = analyzeMidi(bytes, 'x.mid');
    expect(() => buildSong(a, ['bg'], 60, { id: 'u5', title: '' })).toThrow(/ни одной дорожки/);
  });
});
