import { defineSong } from '../../core/notation';

const phraseA = `E4@3:4 E4@3 F4@4 G4@5 | G4@5 F4@4 E4@3 D4@2 | C4@1 C4@1 D4@2 E4@3 |`;

export default defineSong({
  id: 'ode-to-joy',
  title: 'Ода к радости',
  composer: 'Людвиг ван Бетховен',
  level: 'easy',
  meter: [4, 4],
  bpm: 100,
  info: 'Тема финала Девятой симфонии, до мажор',
  source: 'Симфония № 9, ор. 125, IV часть (public domain)',
  rh: `
    ${phraseA} E4@3:4. D4@2:8 D4@2:2 |
    ${phraseA} D4@2:4. C4@1:8 C4@1:2 |
    D4@2:4 D4@2 E4@3 C4@1 | D4@2 E4@3:8 F4@4 E4@3:4 C4@1 | D4@2 E4@3:8 F4@4 E4@3:4 D4@2 | C4@1 D4@2 G3@1:2 |
    ${phraseA} D4@2:4. C4@1:8 C4@1:2 |
  `,
});
