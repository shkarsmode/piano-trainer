import { defineSong } from '../../core/notation';

// Источник: Mutopia Project, gymnopedie_1.ly (Dover, перепечатка первого издания 1888 г.).
// Правая рука: мелодия без изменений. Левая рука: бас оригинала на первую долю
// (четвертью, звук держит педаль) и аккорд оригинала на вторую долю.
// В тактах 9-12 мелодия держит F#4, поэтому в аккордах левой руки F#4 опущен.

const G = `G2:4 [B3 D4 F#4]:2 |`; // G - B D F#
const D = `D2:4 [A3 C#4 F#4]:2 |`; // D - A C# F#

export default defineSong({
  id: 'gymnopedie-1',
  title: 'Гимнопедия № 1',
  composer: 'Эрик Сати',
  level: 'medium',
  meter: [3, 4],
  bpm: 66,
  info: 'Начало и первая мелодическая фраза, ре мажор, такты 1-21',
  source: 'Mutopia Project: Gymnopédie No. 1 (Dover, перепечатка издания 1888 г.), лицензия Public Domain',
  rh: `
    r:2. | r | r | r |
    !p r:4 F#5 A5 | G5 F#5 C#5 | B4 C#5 D5 | A4:2. |
    F#4:2.~ | F#4~ | F#4~ | F#4 |
    r:4 F#5 A5 | G5 F#5 C#5 | B4 C#5 D5 | A4:2. |
    C#5:2. | F#5 | E4~ | E4~ | E4 |
  `,
  lh: `
    !pp ${G} ${D} ${G} ${D}
    ${G} ${D} ${G} ${D}
    G2:4 [B3 D4]:2 | D2:4 [A3 C#4]:2 | G2:4 [B3 D4]:2 | D2:4 [A3 C#4]:2 |
    ${G} ${D} ${G} ${D}
    F#2:4 [A3 C#4 F#4]:2 | B1:4 [B3 D4 F#4]:2 | E2:4 [G3 B3]:2 | E2:4 [B3 D4 G4]:2 | D2:4 [F3 A3 D4]:2 |
  `,
  pedal: `
    P:2. | P | P | P | P | P | P | P | P | P | P | P | P | P | P | P | P | P | P | P | P |
  `,
});
