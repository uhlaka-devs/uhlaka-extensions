/**
 * Subscriptions, the extension, with the program (ADR 0112): its manifest
 * read as the program reads it, its package installed and turned on, the
 * type of plans made selling with the trait's fields, a member who buys a
 * plan and is given its level, finds it in My account and on the plan's
 * page, and whose renewal, paid by transfer, waits for them and is sent by
 * e-mail. Its own code is tested beside it, in `subscriptions/test/`.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import manifest from '../subscriptions/manifest.json';
import { EXTENSION_FORMAT, extensionAsks, parseExtension } from '../uhlaka/src/core/index.ts';
import { extensionHost } from '../uhlaka/src/site/extensions.ts';
import type { Mail } from '../uhlaka/src/site/mail.ts';
import { startRuntime } from '../uhlaka/src/site/runtime.ts';
import { startEditor } from '../uhlaka/src/site/server.ts';
import { Store } from '../uhlaka/src/site/store.ts';
import plain from '../uhlaka/styles/plain.json';
import { packExtension } from '../uhlaka/tools/pack-extension.ts';

const dir = await mkdtemp(join(tmpdir(), 'uhlaka-subscriptions-'));
afterAll(() => rm(dir, { recursive: true, force: true }));

/** Waits a little for what the site tells the extension to be heard. */
async function until<T>(read: () => Promise<T>, ok: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let i = 0; i < 200 && !ok(value); i++) {
    await Bun.sleep(30);
    value = await read();
  }
  return value;
}

describe('the manifest', () => {
  test('is read whole, in the fifth format: a type of plans that sells and renews, and where it shows', () => {
    const { pkg, problems } = parseExtension({ format: EXTENSION_FORMAT, manifest, code: 'export const actions = {};' });
    expect(problems).toEqual([]);
    const m = pkg!.manifest;
    expect(m.types.map((t) => [t.trait, t.sells, t.fields.map((f) => [f.key, f.renews ?? f.renewsIn ?? f.trial ?? false]), t.parts.map((p) => p.id), t.page])).toEqual([
      ['plan', true, [['months', true], ['unit', true], ['trial', true], ['level', false]], ['status'], ['header', 'trait:status', 'body', 'buy', 'block:change', 'block:stop']],
    ]);
    expect(m.answers.map((a) => a.question)).toEqual(['account.section', 'account.data']);
    expect(m.events.map((e) => e.on)).toEqual(['order.paid', 'order.refunded', 'account.made', 'account.removed']);
    expect(m.views.map((v) => [v.id, v.place])).toEqual([
      ['subscriptions.settings', 'settings'],
      ['subscriptions.all', 'shop'],
      ['subscriptions.report', 'stats'],
      ['subscriptions.order', 'orders'],
    ]);
    expect(extensionAsks(m)).toMatchObject({ types: ['Plans'], routes: ['/_/x/subscriptions/stop', '/_/x/subscriptions/change'] });
  });
});

describe('a site with plans', () => {
  test('a member buys a plan, is given its level, stops it from renewing; a renewal by transfer waits and is sent to them', async () => {
    const store = await Store.open(join(dir, 'site.db'));
    await store.setSiteStyle(plain);
    await store.publishSiteStyle();
    await store.setSite({ name: 'Club', url: 'https://example.com', language: 'en', languages: [] });
    await store.setVisitorSettings({ on: true, signup: 'open', levels: [{ id: 'gold', name: 'Gold members' }] });
    await store.savePage({ slug: '', title: 'Home', blocks: [] });
    await store.publish('');
    // A page for the plan's level only.
    await store.savePage({ slug: 'club', title: 'Club', blocks: [] });
    await store.publish('club');
    await store.setAudience('page', 'club', { who: 'members', levels: ['gold'] });
    const sent: Mail[] = [];
    const mailer = async (mail: Mail) => void sent.push({ ...mail, subject: mail.subject.replace(/ /g, ' '), text: mail.text.replace(/ /g, ' ') });
    const editor = await startEditor(store, { listen: false, log: () => {}, mailer, from: 'site@example.com' });
    const call = async (method: string, path: string, body?: unknown) => {
      const response = await editor.fetch(new Request(`http://127.0.0.1:4321${path}`, { method, headers: { host: '127.0.0.1:4321', 'x-uhlaka-token': editor.token, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }));
      return { status: response.status, body: (await response.json().catch(() => ({}))) as Record<string, unknown> };
    };
    expect((await call('PUT', '/api/shop', { on: true, terms: '/terms/', shipping: [{ id: 'm1', name: 'Online', price: '0' }], transfer: { on: true, holder: 'Club SRL', iban: 'ro49 aaaa 1b31 0075 9384 0000', bank: 'Banca' } })).status).toBe(200);

    const { file } = await packExtension('subscriptions', dir);
    const pkg = await Bun.file(file).text();
    const host = extensionHost(store, { log: () => {} });
    await host.install(pkg, (await host.offer(pkg)).sha256);
    await host.enable('subscriptions', true, { plan: { name: 'Memberships', singular: 'Membership' } });

    // The type, named by the owner, sells, with the trait's fields: the months the shop reads, and the level.
    const plans = (await store.site()).types.find((t) => t.trait === 'subscriptions/plan')!;
    expect([plans.path, plans.sells, plans.schema]).toEqual(['memberships', true, 'product']);
    expect(plans.fields.map((f) => [f.key, f.kind, f.renews ?? false])).toEqual([
      ['months', 'number', true],
      ['unit', 'choice', false],
      ['trial', 'number', false],
      ['level', 'text', false],
    ]);
    // What the shop reads of a plan (ADR 0151 d4): by the week, with days free.
    expect(plans.fields.filter((f) => f.renewsIn || f.trial).map((f) => f.key)).toEqual(['unit', 'trial']);
    const stopId = (await store.publishedTemplate(plans.id))!.find((b) => b.type === 'extension' && (b.content as { block?: string }).block === 'subscriptions/stop')!.id;
    await store.saveEntry(plans.id, { slug: 'gold', title: 'Gold', blocks: [], product: { price: '30', vat: 21 }, fields: { months: 1, level: 'Gold members' } });
    await store.publishEntry(plans.id, 'gold');

    const runtime = startRuntime(store, { listen: false, log: () => {}, mailer, from: 'site@example.com' });
    const cookies = new Map<string, string>();
    const go = async (method: string, path: string, fields?: Record<string, string>): Promise<Response> => {
      const cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
      const response = await runtime.fetch(
        new Request(`https://example.com${path}`, { method, redirect: 'manual', headers: { ...(cookie ? { cookie } : {}), ...(fields ? { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://example.com' } : {}) }, body: fields ? new URLSearchParams(fields).toString() : undefined }),
      );
      for (const set of response.headers.getSetCookie()) {
        const [pair] = set.split(';');
        const [name, ...value] = (pair as string).split('=');
        if (/Max-Age=0/.test(set)) cookies.delete(name as string);
        else cookies.set(name as string, value.join('='));
      }
      return response;
    };
    const rows = () => store.extensionRows('subscriptions', 'subscriptions');
    try {
      await go('POST', '/_/account/signup', { name: 'Ana', email: 'ana@example.com', password: 'long enough pass', consent: 'yes' });
      await runtime.chores(new Date());
      const k = /\/_\/account\/link\?k=([A-Za-z0-9_-]+)/.exec(sent[0]?.text ?? '')?.[1] as string;
      await go('POST', '/_/account/link', { k });

      expect((await go('GET', '/club/')).status).toBe(403);
      // The plan's page: bought through the shop, renewing every month; nothing taken yet.
      let plan = await (await go('GET', '/memberships/gold/')).text();
      expect(plan).toContain('data-extension-block="subscriptions/stop"');
      await go('POST', '/_/cart', { product: `${plans.id}/gold`, quantity: '2' });
      const checkout = await (await go('GET', '/_/checkout')).text();
      expect(checkout).toContain('Renews every month');
      const total = /name="total" value="(\d+)"/.exec(checkout)?.[1] as string;
      expect(total).toBe('3000');
      const placed = await go('POST', '/_/checkout', { name: 'Ana', email: 'ana@example.com', phone: '0722 000 000', street: 'Str. Mare 2', town: 'Cluj', county: 'Cluj', postcode: '400000', shipping: 'm1', payment: 'transfer', terms: 'yes', total });
      expect(placed.status).toBe(303);
      const orders = (await call('GET', '/api/shop/orders')).body.orders as { id: string }[];
      const first = orders[0]!.id;

      // Paid by transfer: the owner marks it so, and the member has the plan and its level.
      expect((await call('PUT', '/api/shop/orders', { id: first, state: 'paid' })).status).toBe(200);
      const [sub] = await until(rows, (r) => r.length > 0);
      expect(sub!).toMatchObject({ visitor: expect.any(String), plan: 'gold', level: 'gold', state: 'active', order: first, months: 1 });
      expect((await go('GET', '/club/')).status).toBe(200);
      plan = await (await go('GET', '/memberships/gold/')).text();
      expect(plan).toMatch(/Renews on \d+ \w+ \d{4}/);
      expect(await (await go('GET', '/_/account')).text()).toContain('Subscriptions');

      // Due: the hourly job renews it. Paid by transfer, the renewal waits, and the member is sent it.
      sent.length = 0;
      const due = new Date(Date.parse(`${sub!.until}Z`) + 60_000);
      expect(await host.jobs(due)).toContain('subscriptions.renew');
      const [renewing] = await until(rows, (r) => r[0]?.state === 'renewing');
      expect(renewing!.renewal).not.toBe('');
      const renewal = (await call('GET', `/api/shop/orders?id=${renewing!.renewal}`)).body.order as { state: string; total: number; data: { renews: string; payment: string } };
      expect(renewal).toMatchObject({ state: 'waiting', total: 3000, data: { renews: first, payment: 'transfer' } });
      await runtime.chores(new Date());
      expect(sent.map((m) => m.subject)).toContain('Time to renew: order 2 on Club');

      // Paid: extended from where it ended.
      expect((await call('PUT', '/api/shop/orders', { id: renewing!.renewal, state: 'paid' })).status).toBe(200);
      const [extended] = await until(rows, (r) => r[0]?.state === 'active');
      expect(String(extended!.until) > String(sub!.until)).toBe(true);
      expect(await store.extensionRows('subscriptions', 'periods')).toHaveLength(2);

      // The member stops it from renewing, on the plan's page.
      const stopped = await go('POST', '/_/x/subscriptions/stop', { back: '/memberships/gold/', block: 'stop', form: stopId });
      expect(await stopped.text()).toContain('It will not renew');
      expect((await rows())[0]!.state).toBe('stopped');
    } finally {
      host.close();
      runtime.stop();
      editor.stop();
    }
  });
});
