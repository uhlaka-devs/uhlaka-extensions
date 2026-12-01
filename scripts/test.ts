/**
 * Runs this repository's tests, and not the program's in `uhlaka/`:
 *
 *   bun scripts/test.ts [more bun test arguments]
 */
import { extensionFolders } from './lib.ts';

const folders = ['./test', ...(await extensionFolders()).map((f) => `./${f}`), './courier'];
const run = Bun.spawn(['bun', 'test', ...folders, ...Bun.argv.slice(2)], { stdio: ['inherit', 'inherit', 'inherit'] });
process.exit(await run.exited);
