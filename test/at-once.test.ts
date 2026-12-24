/**
 * Asked for twice at the same moment, done once (ADR 0110 d6): two visitors
 * who want times that overlap, a courier's AWB. And made once by a courier whose
 * answer was lost: found at the next try. Each extension runs in the
 * program, whose claims make one wait for the other. An invoice queued twice
 * for ANAF is in `efactura-ro.test.ts`.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as cargusAnswers from '../cargus/test/answers.ts';
import * as fanAnswers from '../fancourier/test/answers.ts';
import * as samedayAnswers from '../sameday/test/answers.ts';
import { anOrder, type Order, type Reply } from '../courier/test/host.ts';
import { shopGate } from '../uhlaka/src/parts/shop/gate.ts';
import { extensionHost } from '../uhlaka/src/site/extensions.ts';
import type { Mail } from '../uhlaka/src/site/mail.ts';
import { startRuntime } from '../uhlaka/src/site/runtime.ts';
import { startEditor } from '../uhlaka/src/site/server.ts';
import { Store } from '../uhlaka/src/site/store.ts';
import plain from '../uhlaka/styles/plain.json';
import { packExtension } from '../uhlaka/tools/pack-extension.ts';

const dir = await mkdtemp(join(tmpdir(), 'uhlaka-at-once-'));
afterAll(() => rm(dir, { recursive: true, force: true }));

/** The next weekday at least three days away: open, and far enough for any notice. */
function weekday(): string {
  let at = Date.now() + 3 * 86_400_000;
  while ([0, 6].includes(new Date(at).getUTCDay())) at += 86_400_000;
  return new Date(at).toISOString().slice(0, 10);
}

let sites = 0;
/** An extension packed and installed in a site of its own, the services it calls answered by `reply` after a moment. */
async function site(name: string, reply: Reply) {
  const store = await Store.open(join(dir, `${name}-${++sites}.db`));
  const asked: string[] = [];
  const host = extensionHost(store, {
    log: () => {},
    fetch: async (url, init) => {
      const at = new URL(url);
      asked.push(at.pathname);
      // Long enough for the other to arrive meanwhile.
      await Bun.sleep(60);
      const a = reply(at, { method: String(init.method ?? 'GET'), headers: {}, body: String(init.body ?? '') });
      const body = a.base64 !== undefined ? Buffer.from(a.base64, 'base64') : typeof a.body === 'string' ? a.body : JSON.stringify(a.body);
      return new Response(body, { status: a.status ?? 200 });
    },
  });
  const { file } = await packExtension(name, dir);
  const pkg = await Bun.file(file).text();
  await host.install(pkg, (await host.offer(pkg)).sha256);
  return { store, host, asked };
}

describe('a courier asked twice at once for the AWB of an order', () => {
  const couriers = [
    ['sameday', samedayAnswers.sameday(), samedayAnswers.account, samedayAnswers.ours, '/api/awb'],
    ['cargus', cargusAnswers.cargus(), cargusAnswers.account, cargusAnswers.ours, '/api/Awbs'],
    ['fancourier', fanAnswers.fan(), fanAnswers.account, (over: Partial<Order>) => anOrder({ shipping: { id: 'fancourier:home', name: 'Fan Courier', price: 2000, pickup: '' }, ...over }), '/intern-awb'],
  ] as const;
  for (const [name, reply, account, ours, path] of couriers) {
    test(`${name}: one AWB is made, and both say it`, async () => {
      const { store, host, asked } = await site(name, reply);
      try {
        await store.saveExtensionRow(name, 'settings', account);
        await store.setShopSettings({ on: true, cod: true, terms: '/terms/', shipping: [] });
        await shopGate(store).formOrder({ title: 'Order', email: 'ana@example.com', name: 'Ana', total: 12000 } as Parameters<ReturnType<typeof shopGate>['formOrder']>[0]);
        const [{ id }] = (await store.database().rows<{ id: string }>('SELECT id FROM shop_orders')) as [{ id: string }];
        const order = ours({ id });
        const said = (await Promise.all([host.run(name, 'awb', { order }), host.run(name, 'awb', { order })])) as string[];
        expect(asked.filter((p) => p === path)).toHaveLength(1);
        const shipments = await store.extensionRows(name, 'shipments');
        expect(shipments).toMatchObject([{ order: id, state: 'made' }]);
        const awb = String(shipments[0]!.awb);
        expect(said.sort()).toEqual([`AWB ${awb} made. Its label is on the order.`, `This order has AWB ${awb}. Its label is on the order.`]);
      } finally {
        host.close();
        await store.close();
      }
    }, 30000);
  }
});

describe('a courier that made the AWB and whose answer was lost', () => {
  const lost = () => {
    throw new Error('the connection was lost');
  };
  const couriers = [
    ['sameday', samedayAnswers.sameday(), samedayAnswers.account, samedayAnswers.ours, '/api/awb', (b: string) => new URLSearchParams(b).get('clientInternalReference'), (url: URL, ref: string) => (url.pathname === `/api/client/awb/${ref}` ? { body: { awbNumber: '555001' } } : null)],
    ['cargus', cargusAnswers.cargus(), cargusAnswers.account, cargusAnswers.ours, '/api/Awbs', (b: string) => JSON.parse(b).CustomString, (url: URL, ref: string) => (url.pathname === '/api/Awbs/GetByDate' ? { body: [{ BarCode: '555001', CustomString: ref }] } : null)],
    ['fancourier', fanAnswers.fan(), fanAnswers.account, (over: Partial<Order>) => anOrder({ shipping: { id: 'fancourier:home', name: 'Fan Courier', price: 2000, pickup: '' }, ...over }), '/intern-awb', (b: string) => JSON.parse(b).shipments[0].info.costCenter, (url: URL, ref: string) => (url.pathname === '/reports/awb' ? { body: { data: [{ info: { awbNumber: 555001, costCenter: ref } }] } } : null)],
  ] as const;
  for (const [name, reply, account, ours, path, referenceIn, listed] of couriers) {
    test(`${name}: the next press takes it over, and makes no other`, async () => {
      let reference = '';
      const { store, host, asked } = await site(name, (url, init) => {
        if (url.pathname === path) {
          reference = String(referenceIn(init.body));
          return lost();
        }
        return (reference && listed(url, reference)) || reply(url, init);
      });
      try {
        await store.saveExtensionRow(name, 'settings', account);
        await store.setShopSettings({ on: true, cod: true, terms: '/terms/', shipping: [] });
        await shopGate(store).formOrder({ title: 'Order', email: 'ana@example.com', name: 'Ana', total: 12000 } as Parameters<ReturnType<typeof shopGate>['formOrder']>[0]);
        const [{ id }] = (await store.database().rows<{ id: string }>('SELECT id FROM shop_orders')) as [{ id: string }];
        const order = ours({ id });
        await expect(host.run(name, 'awb', { order })).rejects.toThrow('the connection was lost');
        expect(await store.extensionRows(name, 'shipments')).toEqual([]);
        expect(await host.run(name, 'awb', { order })).toBe('This order has AWB 555001. Its label is on the order.');
        expect(asked.filter((p) => p === path)).toHaveLength(1);
        expect(await store.extensionRows(name, 'shipments')).toMatchObject([{ order: id, awb: '555001', state: 'made' }]);
      } finally {
        host.close();
        await store.close();
      }
    }, 30000);
  }
});

describe('two visitors who book at once', () => {
  test('times that overlap, a paid hour, a booking cancelled twice', async () => {
    const store = await Store.open(join(dir, 'bookings.db'));
    await store.setSiteStyle(plain);
    await store.publishSiteStyle();
    await store.setSite({ name: 'Salon', url: 'https://example.com', language: 'en', languages: [] });
    await store.savePage({ slug: '', title: 'Home', blocks: [] });
    await store.publish('');
    const sent: Mail[] = [];
    const mailer = async (mail: Mail) => void sent.push(mail);
    const editor = await startEditor(store, { listen: false, log: () => {}, mailer, from: 'site@example.com' });
    const shop = await editor.fetch(
      new Request('http://127.0.0.1:4321/api/shop', {
        method: 'PUT',
        headers: { host: '127.0.0.1:4321', 'x-uhlaka-token': editor.token, 'content-type': 'application/json' },
        body: JSON.stringify({ on: true, terms: '/terms/', shipping: [{ id: 'm1', name: 'Courier', price: '0' }], transfer: { on: true, holder: 'Salon SRL', iban: 'ro49 aaaa 1b31 0075 9384 0000', bank: 'Banca' } }),
      }),
    );
    expect(shop.status).toBe(200);
    const { file } = await packExtension('bookings', dir);
    const pkg = await Bun.file(file).text();
    const host = extensionHost(store, { log: () => {} });
    await host.install(pkg, (await host.offer(pkg)).sha256);
    await host.enable('bookings', true, { service: { name: 'Treatments', singular: 'Treatment' } });
    await store.saveExtensionRow('bookings', 'settings', { zone: 'UTC', closed: '', hold_minutes: 30, cancel: true, cancel_hours: 24, remind: true, remind_hours: 24 });
    const services = (await store.site()).types.find((t) => t.trait === 'bookings/service')!;
    const form = (await store.publishedTemplate(services.id))!.find((b) => b.type === 'extension')!.id;
    for (const [slug, price] of [['facial', ''], ['massage', '200']] as const) {
      await store.saveEntry(services.id, { slug, title: slug, blocks: [], product: { price, vat: 21 }, fields: { minutes: 60, every: 30, hours: 'Mon-Fri 10:00-12:00' } });
      await store.publishEntry(services.id, slug);
    }
    const runtime = startRuntime(store, { listen: false, log: () => {}, mailer, from: 'site@example.com' });
    const post = (path: string, fields: Record<string, string>) =>
      runtime.fetch(new Request(`https://example.com/_/x/bookings/${path}`, { method: 'POST', redirect: 'manual', headers: { origin: 'https://example.com', 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(fields) }));
    const book = (slug: string, time: string, name: string) => post('book', { back: `/treatments/${slug}/`, block: 'book', form, date: weekday(), time, name, email: `${name}@example.com`, phone: '0722000000' });
    const rows = async (service: string) => (await store.extensionRows('bookings', 'bookings')).filter((r) => r.service === service);
    try {
      // An hour from 10:00 and one from 10:30: one is booked, the other is shown what is free.
      const free = await Promise.all((await Promise.all([book('facial', '10:00', 'ana'), book('facial', '10:30', 'bob')])).map((r) => r.text()));
      expect(free.filter((page) => page.includes('We sent the details to'))).toHaveLength(1);
      expect(free.filter((page) => page.includes('is not free'))).toHaveLength(1);
      const [kept, ...others] = await rows('facial');
      expect(others).toEqual([]);
      expect(kept).toMatchObject({ state: 'confirmed' });

      // The same paid hour: one goes to its order; the other has no order that waits to be paid.
      const paid = await Promise.all([book('massage', '10:00', 'cora'), book('massage', '10:00', 'dan')]);
      expect(paid.map((r) => r.status).sort()).toEqual([200, 303]);
      const orders = await store.database().rows<{ id: string; email: string }>('SELECT id, email FROM shop_orders');
      expect(orders).toHaveLength(1);
      expect(await rows('massage')).toMatchObject([{ state: 'held', order: orders[0]!.id, email: orders[0]!.email }]);

      // Cancelled with two presses: told once.
      await runtime.chores(new Date());
      sent.length = 0;
      await Promise.all([1, 2].map(() => post('cancel', { b: String(kept!.id), s: String(kept!.secret) })));
      expect(await rows('facial')).toMatchObject([{ state: 'cancelled' }]);
      await runtime.chores(new Date());
      expect(sent.map((m) => m.to)).toEqual([String(kept!.email)]);
    } finally {
      host.close();
      runtime.stop();
      editor.stop();
    }
  }, 30000);
});
