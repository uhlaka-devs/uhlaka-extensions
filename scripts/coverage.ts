/**
 * The extensions' line coverage, held to a floor as the program's is:
 *
 *   bun scripts/test.ts --coverage --coverage-reporter=lcov --coverage-dir=coverage
 *   bun scripts/coverage.ts coverage --lines=96 --file=85
 *
 * It fails when the extensions' code together is below `--lines`, when one
 * file is below `--file`, or when a file of an extension was loaded by no
 * test: `bun test` counts only the files the tests import, and a file nobody
 * measures is where coverage hides. The program in `uhlaka/` is left out: its
 * own repository measures it.
 */
import { Glob } from 'bun';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { extensionFolders } from './lib.ts';

export interface Measured {
  file: string;
  covered: number;
  total: number;
}

/** What the tests measure: every file of an extension and of `courier/`, and the scripts' library. Tests, types and the workflows' entry points are not. */
export async function sourcesOf(root = '.'): Promise<string[]> {
  const folders = [...(await extensionFolders(root)), 'courier'];
  const found: string[] = ['scripts/lib.ts'];
  for (const folder of folders)
    for await (const path of new Glob(`${folder}/**/*.ts`).scan({ cwd: root }))
      if (!/(^|\/)test\/|\.test\.ts$|\.d\.ts$|(^|\/)node_modules\//.test(path)) found.push(path);
  return [...new Set(found)].sort();
}

/** Each file's lines from an lcov file, by its path from `root`. */
export function fromLcov(text: string, root: string): Map<string, Measured> {
  const out = new Map<string, Measured>();
  let current: Measured | null = null;
  for (const row of text.split('\n')) {
    if (row.startsWith('SF:')) {
      const file = relative(root, resolve(root, row.slice(3).trim()));
      current = out.get(file) ?? { file, covered: 0, total: 0 };
      out.set(file, current);
    } else if (row.startsWith('LF:') && current) current.total = Number(row.slice(3));
    else if (row.startsWith('LH:') && current) current.covered = Number(row.slice(3));
  }
  return out;
}

const percent = (covered: number, total: number): number => (total ? (100 * covered) / total : 100);

/** The table to print and what fails, for these sources. */
export function check(measured: Map<string, Measured>, sources: string[], limits: { lines?: number; file?: number }): { lines: string[]; failures: string[] } {
  const files = sources.flatMap((s) => measured.get(s) ?? []);
  const covered = files.reduce((n, f) => n + f.covered, 0);
  const total = files.reduce((n, f) => n + f.total, 0);
  const width = Math.max(10, ...files.map((f) => f.file.length));
  const lines = files.map((f) => `${f.file.padEnd(width)}  ${percent(f.covered, f.total).toFixed(1).padStart(5)}%  ${String(f.total - f.covered).padStart(4)} lines not run`);
  const whole = percent(covered, total);
  lines.push('', `${'All files'.padEnd(width)}  ${whole.toFixed(1).padStart(5)}%  ${covered} of ${total} lines`);
  const failures: string[] = [];
  for (const s of sources) if (!measured.has(s)) failures.push(`${s} is measured by no test`);
  if (whole < (limits.lines ?? 0)) failures.push(`the extensions are at ${whole.toFixed(1)}%, under ${limits.lines}%`);
  for (const f of files) if (percent(f.covered, f.total) < (limits.file ?? 0)) failures.push(`${f.file} is at ${percent(f.covered, f.total).toFixed(1)}%, under ${limits.file}%`);
  return { lines, failures };
}

if (import.meta.main) {
  const args = Bun.argv.slice(2);
  const option = (name: string): number => Number(args.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? 0);
  const dir = args.find((a) => !a.startsWith('--')) ?? 'coverage';
  const lcov = join(dir, 'lcov.info');
  if (!existsSync(lcov)) {
    console.error(`${lcov} is missing: run the tests with --coverage --coverage-reporter=lcov --coverage-dir=${dir} first`);
    process.exit(1);
  }
  const { lines, failures } = check(fromLcov(readFileSync(lcov, 'utf8'), process.cwd()), await sourcesOf(), { lines: option('lines'), file: option('file') });
  console.log(lines.join('\n'));
  if (failures.length) {
    console.error(`\n${failures.join('\n')}`);
    process.exit(1);
  }
}
