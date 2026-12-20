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
    expect(m.types.map((t) => [t.trait, t.sells, t.fields.map((f) => f.key), t.page])).toEqual([['service', true, ['by', 'minutes', 'places', 'hours', 'every', 'ahead', 'notice', 'who', 'arrive', 'leave', 'coupons', 'prices', 'repeats', 'repeat_most', 'repeat_pay', 'extras'], ['header', 'body', 'block:book']]]);
    // A stay's day of leaving and a coupon only on the pages of services that take them; the people or rooms from the service (ADR 0148).
    expect(m.blocks.find((b) => b.name === 'book')!.fields.map((f) => [f.key, f.kind, f.required, f.when ?? null, f.from ?? null])).toEqual([
      ['date', 'date', true, null, null],
      ['time', 'time', false, { field: 'by', is: ['', 'time'] }, null],
      ['until', 'date', true, { field: 'by', is: ['night'] }, null],
      ['who', 'select', false, null, 'who'],
      // Services added after it, from the service's own list; how often and how many times where it repeats (ADR 0153 d1).
      ['extra', 'select', false, null, 'extras'],
      ['extra2', 'select', false, null, 'extras'],
      ['repeat', 'select', false, { field: 'repeats', is: ['true'] }, null],
      ['times', 'number', false, { field: 'repeats', is: ['true'] }, null],
      ['name', 'text', true, null, null],
      ['email', 'email', true, null, null],
      ['phone', 'phone', true, null, null],
      ['texts', 'texts', false, null, null],
      ['coupon', 'text', false, { field: 'coupons', is: ['true'] }, null],
    ]);
    expect(m.views.find((v) => v.id === 'bookings.calendar')).toMatchObject({ until: 'end', by: 'who' });
    expect(m.views.map((v) => [v.id, v.place, v.type])).toEqual([
      ['bookings.calendar', 'shop', 'calendar'],
      ['bookings.settings', 'settings', 'form'],
      ['bookings.report', 'stats', 'report'],
      ['bookings.order', 'orders', 'list'],
    ]);
    expect(m.jobs).toEqual([{ action: 'tick', everyMinutes: 5 }]);
    expect(extensionAsks(m)).toMatchObject({ types: ['Services'], routes: ['/_/x/bookings/book', '/_/x/bookings/cancel', '/_/x/bookings/calendar'] });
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

  test('a room by the night: the block asks for the day of leaving and the room, the order counts the nights, the owner’s feed lists it', async () => {
    const store = await Store.open(join(dir, 'inn.db'));
    await store.setSiteStyle(plain);
    await store.publishSiteStyle();
    await store.setSite({ name: 'Inn', url: 'https://example.com', language: 'en', languages: [] });
    await store.savePage({ slug: '', title: 'Home', blocks: [] });
    await store.publish('');
    const editor = await startEditor(store, { listen: false, log: () => {}, from: 'site@example.com' });
    const call = async (method: string, path: string, body?: unknown) => {
      const response = await editor.fetch(new Request(`http://127.0.0.1:4321${path}`, { method, headers: { host: '127.0.0.1:4321', 'x-uhlaka-token': editor.token, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }));
      return { status: response.status, body: (await response.json().catch(() => ({}))) as Record<string, unknown> };
    };
    expect((await call('PUT', '/api/shop', { on: true, terms: '/terms/', shipping: [{ id: 'm1', name: 'Courier', price: '0' }], transfer: { on: true, holder: 'Inn SRL', iban: 'ro49 aaaa 1b31 0075 9384 0000', bank: 'Banca' } })).status).toBe(200);
    expect((await call('PUT', '/api/shop/coupons', { code: 'WINTER', kind: 'percent', value: '10' })).status).toBe(200);
    const { file } = await packExtension('bookings', dir);
    const pkg = await Bun.file(file).text();
    const host = extensionHost(store, { log: () => {} });
    await host.install(pkg, (await host.offer(pkg)).sha256);
    await host.enable('bookings', true, { service: { name: 'Rooms', singular: 'Room' } });
    await store.saveExtensionRow('bookings', 'settings', { zone: 'UTC', closed: '', hold_minutes: 30, cancel: true, cancel_hours: 24, remind: true, remind_hours: 24 });
    const rooms = (await store.site()).types.find((t) => t.trait === 'bookings/service')!;
    const bookId = (await store.publishedTemplate(rooms.id))!.find((b) => b.type === 'extension')!.id;
    await store.saveEntry(rooms.id, { slug: 'double', title: 'Double room', blocks: [], product: { price: '300', vat: 9 }, fields: { by: 'night', who: 'Room 1\nRoom 2', coupons: true } });
    await store.publishEntry(rooms.id, 'double');
    const runtime = startRuntime(store, { listen: false, log: () => {}, from: 'site@example.com' });
    const go = (method: string, path: string, fields?: Record<string, string>) =>
      runtime.fetch(new Request(`https://example.com${path}`, { method, redirect: 'manual', headers: fields ? { 'content-type': 'application/x-www-form-urlencoded' } : {}, body: fields ? new URLSearchParams(fields).toString() : undefined }));
    const arrive = weekday();
    const leave = new Date(Date.parse(`${arrive}T00:00:00Z`) + 3 * 86_400_000).toISOString().slice(0, 10);
    try {
      // The room's page: the day of leaving, the rooms to choose from and the coupon; no time.
      const page = await (await go('GET', '/rooms/double/')).text();
      expect(page).not.toContain('type="time"');
      expect(page).toContain('name="until"');
      expect(page).toContain('<option value="Room 1">Room 1</option>');
      expect(page).toContain('name="coupon"');

      const answer = await go('POST', '/_/x/bookings/book', { block: 'book', form: bookId, back: '/rooms/double/', date: arrive, until: leave, who: 'Room 2', name: 'Ana Pop', email: 'ana@example.com', phone: '0722 000 000', coupon: 'winter' });
      expect(answer.status).toBe(303);
      const [booked] = await store.extensionRows('bookings', 'bookings');
      expect(booked).toMatchObject({ who: 'Room 2', nights: 3, state: 'held', start: `${arrive}T14:00`, end: `${leave}T11:00` });
      expect((await store.extensionRows('bookings', 'nights')).map((n) => n.key)).toHaveLength(3);
      const orders = (await call('GET', '/api/shop/orders')).body.orders as { id: string }[];
      const order = (await call('GET', `/api/shop/orders?id=${orders[0]!.id}`)).body.order as { total: number; data: { lines: { quantity: number; detail: string }[]; totals: { coupon: string } } };
      expect(order.data.lines[0]).toMatchObject({ quantity: 3 });
      expect(order.data.lines[0]!.detail).toContain('(3 nights)');
      expect(order.data.totals.coupon).toBe('WINTER');
      expect(order.total).toBe(81000);

      // The same room on the same nights is taken; the next free starts are offered.
      const again = await (await go('POST', '/_/x/bookings/book', { block: 'book', form: bookId, back: '/rooms/double/', date: arrive, until: leave, who: 'Room 2', name: 'Ion', email: 'ion@example.com', phone: '0722 000 001' })).text();
      expect(again).toContain('Free stays of 3 nights start on these days');
      // Any room: Room 1 is free.
      expect((await go('POST', '/_/x/bookings/book', { block: 'book', form: bookId, back: '/rooms/double/', date: arrive, until: leave, name: 'Ion', email: 'ion@example.com', phone: '0722 000 001' })).status).toBe(303);
      expect((await store.extensionRows('bookings', 'bookings')).map((b) => b.who)).toEqual(['Room 2', 'Room 1']);

      // The clock writes the feed's address; the feed lists both stays in UTC; a wrong secret finds nothing.
      await host.jobs(new Date());
      const feed = await until(async () => String((await store.extensionRows('bookings', 'settings'))[0]?.feed ?? ''), (f) => f.includes('?k='));
      expect(feed).toStartWith('https://example.com/_/x/bookings/calendar?k=');
      const ics = await go('GET', new URL(feed).pathname + new URL(feed).search);
      expect(ics.headers.get('content-type')).toBe('text/calendar; charset=utf-8');
      const body = await ics.text();
      expect(body).toStartWith('BEGIN:VCALENDAR\r\n');
      expect(body.match(/BEGIN:VEVENT/g)).toHaveLength(2);
      expect(body).toContain(`DTSTART:${arrive.replace(/-/g, '')}T140000Z`);
      expect(body).toContain('SUMMARY:Double room · Room 2 · Ana Pop');
      expect((await go('GET', '/_/x/bookings/calendar?k=wrong-secret-of-sixteen')).status).toBe(404);
    } finally {
      host.close();
      runtime.stop();
      editor.stop();
    }
  }, 30_000);

  test('a cut then a colour every week, three times, priced by the program for each day (ADR 0153 d1)', async () => {
    const store = await Store.open(join(dir, 'salon.db'));
    await store.setSiteStyle(plain);
    await store.publishSiteStyle();
    await store.setSite({ name: 'Salon', url: 'https://example.com', language: 'en', languages: [] });
    await store.savePage({ slug: '', title: 'Home', blocks: [] });
    await store.publish('');
    const editor = await startEditor(store, { listen: false, log: () => {}, from: 'site@example.com' });
    const call = async (method: string, path: string, body?: unknown) => {
      const response = await editor.fetch(new Request(`http://127.0.0.1:4321${path}`, { method, headers: { host: '127.0.0.1:4321', 'x-uhlaka-token': editor.token, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) }));
      return { status: response.status, body: (await response.json().catch(() => ({}))) as Record<string, unknown> };
    };
    expect((await call('PUT', '/api/shop', { on: true, terms: '/terms/', shipping: [{ id: 'm1', name: 'Courier', price: '0' }], transfer: { on: true, holder: 'Salon SRL', iban: 'ro49 aaaa 1b31 0075 9384 0000', bank: 'Banca' } })).status).toBe(200);
    const { file } = await packExtension('bookings', dir);
    const pkg = await Bun.file(file).text();
    const host = extensionHost(store, { log: () => {} });
    await host.install(pkg, (await host.offer(pkg)).sha256);
    await host.enable('bookings', true, { service: { name: 'Services', singular: 'Service' } });
    await store.saveExtensionRow('bookings', 'settings', { zone: 'UTC', closed: '', hold_minutes: 30, cancel: true, cancel_hours: 24, remind: true, remind_hours: 24 });
    const services = (await store.site()).types.find((t) => t.trait === 'bookings/service')!;
    // The field of prices is the program's to read: marked so on the type.
    expect(services.fields.find((f) => f.key === 'prices')).toMatchObject({ kind: 'longtext', prices: true });
    const bookId = (await store.publishedTemplate(services.id))!.find((b) => b.type === 'extension')!.id;
    const day = weekday();
    const week = (n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 7 * 86_400_000).toISOString().slice(0, 10);
    // The second week costs more: a rule for that day.
    await store.saveEntry(services.id, { slug: 'cut', title: 'Cut', blocks: [], product: { price: '100', vat: 21 }, fields: { minutes: 30, hours: 'Mon-Fri 10:00-12:00', repeats: true, extras: 'Colour', prices: `${week(1)} 150` } });
    await store.publishEntry(services.id, 'cut');
    await store.saveEntry(services.id, { slug: 'colour', title: 'Colour', blocks: [], product: { price: '200', vat: 21 }, fields: { minutes: 60, hours: 'Mon-Fri 10:00-12:00' } });
    await store.publishEntry(services.id, 'colour');
    const runtime = startRuntime(store, { listen: false, log: () => {}, from: 'site@example.com' });
    const go = (method: string, path: string, fields?: Record<string, string>) =>
      runtime.fetch(new Request(`https://example.com${path}`, { method, redirect: 'manual', headers: fields ? { 'content-type': 'application/x-www-form-urlencoded' } : {}, body: fields ? new URLSearchParams(fields).toString() : undefined }));
    const asked = { block: 'book', form: bookId, back: '/services/cut/', name: 'Ana Pop', email: 'ana@example.com', phone: '0722 000 000', date: day, extra: 'Colour', repeat: 'every week', times: '3' };
    try {
      // The cut's page: the services to add, how often and how many times.
      const page = await (await go('GET', '/services/cut/')).text();
      expect(page).toContain('<option value="Colour">Colour</option>');
      expect(page).toContain('<option value="every week">every week</option>');
      expect(page).toContain('name="times"');
      // The free times, with what the three dates cost: 300 + 350 + 300.
      const times = (await (await go('POST', '/_/x/bookings/book', asked)).text()).replace(/ /g, ' ');
      expect(times).toContain('<input type="hidden" name="time" value="10:00">');
      expect(times).not.toContain('<input type="hidden" name="time" value="11:30">');
      expect(times).toMatch(/Price: [^<]*950[^<]* for the 3 dates\./);
      const answer = await go('POST', '/_/x/bookings/book', { ...asked, time: '10:00' });
      expect(answer.status).toBe(303);
      const rows = await store.extensionRows('bookings', 'bookings');
      expect(rows.map((r) => [r.service, r.start, r.state]).sort((a, b) => String(a[1]).localeCompare(String(b[1])))).toEqual([
        ['cut', `${week(0)}T10:00`, 'held'],
        ['colour', `${week(0)}T10:30`, 'held'],
        ['cut', `${week(1)}T10:00`, 'held'],
        ['colour', `${week(1)}T10:30`, 'held'],
        ['cut', `${week(2)}T10:00`, 'held'],
        ['colour', `${week(2)}T10:30`, 'held'],
      ]);
      const orders = (await call('GET', '/api/shop/orders')).body.orders as { id: string }[];
      expect(orders).toHaveLength(1);
      const order = (await call('GET', `/api/shop/orders?id=${orders[0]!.id}`)).body.order as { total: number; data: { lines: { name: string; price: number; quantity: number }[] } };
      expect(order.data.lines.map((l) => [l.name, l.price, l.quantity])).toEqual([
        ['Cut', 10000, 2],
        ['Colour', 20000, 3],
        ['Cut', 15000, 1],
      ]);
      expect(order.total).toBe(95000);
    } finally {
      host.close();
      runtime.stop();
      editor.stop();
    }
  }, 30_000);
});
