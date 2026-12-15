import { defineSong } from '../../core/notation';

// Источник: Mutopia Project, KV331_3_RondoAllaTurca.
// Сверено с Alte Mozart-Ausgabe (Breitkopf & Härtel, 1878).
// Повторы не выписаны: такт 8 идёт сразу со вторым окончанием (затакт к такту 9),
// такт 24 заканчивается на A4 без затакта к следующему разделу (ля мажор).
// Форшлаги G5 A5 в тактах 5-7 сыграны на долю, двумя 1/64 перед B5.
// Трель на B4 в такте 23 расписана тридцатьвторыми: верхняя нота C5 залигована
// с предыдущей четвертью, окончание трели A4 B4.
// Динамика по Alte Mozart-Ausgabe: p, crescendo в такте 19, sfp в начале такта 20.

export default defineSong({
  id: 'turkish-march',
  title: 'Турецкий марш',
  composer: 'Вольфганг Амадей Моцарт',
  level: 'hard',
  meter: [2, 4],
  pickup: '4',
  bpm: 120,
  info: 'Рондо alla turca, ля минор, такты 1-24 (без повторов)',
  source:
    'Mutopia Project: Rondo alla turca KV 331 (набор Rune Zedeler и Chris Sawer), лицензия Public Domain; ноты сверены с Alte Mozart-Ausgabe (Breitkopf & Härtel, 1878)',
  rh: `
    !p B4:16 A4 G#4 A4 |
    C5:8 r D5:16 C5 B4 C5 | E5:8 r F5:16 E5 D#5 E5 | B5:16 A5 G#5 A5 B5 A5 G#5 A5 | C6:4 A5:8 C6 |
    G5:64 A5 B5:16. [F#5 A5]:8 [E5 G5] [F#5 A5] | G5:64 A5 B5:16. [F#5 A5]:8 [E5 G5] [F#5 A5] |
    G5:64 A5 B5:16. [F#5 A5]:8 [E5 G5] [D#5 F#5] | E5:4 [C5 E5]:8 [D5 F5] |
    [E5 G5]:8 [E5 G5] A5:16 G5 F5 E5 | [B4 D5]:8~ [G4 D5] [C5 E5] [D5 F5] |
    [E5 G5]:8 [E5 G5] A5:16 G5 F5 E5 | [B4 D5]:4 [A4 C5]:8 [B4 D5] |
    [C5 E5]:8 [C5 E5] F5:16 E5 D5 C5 | [G#4 B4]:8~ [E4 B4] [A4 C5] [B4 D5] |
    [C5 E5]:8 [C5 E5] F5:16 E5 D5 C5 | [G#4 B4]:4 B4:16 A4 G#4 A4 |
    C5:8 r D5:16 C5 B4 C5 | E5:8 r F5:16 E5 D#5 E5 | B5:16 A5 G#5 A5 !mp B5 A5 G#5 A5 | !f C6:4 !p A5:8 B5 |
    C6:8 B5 A5 G#5 | A5:8 E5 F5 D5 | C5:4~ C5:32 B4 C5 B4 C5 B4 A4 B4 | A4:4 r |
  `,
  lh: `
    !p r:4 |
    A3:8 [C4 E4] [C4 E4] [C4 E4] | A3 [C4 E4] [C4 E4] [C4 E4] | A3 [C4 E4] A3 [C4 E4] | A3 [C4 E4] [C4 E4] [C4 E4] |
    E3 [B3 E4] [B3 E4] [B3 E4] | E3 [B3 E4] [B3 E4] [B3 E4] | E3 [B3 E4] B2 B3 | E3:4 r |
    C3:8 C4 E3 E4 | G3:4 r | C3:8 C4 E3 E4 | G3:4 r |
    A2:8 A3 C3 C4 | E3:4 r | A2:8 A3 C3 C4 | E3:4 r |
    A3:8 [C4 E4] [C4 E4] [C4 E4] | A3 [C4 E4] [C4 E4] [C4 E4] | A3 [C4 E4] !mp A3 [C4 E4] |
    !f F3 !p [A3 D#4] [A3 D#4] [A3 D#4] |
    E3 [A3 E4] D3 [F3 B3] | C3 [E3 A3] D3 [F3 B3] | [E3 A3] [E3 A3] [E3 G#3] [E3 G#3] | [A2 A3]:4 r |
  `,
});
