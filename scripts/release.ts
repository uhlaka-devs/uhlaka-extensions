/**
 * Releases one extension (ADR 0096 d2, d3), from the tag `<name>-v<version>`:
 *
 *   bun scripts/release.ts <tag> <key-file> <out-folder>
 *
 * Checks the tag against the manifest and the CHANGELOG.md, packs the folder
 * with the program's own tool and signs it, and writes beside the file its
 * entry in the list (`entry.json`) and its SHA-256 (`SHA256SUMS`).
 */
import { join } from 'node:path';
import { packExtension } from '../uhlaka/tools/pack-extension.ts';
import { changelogProblem, entryOf } from './lib.ts';

const [tag = '', keyFile = '', out = 'dist'] = Bun.argv.slice(2);
const at = tag.lastIndexOf('-v');
const name = tag.slice(0, at);
const version = tag.slice(at + 2);
if (at <= 0 || !(await Bun.file(join(name, 'manifest.json')).exists())) throw new Error(`"${tag}" does not name an extension: <name>-v<version>`);
const manifest = (await Bun.file(join(name, 'manifest.json')).json()) as { version: string };
if (manifest.version !== version) throw new Error(`the tag says ${version}, ${name}/manifest.json says ${manifest.version}`);
const problem = await changelogProblem(name);
if (problem) throw new Error(problem);
if (!keyFile || !(await Bun.file(keyFile).exists()) || (await Bun.file(keyFile).size) === 0) throw new Error('no key file: the secret UHLAKA_EXTENSION_KEY is not set (ADR 0096 d2)');
const { file, sha256 } = await packExtension(name, out, keyFile);
const fileName = file.split('/').pop() as string;
const packed = await Bun.file(file).text();
await Bun.write(join(out, 'entry.json'), `${JSON.stringify(entryOf(packed, tag, fileName, await Bun.file(join(name, 'CHANGELOG.md')).text()), null, 2)}\n`);
await Bun.write(join(out, 'SHA256SUMS'), `${sha256}  ${fileName}\n`);
console.log(`${sha256}  ${file}`);
