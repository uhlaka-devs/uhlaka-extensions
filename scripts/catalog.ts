/**
 * The list of extensions (ADR 0096 d3), from every release's `entry.json`:
 *
 *   GH_TOKEN=… bun scripts/catalog.ts <out-file>
 *
 * Each extension's newest version. The workflow then puts the file in the
 * release `catalog`, where every site reads it.
 */
import { catalogOf, REPOSITORY } from './lib.ts';

const out = Bun.argv[2] ?? 'catalog.json';
const headers = { accept: 'application/vnd.github+json', authorization: `Bearer ${process.env.GH_TOKEN ?? ''}` };
const entries: Record<string, unknown>[] = [];
for (let page = 1; ; page++) {
  const releases = (await (await fetch(`https://api.github.com/repos/${REPOSITORY}/releases?per_page=100&page=${page}`, { headers })).json()) as { tag_name: string; draft: boolean; assets: { name: string; url: string }[] }[];
  if (!Array.isArray(releases) || releases.length === 0) break;
  for (const release of releases) {
    const asset = release.assets.find((a) => a.name === 'entry.json');
    if (release.draft || !asset) continue;
    const response = await fetch(asset.url, { headers: { ...headers, accept: 'application/octet-stream' } });
    if (response.ok) entries.push((await response.json()) as Record<string, unknown>);
  }
}
const catalog = catalogOf(entries);
await Bun.write(out, `${JSON.stringify(catalog, null, 2)}\n`);
console.log(`${catalog.extensions.length} extensions in ${out}`);
