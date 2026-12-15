import { defineSong } from '../../core/notation';

// Источник: Mutopia Project, moonlight1 (Berners, 1908, ред. A. Winterberger).
// Сверено с первым изданием (Cappi, Вена, 1802; скан Beethoven-Haus Bonn)
// и с изданием Durand (1915, ред. П. Дюка).
// Все триоли играет правая рука (в нотах они местами записаны на нижнем нотоносце),
// левая рука играет только басовые октавы. В оригинале везде pp; мелодия чуть громче для слышимости.
// В такте 9 мелодическое E4 укорочено до двух третей доли: на третьей триоли то же E4 звучит в триолях.
// В такте 15 мелодия начинается с B3 вместе с триолью, поэтому первая триоль без B3.
// Затакт B4 к следующей фразе (конец такта 15) не включён.

const rep = (group: string, times: number) => Array(times).fill(group).join(' ');

const melody = `
  !p r:1 | r | r | r |
  r:2 r:4 G#4:8. G#4:16 | G#4:2. G#4:8. G#4:16 | G#4:2 A4 | G#4:2 F#4:4 B4 |
  E4:4t r:8t r:4 r:2 | r:2 r:4 G4:8. G4:16 | G4:2. G4:8. G4:16 | G4:2. F#4:4 |
  F#4:2 G4:4 E4 | F#4:2 F#4 | B3:4 r r:2 |
`;

const triplets = `
  !pp G#3:8t C#4 E4 ${rep('G#3 C#4 E4', 3)} |
  ${rep('G#3 C#4 E4', 4)} |
  ${rep('A3 C#4 E4', 2)} ${rep('A3 D4 F#4', 2)} |
  G#3 B#3 F#4 G#3 C#4 E4 G#3 C#4 D#4 F#3 B#3 D#4 |
  E3 G#3 C#4 ${rep('G#3 C#4 E4', 3)} |
  ${rep('G#3 D#4 F#4', 4)} |
  ${rep('G#3 C#4 E4', 2)} ${rep('A3 C#4 F#4', 2)} |
  ${rep('G#3 B3 E4', 2)} ${rep('A3 B3 D#4', 2)} |
  ${rep('G#3 B3 E4', 4)} |
  ${rep('G3 B3 E4', 4)} |
  ${rep('G3 B3 F4', 4)} |
  G3 C4 E4 G3 B3 E4 G3 C#4 E4 F#3 C#4 E4 |
  ${rep('F#3 B3 D4', 2)} G3 B3 C#4 E3 B3 C#4 |
  ${rep('F#3 B3 D4', 2)} ${rep('F#3 A#3 C#4', 2)} |
  r:8t D4 F#4 B3 D4 F#4 ${rep('B3 D#4 F#4', 2)} |
`;

export default defineSong({
  id: 'moonlight',
  title: 'Лунная соната, 1-я часть',
  composer: 'Людвиг ван Бетховен',
  level: 'hard',
  meter: [2, 2],
  clicks: 4,
  bpm: 52,
  info: 'Adagio sostenuto, до-диез минор, такты 1-15',
  source:
    'Mutopia Project: Sonata No. 14 "Moonlight" (изд. Berners, 1908, ред. A. Winterberger), лицензия CC BY-SA 2.5; ноты сверены с первым изданием (Cappi, Вена, 1802) и изданием Durand (1915)',
  rh: [melody, triplets],
  lh: `
    !pp [C#2 C#3]:1 | [B1 B2] | [A1 A2]:2 [F#1 F#2] | [G#1 G#2] [G#1 G#2] |
    [C#2 G#2 C#3]:1 | [B#1 G#2 B#2] | [C#2 C#3]:2 [F#1 F#2] | [B1 B2] [B1 B2] |
    [E2 E3]:1 | [E2 E3] | [D2 D3] | [C2 C3]:4 [B1 B2] [A#1 A#2]:2 |
    [B1 B2]:2 E2:4 G2 | F#2:2 [F#1 F#2] | [B1 B2]:1 |
  `,
  // педаль меняется вместе с гармонией
  pedal: `
    P:1 | P | P:2 P | P:4 P P P |
    P:1 | P | P:2 P | P P |
    P:1 | P | P | P:4 P P P |
    P:2 P:4 P | P:2 P | P P |
  `,
});
