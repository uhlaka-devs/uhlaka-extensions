/**
 * The Romanian accounting software integration with the program (ADR 0081):
 * its manifest read as the program reads it, the shop lending it an order, and
 * its package run in its own process. Its own code is tested beside it, in
 * `accounting-ro/test/`.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXTENSION_FORMAT, extensionAsks, normalizeShopSettings, parseExtension } from '../uhlaka/src/core/index.ts';
import type { Invoicer } from '../uhlaka/src/parts/shop/pages.ts';
import { openShop } from '../uhlaka/src/parts/shop/shop.ts';
import { importOrders } from '../uhlaka/src/parts/shop/transfer.ts';
import { extensionHost } from '../uhlaka/src/site/extensions.ts';
import { Store, type User } from '../uhlaka/src/site/store.ts';
import { packExtension } from '../uhlaka/tools/pack-extension.ts';
import type { Order } from '../accounting-ro/index.ts';
import { actions } from '../accounting-ro/index.ts';
import manifest from '../accounting-ro/manifest.json';
import { courierHost, PDF } from '../courier/test/host.ts';
import { account, anOrder, oblioReplies } from '../accounting-ro/test/answers.ts';

describe('the Romanian accounting software integration, as the program reads it', () => {
  test('is a valid extension of the fourth format that answers both questions, reading the order', () => {
    const { problems, pkg } = parseExtension({ format: EXTENSION_FORMAT, manifest, code: 'export const actions = {}' });
    expect(problems).toEqual([]);
    for (const a of pkg!.manifest.actions) expect(Object.keys(actions)).toContain(a.name);
    expect(pkg!.manifest.egress).toEqual(['www.oblio.eu', 'ws.smartbill.ro', 'api.fgo.ro', '*.fgo.ro']);
    expect(pkg!.manifest.answers.map((a) => [a.question, a.action])).toEqual([
      ['invoice.make', 'make'],
      ['invoice.storno', 'storno'],
    ]);
    const asks = extensionAsks(pkg!.manifest);
    expect(asks.invoices).toBe(true);
    expect(asks.shop).toBe(true);
    // Nothing besides the order: no file of its own, no other data of the program.
    expect(pkg!.manifest.uses).toEqual(['orders']);
    expect(pkg!.manifest.actions.every((a) => !a.files && !a.on)).toBe(true);
  });
});

describe('the shop and the extension together', () => {
  const dir = mkdtemp(join(tmpdir(), 'uhlaka-accounting-ro-'));
  afterAll(async () => rm(await dir, { recursive: true, force: true }));

  test('an order the shop lends becomes an Oblio invoice, and its refund a storno', async () => {
    const store = await Store.open(join(await dir, 'site.db'));
    await store.setSite({ name: 'Atelier', url: 'https://example.com', language: 'ro', languages: [] });
    await store.setShopSettings(normalizeShopSettings({ on: true, invoices: 'manual' }));
    await importOrders(store, [
      {
        number: 1,
        state: 'paid',
        email: 'ana@example.com',
        language: 'ro',
        total: 7000,
        createdAt: '2026-11-27T10:00:00Z',
        updatedAt: '2026-11-27T10:00:00Z',
        data: {
          buyer: { name: 'Ana Pop', email: 'ana@example.com', phone: '0722', street: 'Str. Mare 2', town: 'Cluj-Napoca', county: 'Cluj', postcode: '', company: { name: 'Ana SRL', taxCode: 'RO123', registration: '' } },
          lines: [{ product: 'products/mug', variant: '', name: 'Mug', sku: 'M1', price: 5000, quantity: 1, rate: 21 }],
          shipping: { id: 'm1', name: 'Curier', price: 2000, pickup: '' },
          payment: 'transfer',
          transfer: null,
          totals: { subtotal: 5000, shipping: 2000, total: 7000, vat: [[21, 1215]] },
          vat: true,
          currency: 'RON',
          note: '',
          tracking: '',
          history: [],
        },
      },
    ] as unknown as Parameters<typeof importOrders>[1]);
    const [{ id }] = (await store.database().rows<{ id: string }>('SELECT id FROM shop_orders WHERE number = 1')) as [{ id: string }];
    const { host, calls } = courierHost(account, oblioReplies());
    // The program's part, as `extensionHost` does it: the action asked with the order.
    const invoicer: Invoicer = {
      who: async () => ({ name: 'accounting-ro', title: 'Romanian accounting software integration' }),
      async make(question, order, of) {
        const given = question === 'invoice.make' ? await actions.make({ question, order: order as Order }, host) : await actions.storno({ question, order: order as Order, invoice: of }, host);
        return { extension: 'accounting-ro', ...given };
      },
    };
    const shop = await openShop(store, () => invoicer);
    const owner = { id: 'u1', role: 'owner', email: 'o@example.com', name: 'Owner' } as unknown as User;
    const pressed = await shop.admin(new Request('http://x/api/shop/invoice', { method: 'POST' }), new URL('http://x/api/shop/invoice'), owner, { id });
    expect(((await pressed.json()) as { said?: string }).said).toBe('made');
    const sent = () => calls.filter((c) => c.url.pathname === '/api/docs/invoice').map((c) => JSON.parse(c.body) as Record<string, unknown>);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]).toMatchObject({ seriesName: 'UH', client: { name: 'Ana SRL', cif: 'RO123' }, collect: { type: 'Ordin de plata' } });
    expect((sent()[0]!.products as unknown[]).length).toBe(2);
    await shop.lent.refunded(id);
    for (let i = 0; i < 100 && sent().length < 2; i++) await Bun.sleep(10);
    expect(sent()[1]).toMatchObject({ referenceDocument: { type: 'Factura', seriesName: 'UH', number: '0053' } });
    expect((await store.orderFiles(id)).map((f) => f.name)).toEqual(['invoice-UH0053.pdf', 'storno-ST0002.pdf']);
  });
});

describe('packed and run by the program', () => {
  test('the bundle answers invoice.make through the runner, calling only Oblio, and the program keeps its answer', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'uhlaka-accounting-ro-pack-'));
    const store = await Store.open(join(folder, 'site.db'));
    try {
      const { file } = await packExtension('accounting-ro', folder);
      const text = await Bun.file(file).text();
      const out: string[] = [];
      const host = extensionHost(store, {
        log: () => {},
        fetch: async (url, init) => {
          out.push(`${init.method} ${url}`);
          const u = new URL(url);
          const a = oblioReplies()(u, { method: String(init.method), headers: {}, body: String(init.body ?? '') });
          return new Response(a.base64 ? Buffer.from(a.base64, 'base64') : typeof a.body === 'string' ? a.body : JSON.stringify(a.body), { status: a.status ?? 200 });
        },
      });
      await host.install(text, (await host.offer(text)).sha256);
      await store.saveExtensionRow('accounting-ro', 'settings', account);
      expect(await host.invoicing.who()).toEqual({ name: 'accounting-ro', title: 'Romanian accounting software integration' });
      const made = await host.invoicing.make('invoice.make', anOrder());
      expect(made).toEqual({ extension: 'accounting-ro', series: 'UH', number: '0053', link: 'https://www.oblio.eu/utils/show_file/?ic=1&id=2&it=3', pdf: PDF });
      const storno = await host.invoicing.make('invoice.storno', anOrder(), { series: 'UH', number: '0053' });
      expect([storno.series, storno.number]).toEqual(['ST', '0002']);
      expect(out.every((o) => o.includes('https://www.oblio.eu/'))).toBe(true);
      host.close();
    } finally {
      await store.close();
      await rm(folder, { recursive: true, force: true });
    }
  }, 20000);
});
