/**
 * What the release workflow writes (ADR 0096 d3, d6): each extension's entry
 * in the list of extensions, the list itself, and the check that a version
 * raised says what changed.
 */
import { join } from 'node:path';

export const REPOSITORY = 'uhlaka-devs/uhlaka-extensions';
export const DOWNLOADS = `https://github.com/${REPOSITORY}/releases/download`;
/** How many versions' changes an entry carries. */
const CHANGES_KEPT = 10;

export interface Change {
  version: string;
  notes: string;
}

/** The versions a CHANGELOG.md speaks of, newest first: each `## <version>` and the text under it. */
export function changesOf(text: string): Change[] {
  const out: Change[] = [];
  for (const part of text.split(/^## /m).slice(1)) {
    const [head = '', ...rest] = part.split('\n');
    const version = head.trim();
    if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) continue;
    // Each paragraph on one line; paragraphs apart.
    const notes = rest.join('\n').trim().split(/\n{2,}/).map((p) => p.replace(/\s*\n\s*/g, ' ')).join('\n\n');
    out.push({ version, notes });
  }
  return out;
}

/** Why an extension's folder cannot be released, or null: its CHANGELOG.md must start with its manifest's version. */
export async function changelogProblem(folder: string): Promise<string | null> {
  const manifest = (await Bun.file(join(folder, 'manifest.json')).json()) as { version?: string };
  const file = Bun.file(join(folder, 'CHANGELOG.md'));
  if (!(await file.exists())) return `${folder}: no CHANGELOG.md`;
  const [first] = changesOf(await file.text());
  if (first?.version !== manifest.version) return `${folder}: CHANGELOG.md starts with ${first?.version ?? 'no version'}, the manifest says ${manifest.version}; add a "## ${manifest.version}" entry at its top`;
  return null;
}

/** The folders that are extensions: those with a manifest. */
export async function extensionFolders(root = '.'): Promise<string[]> {
  const found: string[] = [];
  for await (const path of new Bun.Glob('*/manifest.json').scan({ cwd: root })) if (!path.startsWith('uhlaka/') && !path.startsWith('node_modules/')) found.push(path.split('/')[0] as string);
  return found.sort();
}

/** One extension's entry in the list, from its packed file. */
export function entryOf(packed: string, tag: string, fileName: string, changelog: string): Record<string, unknown> {
  const { manifest } = JSON.parse(packed) as { manifest: Record<string, string> };
  return {
    name: manifest.name,
    displayName: manifest.displayName ?? manifest.name,
    description: manifest.description ?? '',
    publisher: manifest.publisher ?? '',
    version: manifest.version,
    uhlakaMinVersion: manifest.uhlakaMinVersion ?? '0.0.0',
    uhlakaMaxVersion: manifest.uhlakaMaxVersion ?? '',
    url: `${DOWNLOADS}/${tag}/${fileName}`,
    sha256: new Bun.CryptoHasher('sha256').update(packed).digest('hex'),
    changes: changesOf(changelog).slice(0, CHANGES_KEPT),
  };
}

/** Whether version `a` comes after `b` (a release after its pre-releases). */
export function after(a: string, b: string): boolean {
  const split = (v: string) => {
    const [core = '', pre = ''] = v.split(/-(.*)/s);
    return { core: core.split('.').map(Number), pre };
  };
  const [x, y] = [split(a), split(b)];
  for (let i = 0; i < 3; i++) if ((x.core[i] ?? 0) !== (y.core[i] ?? 0)) return (x.core[i] ?? 0) > (y.core[i] ?? 0);
  if (x.pre === y.pre) return false;
  if (!x.pre || !y.pre) return !x.pre;
  return x.pre.localeCompare(y.pre, 'en', { numeric: true }) > 0;
}

/** The list: of every entry released, each extension's newest. */
export function catalogOf(entries: Record<string, unknown>[]): { format: string; extensions: Record<string, unknown>[] } {
  const newest = new Map<string, Record<string, unknown>>();
  for (const e of entries) {
    const before = newest.get(String(e.name));
    if (!before || after(String(e.version), String(before.version))) newest.set(String(e.name), e);
  }
  return { format: 'uhlaka.catalog/1', extensions: [...newest.values()].sort((a, b) => String(a.name).localeCompare(String(b.name))) };
}
