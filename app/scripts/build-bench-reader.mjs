// Copies the code that reads a Bench circuit into the Enclosure Generator, as one file.
// Run it when the Bench gets new boards or parts, from app/:
//   npm run build:bench-reader -- "/path/to/San3a-Academy-Benc"
// It only reads the Bench folder. The result is public/tools/enclosure-generator/vendor/bench-reader.js.
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const bench = resolve(process.argv[2] ?? '');
const engine = join(bench, 'packages/circuit-engine/src'), boards = join(bench, 'packages/board-data/src/index.ts');
if (!process.argv[2] || !existsSync(boards)) {
  console.error('Give the folder of the Bench project: npm run build:bench-reader -- "/path/to/San3a-Academy-Benc"');
  process.exit(1);
}
const outfile = fileURLToPath(new URL('../public/tools/enclosure-generator/vendor/bench-reader.js', import.meta.url));
await build({
  stdin: {
    contents: `import './partsKit'; import './partsBom';
      export { parseCircuit } from './schema'; export { buildNetlist } from './netlist'; export { allParts, partDef } from './parts';
      export { boardModel, pinIdOf } from '@san3a/board-data';`,
    resolveDir: engine, loader: 'ts'
  },
  bundle: true, format: 'esm', target: 'es2022', minifySyntax: true, minifyWhitespace: true, outfile,
  alias: { '@san3a/board-data': boards },
  banner: { js: '// Made by app/scripts/build-bench-reader.mjs from the San3a Academy Bench. Do not edit it here.' }
});
console.log(`Saved ${outfile}`);
