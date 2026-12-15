import { defineSong } from '../../core/notation';

// Источник: Mutopia Project, fur_Elise_WoO59.ly (Breitkopf & Härtel, 1888).
// Повтор первой части выписан: такты 1-7, первая вольта, снова 1-7, вторая вольта,
// затем такты 10-22 оригинала и заключительный такт пьесы (A4 и октава A1-A2 в басу).

// Такты 1-7 оригинала (они же такты 16-22)
const themeR = `
  E5:16 D#5 E5 B4 D5 C5 | A4:8 r:16 C4 E4 A4 | B4:8 r:16 E4 G#4 B4 | C5:8 r:16 E4 E5 D#5 |
  E5:16 D#5 E5 B4 D5 C5 | A4:8 r:16 C4 E4 A4 | B4:8 r:16 E4 C5 B4 |`;
const themeL = `
  r:4. | A2:16 E3 A3 r r:8 | E2:16 E3 G#3 r r:8 | A2:16 E3 A3 r r:8 |
  r:4. | A2:16 E3 A3 r r:8 | E2:16 E3 G#3 r r:8 |`;
const themePedal = `r:4. | P:4. | P | P | r | P | P |`;

export default defineSong({
  id: 'fur-elise',
  title: 'К Элизе',
  composer: 'Людвиг ван Бетховен',
  level: 'medium',
  meter: [3, 8],
  pickup: '8',
  bpm: 72,
  info: 'Основная тема, ля минор, такты 1-22 (повтор и обе вольты выписаны)',
  source: 'Mutopia Project: Für Elise WoO 59 (Breitkopf & Härtel, 1888), лицензия Public Domain',
  rh: `
    !p E5:16 D#5 |
    ${themeR}
    A4:4 E5:16 D#5 |                         % первая вольта и затакт повтора
    ${themeR}
    A4:8 r:16 B4 C5 D5 |                     % вторая вольта
    E5:8. G4:16 F5 E5 | D5:8. F4:16 E5 D5 | C5:8. E4:16 D5 C5 | B4:8 r:16 E4 E5 r |
    r:16 E5 E6 r r D#5 | E5:8 r:16 D#5 E5 D#5 |
    ${themeR}
    A4:8 r:4 |
  `,
  lh: `
    !pp r:8 |
    ${themeL}
    A2:16 E3 A3 r r:8 |
    ${themeL}
    A2:16 E3 A3 r r:8 |
    C3:16 G3 C4 r r:8 | G2:16 G3 B3 r r:8 | A2:16 E3 A3 r r:8 | E2:16 E3 E4 r r E4 |
    E5:16 r r D#5 E5 r | r:16 D#5 E5 r r:8 |
    ${themeL}
    [A1 A2]:8 r:4 |
  `,
  // педаль по изданию: в тактах 12-14 оригинала педаль держится три такта
  pedal: `
    r:8 |
    ${themePedal}
    r:4. |
    ${themePedal}
    r:4. |
    P:4. | P | P~ | P~ | P | r | r | P | P | P | r | P | P |
    r:4. |
  `,
});
