/**
 * e-Factura (Romania) with the program (ADR 0122 d5, d8): its manifest read
 * as the program reads it, then packed, installed and run: an invoice the
 * shop makes is told to it, written under CIUS-RO from the program's own
 * data, uploaded to an ANAF answered here, and the order says where it is.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EXTENSION_FORMAT, extensionAsks, normalizeShopSettings, parseExtension } from '../uhlaka/src/core/index.ts';
import { openShop } from '../uhlaka/src/parts/shop/shop.ts';
import { importOrders } from '../uhlaka/src/parts/shop/transfer.ts';
import { extensionHost } from '../uhlaka/src/site/extensions.ts';
import { Store, type User } from '../uhlaka/src/site/store.ts';
import { packExtension } from '../uhlaka/tools/pack-extension.ts';
import { actions } from '../efactura-ro/index.ts';
import manifest from '../efactura-ro/manifest.json';

const SELLER = { name: 'Atelier SRL', street: 'Str. Lungă 12', town: 'Brașov', region: 'Brașov', postcode: '500000', country: 'RO', vatId: 'RO12345674', registration: 'J08/123/2020', email: 'facturi@atelier.ro' };

describe('e-Factura (Romania), as the program reads it', () => {
  test('a valid extension that hears the site’s invoices, reads orders, and calls only ANAF', () => {
    const { problems, pkg } = parseExtension({ format: EXTENSION_FORMAT, manifest, code: 'export const actions = {}' });
    expect(problems).toEqual([]);
    for (const a of pkg!.manifest.actions) expect(Object.keys(actions)).toContain(a.name);
    expect(pkg!.manifest.egress).toEqual(['logincert.anaf.ro', 'api.anaf.ro']);
    expect(pkg!.manifest.events).toEqual([
      { on: 'invoice.made', action: 'send' },
      { on: 'invoice.cancelled', action: 'send' },
    ]);
    expect(pkg!.manifest.routes).toEqual([{ path: 'anaf', action: 'anaf', methods: ['GET'] }]);
    expect(pkg!.manifest.later).toEqual(['upload', 'check']);
    const asks = extensionAsks(pkg!.manifest);
    expect(asks.shop).toBe(true);
    // It makes no invoice: the program does (ADR 0122 d1).
    expect(asks.invoices).toBe(false);
  });
});

describe('packed and run by the program', () => {
  const dir = mkdtemp(join(tmpdir(), 'uhlaka-efactura-ro-'));
  afterAll(async () => rm(await dir, { recursive: true, force: true }));

  test('an invoice the shop makes goes to uploadb2c under CIUS-RO; the order says sent, then accepted', async () => {
    const folder = await dir;
    const store = await Store.open(join(folder, 'site.db'));
    await store.setSite({ name: 'Atelier', url: 'https://example.com', language: 'ro', languages: [] });
    await store.setShopSettings(normalizeShopSettings({ on: true, invoices: 'auto', maker: 'uhlaka', seller: SELLER }));
    await importOrders(store, [
      {
        number: 1,
        state: 'waiting',
        email: 'ana@example.com',
        language: 'ro',
        total: 7000,
        createdAt: '2026-12-11T10:00:00Z',
        updatedAt: '2026-12-11T10:00:00Z',
        data: {
          buyer: { name: 'Ana Pop', email: 'ana@example.com', phone: '0722', street: 'Calea Victoriei 1', town: 'București, Sector 1', county: 'București', postcode: '010061', country: 'RO', company: null },
          lines: [{ product: 'products/mug', variant: '', name: 'Mug', sku: 'M1', price: 5000, quantity: 1, rate: 21 }],
          shipping: { id: 'm1', name: 'Curier', price: 2000, pickup: '', rate: 21 },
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
    const out: { url: string; body: string }[] = [];
    const signed = 'UEsDBAoAAAAAAAAAIQAAAAAAAAAAAAAAAAAAAAAAAA==';
    const host = extensionHost(store, {
      log: () => {},
      fetch: async (url, init) => {
        out.push({ url, body: String(init.body ?? '') });
        const u = new URL(url);
        if (u.pathname.endsWith('/uploadb2c')) return new Response('<header ExecutionStatus="0" index_incarcare="5012345678"/>');
        if (u.pathname.endsWith('/stareMesaj')) return new Response('<header stare="ok" id_descarcare="3001"/>');
        if (u.pathname.endsWith('/descarcare')) return new Response(Buffer.from(signed, 'base64'));
        return new Response('no', { status: 404 });
      },
    });
    const unlisten = host.listen();
    try {
      const { file } = await packExtension('efactura-ro', folder);
      const text = await Bun.file(file).text();
      await host.install(text, (await host.offer(text)).sha256);
      await store.saveExtensionRow('efactura-ro', 'settings', { cif: 'RO12345674', client_id: 'c', client_secret: 's', test: true });
      await store.saveExtensionRow('efactura-ro', 'connection', { access: 'a1', refresh: 'r1', expires: Date.now() + 80 * 86_400_000, environment: 'test' });

      const shop = await openShop(store);
      await shop.lent.paid(id);
      const owner = { id: 'u1', role: 'owner', email: 'o@example.com', name: 'Owner' } as unknown as User;
      const shown = async () => {
        const answer = await shop.admin(new Request(`http://x/api/shop/orders?id=${id}`), new URL(`http://x/api/shop/orders?id=${id}`), owner, {});
        return ((await answer.json()) as { invoices: { list: { id: string; sent: { state: string; reference: string; place: string }[] }[] } }).invoices.list[0];
      };
      for (let i = 0; i < 300 && !(await shown())?.sent.length; i++) await Bun.sleep(20);
      const invoice = (await shown()) as NonNullable<Awaited<ReturnType<typeof shown>>>;
      expect(invoice.sent).toEqual([expect.objectContaining({ extension: 'efactura-ro', place: 'e-Factura (ANAF)', state: 'sending' })]);

      // The queued upload, as the clock runs it: once what the extension wrote on hearing of the
      // invoice is kept (an action's writes are committed when it returns, after the order shows it).
      for (let i = 0; i < 300 && !(await store.extensionRows('efactura-ro', 'sent')).length; i++) await Bun.sleep(20);
      // Queued twice, as when a sign-in sends on what waited, it goes once (ADR 0110 d6).
      await Promise.all([1, 2].map(() => host.run('efactura-ro', 'upload', { input: { invoice: invoice.id }, tries: 0 })));
      expect(out.filter((o) => o.url.includes('/uploadb2c'))).toHaveLength(1);
      expect(out[0]?.url).toBe('https://api.anaf.ro/test/FCTEL/rest/uploadb2c?standard=UBL&cif=12345674');
      const sentFile = out[0]?.body ?? '';
      expect(sentFile).toContain('urn:efactura.mfinante.ro:CIUS-RO:1.0.1');
      expect(sentFile).toContain('<cbc:CityName>SECTOR1</cbc:CityName><cbc:PostalZone>010061</cbc:PostalZone><cbc:CountrySubentity>RO-B</cbc:CountrySubentity>');
      expect(sentFile).toContain('<cbc:ID>UH-0001</cbc:ID>');
      expect(sentFile).toContain('<cbc:TaxInclusiveAmount currencyID="RON">70.00</cbc:TaxInclusiveAmount>');
      expect((await shown())?.sent[0]).toMatchObject({ state: 'sent', reference: '5012345678' });

      await host.run('efactura-ro', 'check', { input: { invoice: invoice.id, round: 0 }, tries: 0 });
      expect((await shown())?.sent[0]).toMatchObject({ state: 'accepted', reference: '5012345678' });
      const files = await store.orderFiles(id);
      expect(files.map((f) => [f.name, f.buyer])).toContainEqual(['e-factura-UH-0001.zip', false]);
      expect(out.every((o) => o.url.startsWith('https://api.anaf.ro/'))).toBe(true);
    } finally {
      unlisten();
      host.close();
      await store.close();
    }
  }, 30000);
});
