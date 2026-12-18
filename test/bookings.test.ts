/**
 * Bookings, the extension, with the program (ADR 0114): its manifest read
 * as the program reads it, its package installed and turned on, the type of
 * services made selling with the trait's fields and the Book block on its
 * page; a visitor who asks for a day sees its free times as buttons, books
 * one free and is told at the address they typed, cancels it with a button;
 * and a paid booking sent to its order, where the buyer chooses how to pay,
 * confirmed when the owner marks it paid. Its own code is tested beside it,
 * in `bookings/test/`.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import manifest from '../bookings/manifest.json';
import { EXTENSION_FORMAT, extensionAsks, parseExtension } from '../uhlaka/src/core/index.ts';
import { extensionHost } from '../uhlaka/src/site/extensions.ts';
import type { Mail } from '../uhlaka/src/site/mail.ts';
import { startRuntime } from '../uhlaka/src/site/runtime.ts';
import { startEditor } from '../uhlaka/src/site/server.ts';
import { Store } from '../uhlaka/src/site/store.ts';
import plain from '../uhlaka/styles/plain.json';
import { packExtension } from '../uhlaka/tools/pack-extension.ts';

const dir = await mkdtemp(join(tmpdir(), 'uhlaka-bookings-'));
afterAll(() => rm(dir, { recursive: true, force: true }));

async function until<T>(read: () => Promise<T>, ok: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let i = 0; i < 200 && !ok(value); i++) {
    await Bun.sleep(30);
    value = await read();
  }
  return value;
}

/** The next weekday at least three days away, as `YYYY-MM-DD`: open, and far enough for any notice. */
function weekday(): string {
  let at = Date.now() + 3 * 86_400_000;
  while ([0, 6].includes(new Date(at).getUTCDay())) at += 86_400_000;
  return new Date(at).toISOString().slice(0, 10);
}

describe('the manifest', () => {
  test('is read whole, in the fifth format: a type of services that sells, the block Book, the calendar in the Shop', () => {
    const { pkg, problems } = parseExtension({ format: EXTENSION_FORMAT, manifest, code: 'export const actions = {};' });
    expect(problems).toEqual([]);
    const m = pkg!.manifest;
    expect(m.types.map((t) => [t.trait, t.sells, t.fields.map((f) => f.key), t.page])).toEqual([['service', true, ['minutes', 'places', 'hours', 'every', 'ahead', 'notice'], ['header', 'body', 'block:book']]]);
    expect(m.blocks.find((b) => b.name === 'book')!.fields.map((f) => [f.key, f.kind, f.required])).toEqual([
      ['date', 'date', true],
      ['time', 'time', false],
      ['name', 'text', true],
      ['email', 'email', true],
      ['phone', 'phone', true],
    ]);
    expect(m.views.map((v) => [v.id, v.place, v.type])).toEqual([
      ['bookings.calendar', 'shop', 'calendar'],
      ['bookings.settings', 'settings', 'form'],
      ['bookings.report', 'stats', 'report'],
      ['bookings.order', 'orders', 'list'],
    ]);
    expect(m.jobs).toEqual([{ action: 'tick', everyMinutes: 5 }]);
    expect(extensionAsks(m)).toMatchObject({ types: ['Services'], routes: ['/_/x/bookings/book', '/_/x/bookings/cancel'] });
  });
});

describe('a site with services', () => {
  test('free times as buttons, a free booking told and cancelled; a paid one sent to its order and confirmed when paid', async () => {
    const store = await Store.open(join(dir, 'site.db'));
    await store.setSiteStyle(plain);
    await store.publishSiteStyle();
    await store.setSite({ name: 'Salon', url: 'https://example.com', language: 'en', languages: [] });
    await store.savePage({ slug: '', title: 'Home', blocks: [] });
    await store.publish('');
    const sent: Mail[] = [];
    const mailer = async (mail: Mail) => void sent.push({ ...mail, subject: mail.subject.replace(/ /g, ' '), text: mail.text.replace(/ /g, ' ') });
    const editor = await startEditor(store, { listen: false, log: () => {}, mailer, from: 'site@example.com' });
    const call = async (method: string, path: string, body?: unknown) => {
      const response = await editor.fetch(new Request(`http://127.0.0.1:4321${path}`, { method, headers: { host: '127.0.0.1:4321', 'x-uhlaka-token': editor.token, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }));
      return { status: response.status, body: (await response.json().catch(() => ({}))) as Record<string, unknown> };
    };
    expect((await call('PUT', '/api/shop', { on: true, terms: '/terms/', shipping: [{ id: 'm1', name: 'Courier', price: '0' }], transfer: { on: true, holder: 'Salon SRL', iban: 'ro49 aaaa 1b31 0075 9384 0000', bank: 'Banca' } })).status).toBe(200);

    const { file } = await packExtension('bookings', dir);
    const pkg = await Bun.file(file).text();
    const host = extensionHost(store, { log: () => {} });
    await host.install(pkg, (await host.offer(pkg)).sha256);
    await host.enable('bookings', true, { service: { name: 'Treatments', singular: 'Treatment' } });
    // UTC, so the test reads the times as the server does wherever it runs.
    await store.saveExtensionRow('bookings', 'settings', { zone: 'UTC', closed: '', hold_minutes: 30, cancel: true, cancel_hours: 24, remind: true, remind_hours: 24 });

    const services = (await store.site()).types.find((t) => t.trait === 'bookings/service')!;
    expect([services.path, services.sells]).toEqual(['treatments', true]);
    const bookId = (await store.publishedTemplate(services.id))!.find((b) => b.type === 'extension')!.id;
    await store.saveEntry(services.id, { slug: 'facial', title: 'Facial', blocks: [], product: { price: '' }, fields: { minutes: 60, hours: 'Mon-Fri 10:00-12:00' } });
    await store.publishEntry(services.id, 'facial');
    await store.saveEntry(services.id, { slug: 'massage', title: 'Massage', blocks: [], product: { price: '200', vat: 21 }, fields: { minutes: 60, hours: 'Mon-Fri 10:00-12:00' } });
    await store.publishEntry(services.id, 'massage');

    const runtime = startRuntime(store, { listen: false, log: () => {}, mailer, from: 'site@example.com' });
    const go = (method: string, path: string, fields?: Record<string, string>) =>
      runtime.fetch(new Request(`https://example.com${path}`, { method, redirect: 'manual', headers: fields ? { 'content-type': 'application/x-www-form-urlencoded' } : {}, body: fields ? new URLSearchParams(fields).toString() : undefined }));
    const rows = () => store.extensionRows('bookings', 'bookings');
    const day = weekday();
    const who = { block: 'book', form: bookId, name: 'Ana Pop', email: 'Ana@Example.com', phone: '0722 000 000', date: day };
    try {
      const page = await (await go('GET', '/treatments/facial/')).text();
      expect(page).toContain('data-extension-block="bookings/book"');
      expect(page).toContain('type="time"');

      // A day, no time: its free times, each a button.
      let answer = await (await go('POST', '/_/x/bookings/book', { ...who, back: '/treatments/facial/' })).text();
      expect(answer).toContain('data-route-posts');
      expect(answer).toContain('<input type="hidden" name="time" value="10:00">');
      expect(answer).toContain('<input type="hidden" name="time" value="11:00">');

      // A time: booked, told at the address typed, with the booking's page.
      answer = await (await go('POST', '/_/x/bookings/book', { ...who, back: '/treatments/facial/', time: '10:00' })).text();
      expect(answer).toContain('Booked');
      const [booked] = await rows();
      expect(booked).toMatchObject({ key: `facial:${day}T10:00:1`, state: 'confirmed', email: 'ana@example.com' });
      await runtime.chores(new Date());
      const told = sent.find((m) => m.subject === 'Booked on Salon')!;
      expect(told.to).toBe('ana@example.com');
      const link = new URL(/https:\/\/\S+/.exec(told.text)![0]);
      expect(link.pathname).toBe('/_/x/bookings/cancel');

      // Its page offers a button; posted, it is cancelled and the time is free again.
      const own = await (await go('GET', `${link.pathname}${link.search}`)).text();
      expect(own).toContain('Cancel the booking');
      const posted = /<form method="post" action="([^"]+)"[^>]*>((?:<input[^>]+>)+)/.exec(own)!;
      const values = Object.fromEntries([...posted[2]!.matchAll(/name="([^"]+)" value="([^"]+)"/g)].map((m) => [m[1], m[2]]));
      expect(await (await go('POST', posted[1]!.replace(/&amp;/g, '&'), values)).text()).toContain('Cancelled');
      expect((await rows())[0]).toMatchObject({ state: 'cancelled' });

      // Paid: held, and the visitor is sent to the order, where they choose how to pay.
      const paid = await go('POST', '/_/x/bookings/book', { ...who, back: '/treatments/massage/', time: '11:00' });
      expect(paid.status).toBe(303);
      const orderPath = paid.headers.get('location')!;
      expect(orderPath).toMatch(/^\/_\/order\//);
      const order = (await (await go('GET', orderPath)).text()).replace(/ /g, ' ');
      expect(order).toContain('data-order-choose');
      expect(order).toContain('data-line-detail');
      const held = (await rows()).find((r) => r.service === 'massage')!;
      expect(held).toMatchObject({ state: 'held' });
      expect((await go('POST', `${orderPath}/pay`, { payment: 'transfer' })).status).toBe(303);
      expect((await call('PUT', '/api/shop/orders', { id: held.order, state: 'paid' })).status).toBe(200);
      const confirmed = await until(rows, (r) => r.find((x) => x.service === 'massage')?.state === 'confirmed');
      expect(confirmed.find((x) => x.service === 'massage')).toMatchObject({ state: 'confirmed' });
    } finally {
      host.close();
      runtime.stop();
      editor.stop();
    }
  });
});
