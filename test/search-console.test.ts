/**
 * The Search Console extension with the program (ADR 0129): its manifest read
 * as the program reads it, and its package installed and run in its own
 * process, where it signs the token's request itself. Its own code is tested
 * beside it, in `search-console/test/`.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXTENSION_FORMAT, extensionAsks, parseExtension } from '../uhlaka/src/core/index.ts';
import { extensionHost } from '../uhlaka/src/site/extensions.ts';
import { Store } from '../uhlaka/src/site/store.ts';
import { packExtension } from '../uhlaka/tools/pack-extension.ts';
import manifest from '../search-console/manifest.json';

const dir = await mkdtemp(join(tmpdir(), 'uhlaka-search-console-'));
afterAll(() => rm(dir, { recursive: true, force: true }));

describe('the Search Console extension, as the program reads it', () => {
  test('is a package of the current format: a settings form, a tab of Statistics, and Google only', () => {
    const { pkg, problems } = parseExtension({ format: EXTENSION_FORMAT, manifest, code: 'export const actions = {};' });
    expect(problems).toEqual([]);
    expect(extensionAsks(pkg!.manifest)).toMatchObject({ egress: ['oauth2.googleapis.com', 'www.googleapis.com'], secrets: [expect.stringContaining('key')] });
    expect(pkg!.manifest.views.map((v) => [v.id, v.place])).toEqual([
      ['search-console.settings', 'settings'],
      ['search-console.report', 'stats'],
    ]);
  });
});

describe('the Search Console extension, packed and installed', () => {
  test('reads the report in its own process, through the program\'s fetch', async () => {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const key = JSON.stringify({ type: 'service_account', client_email: 'reader@project.iam.gserviceaccount.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
    const { file } = await packExtension(join(import.meta.dir, '..', 'search-console'), dir);
    const text = await Bun.file(file).text();
    const store = await Store.open(join(dir, 'site.db'));
    const called: string[] = [];
    const host = extensionHost(store, {
      log: () => {},
      fetch: async (url, init) => {
        called.push(url);
        if (url.startsWith('https://oauth2.googleapis.com/')) return Response.json({ access_token: 'tok' });
        const dimension = (JSON.parse(String(init.body)) as { dimensions: string[] }).dimensions[0];
        const asked = (JSON.parse(String(init.body)) as { endDate: string }).endDate;
        return Response.json({ rows: [{ keys: [dimension === 'date' ? asked : 'oak table'], clicks: 12, impressions: 340, position: 4.26 }] });
      },
    });
    try {
      await host.install(text, (await host.offer(text)).sha256);
      await host.enable('search-console', true);
      await store.saveExtensionRow('search-console', 'settings', { key, property: 'https://example.com/' });
      const report = (await host.run('search-console', 'report', { range: '30' })) as { totals: { value: number }[]; lists: { rows: unknown[] }[] };
      expect(report.totals.map((t) => t.value)).toEqual([12, 340, 3.5, 4.3]);
      expect(report.lists[0]?.rows).toEqual([{ label: 'oak table · #4.3', value: 12 }]);
      expect(called[0]).toBe('https://oauth2.googleapis.com/token');
      expect(called.slice(1).every((u) => u.startsWith('https://www.googleapis.com/webmasters/v3/sites/'))).toBe(true);
      expect(await store.extensionRows('search-console', 'reports')).toHaveLength(1);
    } finally {
      host.close();
      await store.close();
    }
  });
});
