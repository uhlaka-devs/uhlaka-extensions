/**
 * The Cargus extension with the program (ADR 0079): its manifest read as the
 * program reads it, and its package installed and run in its own process. Its
 * own code is tested beside it, in `cargus/test/`.
 */
import { describe, expect, test } from 'bun:test';
import { EXTENSION_FORMAT, parseExtension } from '../uhlaka/src/core/index.ts';
import { actions } from '../cargus/index.ts';
import manifest from '../cargus/manifest.json';
import { account, place, cargus } from '../cargus/test/answers.ts';

describe('the Cargus extension, as the program reads it', () => {
  test('is a valid extension of the fourth format, and every action it declares is in its code', () => {
    const { problems, pkg } = parseExtension({ format: EXTENSION_FORMAT, manifest, code: 'export const actions = {}' });
    expect(problems).toEqual([]);
    for (const a of pkg!.manifest.actions) expect(Object.keys(actions)).toContain(a.name);
    expect(pkg!.manifest.egress).toEqual(['urgentcargus.azure-api.net']);
  });
});

describe('the Cargus extension, packed and installed', () => {
  test('answers checkout through the program, from its own process', async () => {
    const { mkdtemp, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { packExtension } = await import('../uhlaka/tools/pack-extension.ts');
    const { extensionHost } = await import('../uhlaka/src/site/extensions.ts');
    const { Store } = await import('../uhlaka/src/site/store.ts');
    const dir = await mkdtemp(join(tmpdir(), 'uhlaka-cargus-'));
    try {
      const { file } = await packExtension('cargus', dir);
      const text = await Bun.file(file).text();
      const store = await Store.open(join(dir, 'site.db'));
      const reply = cargus();
      const host = extensionHost(store, {
        log: () => {},
        fetch: async (url, init) => {
          const a = reply(new URL(url), { method: String(init.method ?? 'GET'), headers: {}, body: String(init.body ?? '') });
          return new Response(JSON.stringify(a.body), { status: a.status ?? 200 });
        },
      });
      await host.install(text, (await host.offer(text)).sha256);
      await store.saveExtensionRow('cargus', 'settings', account);
      const ways = await host.checkout.deliveries({ lines: [], subtotal: 10000, weight: 800, currency: 'RON', address: place }, 'ro');
      expect(ways.map((w) => w.id)).toEqual(['cargus:home', 'cargus:locker:9001']);
      host.close();
      await store.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
