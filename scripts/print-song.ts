import { describeSong } from '../src/core/describe';
import { compileSong, type SongDef } from '../src/core/notation';

const id = process.argv[2];
if (!id) {
  console.log('Использование: npm run print-song -- <id>');
  process.exit(1);
}
const mod = (await import(`../src/data/songs/${id}.ts`)) as { default: SongDef };
console.log(describeSong(compileSong(mod.default)));
