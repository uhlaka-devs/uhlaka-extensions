/**
 * The Fan Courier extension with the program (ADR 0079): its manifest read as the
 * program reads it, and its package installed and run in its own process. Its
 * own code is tested beside it, in `fancourier/test/`.
 */
import { describe, expect, test } from 'bun:test';
import { EXTENSION_FORMAT, parseExtension } from '../uhlaka/src/core/index.ts';
import { actions } from '../fancourier/index.ts';
import manifest from '../fancourier/manifest.json';
import { account, place, fan } from '../fancourier/test/answers.ts';

describe('the Fan Courier extension, as the program reads it', () => {
  test('is a valid extension of the fourth format, and every action it declares is in its code', () => {
    const { problems, pkg } = parseExtension({ format: EXTENSION_FORMAT, manifest, code: 'export const actions = {}' });
    expect(problems).toEqual([]);
    for (const a of pkg!.manifest.actions) expect(Object.keys(actions)).toContain(a.name);
    expect(pkg!.manifest.egress).toEqual(['api.fancourier.ro']);
  });
});

describe('the Fan Courier extension, packed and installed', () => {
  test('answers checkout through the program, from its own process', async () => {
    const { mkdtemp, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { packExtension } = await import('../uhlaka/tools/pack-extension.ts');
    const { extensionHost } = await import('../uhlaka/src/site/extensions.ts');
    const { Store } = await import('../uhlaka/src/site/store.ts');
    const dir = await mkdtemp(join(tmpdir(), 'uhlaka-fan-'));
    try {
      const { file } = await packExtension('fancourier', dir);
      const text = await Bun.file(file).text();
      expect(JSON.parse(text).format).toBe(EXTENSION_FORMAT);
      const store = await Store.open(join(dir, 'site.db'));
      const reply = fan();
      const host = extensionHost(store, {
        log: () => {},
        fetch: async (url, init) => {
          const a = reply(new URL(url), { method: String(init.method ?? 'GET'), headers: {}, body: String(init.body ?? '') });
          return new Response(typeof a.body === 'string' ? a.body : JSON.stringify(a.body), { status: a.status ?? 200 });
        },
      });
      await host.install(text, (await host.offer(text)).sha256);
      await store.saveExtensionRow('fancourier', 'settings', account);
      const ways = await host.checkout.deliveries({ lines: [{ product: 'products/mug', variant: '', name: 'Mug', sku: '', weight: 400, price: 5000, quantity: 2 }], subtotal: 10000, weight: 800, currency: 'RON', address: place }, 'ro');
      expect(ways).toEqual([
        { id: 'fancourier:home', name: 'Fan Courier', price: 2000, free: null, pickup: '' },
        { id: 'fancourier:locker:FB001', name: 'FANbox: FANbox Mall', price: 1500, free: null, pickup: 'Str. Avram Iancu 1, Cluj Napoca' },
      ]);
      host.close();
      await store.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
