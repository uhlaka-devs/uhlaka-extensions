/**
 * The Bookings extension's own code (ADR 0114), on the SDK's test host: the
 * weekly hours read, times in the owner's time zone, the free times of a
 * day offered as buttons, a seat that two people never both take, a free
 * booking confirmed and told, a paid one held, sent to its order and
 * confirmed when paid or released when not, cancelling by a button, the
 * reminder, and a visitor forgotten.
 */
import { describe, expect, test } from 'bun:test';
import { testHost } from '@uhlaka/sdk';
import type { TraitEntry } from '@uhlaka/sdk';
import { actions, momentOf, parseHours, wallOf, wordsFor } from '../index.ts';

const CUT: TraitEntry = { type: 'services', slug: 'haircut', address: '/services/haircut/', title: 'Haircut', fields: { minutes: 60, hours: 'Mon-Fri 09:00-17:00', notice: 2 }, price: null, currency: 'RON' };
const YOGA: TraitEntry = { type: 'services', slug: 'yoga', address: '/services/yoga/', title: 'Yoga', fields: { minutes: 60, places: 2, hours: 'Tue 18:00-19:00' }, price: 5000, currency: 'RON' };

/** Monday 7 December 2026, 08:00 in Bucharest. */
const NOW = Date.parse('2026-12-07T06:00:00Z');
const HOUR = 3_600_000;

const fresh = (more: Parameters<typeof testHost>[0] = {}) =>
  testHost({
    entries: { service: [CUT, YOGA] },
    rows: { settings: [{ id: 's', zone: 'Europe/Bucharest', closed: '2026-12-25\n2026-12-09', hold_minutes: 30, cancel: true, cancel_hours: 24, remind: true, remind_hours: 24 }] },
    unique: { bookings: ['key'] },
    ...more,
  });

const who = { name: 'Ana Pop', email: 'ana@example.com', phone: '0722 000 000' };
const book = (host: ReturnType<typeof fresh>['host'], page: string, fields: Record<string, string>, now = NOW) => actions.book({ page, fields: { ...who, ...fields }, query: {}, now }, host) as Promise<Record<string, any>>;

describe('weekly hours', () => {
  test('in English or Romanian, ranges of days, several spans a day; what is wrong is said', () => {
    const { week, problems } = parseHours('Mon-Fri 09:00-17:00; Sat 10:00-13:00');
    expect(problems).toEqual([]);
    expect(week[0]).toEqual([[540, 1020]]);
    expect(week[5]).toEqual([[600, 780]]);
    expect(week[6]).toEqual([]);
    expect(parseHours('Lu-Vi 09:00-12:00, 14:00-18:00\nSâ 10:00-13:00').week[2]).toEqual([[540, 720], [840, 1080]]);
    expect(parseHours('Fri-Mon 10:00-12:00').week.map((d) => d.length)).toEqual([1, 0, 0, 0, 1, 1, 1]);
    expect(parseHours('Someday 9-5').problems).toEqual(['"someday" is not a day', '"9-5" is not hours such as 09:00-17:00']);
    expect(parseHours('Mon 17:00-09:00').problems).toEqual(['"17:00-09:00" is not hours such as 09:00-17:00']);
  });

  test('a day and time of the owner’s zone, in winter and in summer', () => {
    expect(new Date(momentOf('2026-12-08', 600, 'Europe/Bucharest')).toISOString()).toBe('2026-12-08T08:00:00.000Z');
    expect(new Date(momentOf('2027-06-01', 600, 'Europe/Bucharest')).toISOString()).toBe('2027-06-01T07:00:00.000Z');
    expect(wallOf(Date.parse('2027-06-01T07:00:00Z'), 'Europe/Bucharest')).toBe('2027-06-01T10:00');
    expect(wordsFor('ro-RO').bookedTitle).toBe('Programare confirmată');
  });
});

describe('booking a free service', () => {
  test('no time: the free times of the day, each a button that books it; the notice is kept', async () => {
    const { host } = fresh();
    const answer = await book(host, '/services/haircut/', { date: '2026-12-07' });
    expect(answer.page.title).toBe('Free times on Monday 7 December');
    // 08:00 now, two hours of notice: from 10:00.
    expect(answer.page.posts.map((p: { label: string }) => p.label)).toEqual(['10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '16:00']);
    expect(answer.page.posts[0].values).toEqual({ block: 'book', back: '/services/haircut/', date: '2026-12-07', ...who, time: '10:00' });
  });

  test('a closed day, or a weekend, names the next day with free times', async () => {
    const { host } = fresh();
    const answer = await book(host, '/services/haircut/', { date: '2026-12-09' });
    expect(answer.page.title).toBe('Free times on Thursday 10 December');
    expect(answer.page.blocks[0].content.body[0].children[0].text).toBe('There is no free time on Wednesday 9 December. The next day with free times is Thursday 10 December.');
    expect(answer.page.posts).toHaveLength(8);
  });

  test('a time that is free is confirmed and told at the address typed; taken, the time is offered no more', async () => {
    const { host, rows, mail } = fresh();
    const answer = await book(host, '/services/haircut/', { date: '2026-12-08', time: '10:00' });
    expect(answer.page.title).toBe('Booked');
    expect(rows.bookings).toMatchObject([{ key: 'haircut:2026-12-08T10:00:1', start: '2026-12-08T10:00', end: '2026-12-08T11:00', at: Date.parse('2026-12-08T08:00:00Z'), state: 'confirmed', order: '', email: 'ana@example.com', label: 'Haircut · Ana Pop' }]);
    const row = rows.bookings![0]!;
    expect(mail).toEqual([{ id: 'ana@example.com', message: 'booked', values: { link: `/_/x/bookings/cancel?b=${row.id}&s=${row.secret}`, name: 'Ana Pop' } }]);
    // One place: the next to ask for 10:00 is shown what is left.
    const again = await book(host, '/services/haircut/', { date: '2026-12-08', time: '10:00', name: 'Ion' });
    expect(again.page.blocks[0].content.body[0].children[0].text).toBe('10:00 on Tuesday 8 December is not free.');
    expect(again.page.posts.map((p: { label: string }) => p.label)).not.toContain('10:00');
    expect(rows.bookings).toHaveLength(1);
  });

  test('a page that is not a service, or a service with no hours, says so', async () => {
    const { host } = fresh({ entries: { service: [{ ...CUT, fields: {} }] } });
    expect((await book(host, '/elsewhere/', { date: '2026-12-08' })).page.title).toBe(wordsFor('en').nowhere);
    expect((await book(host, '/services/haircut/', { date: '2026-12-08' })).page.blocks[0].content.body[0].children[0].text).toBe(wordsFor('en').noHours);
  });
});

describe('cancelling', () => {
  test('the booking’s page offers a button; posted, the seat is free again; too late, it is not offered', async () => {
    const { host, rows, mail } = fresh();
    await book(host, '/services/haircut/', { date: '2026-12-09', time: '' });
    await book(host, '/services/haircut/', { date: '2026-12-10', time: '10:00' });
    const row = rows.bookings![0]!;
    const page = (await actions.cancel({ method: 'GET', query: { b: String(row.id), s: String(row.secret) }, now: NOW }, host)) as Record<string, any>;
    expect(page.page.posts).toEqual([{ label: 'Cancel the booking', values: { b: row.id, s: row.secret } }]);
    // A wrong secret finds nothing.
    expect(((await actions.cancel({ method: 'POST', body: `b=${row.id}&s=nope`, now: NOW }, host)) as Record<string, any>).page.title).toBe('Not found');
    // Opened late, it can no longer be cancelled here.
    const late = (await actions.cancel({ method: 'POST', body: `b=${row.id}&s=${row.secret}`, now: Number(row.at) - HOUR }, host)) as Record<string, any>;
    expect(late.page.posts).toBeUndefined();
    expect(rows.bookings![0]!.state).toBe('confirmed');
    const done = (await actions.cancel({ method: 'POST', body: `b=${row.id}&s=${row.secret}`, now: NOW }, host)) as Record<string, any>;
    expect(done.page.title).toBe('Cancelled');
    expect(rows.bookings![0]).toMatchObject({ state: 'cancelled', key: `haircut:2026-12-10T10:00:1:x:${row.id}` });
    expect(mail.at(-1)).toMatchObject({ id: 'ana@example.com', message: 'cancelled' });
    // The time is free again.
    await book(host, '/services/haircut/', { date: '2026-12-10', time: '10:00', name: 'Ion' });
    expect(rows.bookings!.filter((b) => b.state === 'confirmed').map((b) => b.name)).toEqual(['Ion']);
  });
});

describe('the owner', () => {
  test('a booking cancelled in the calendar gives its time back', async () => {
    const { host, rows } = fresh();
    await book(host, '/services/haircut/', { date: '2026-12-10', time: '10:00' });
    // The calendar changes the state only.
    rows.bookings![0]!.state = 'cancelled';
    await book(host, '/services/haircut/', { date: '2026-12-10', time: '10:00', name: 'Ion' });
    expect(rows.bookings!.map((b) => [b.name, b.state, b.key])).toEqual([
      ['Ana Pop', 'cancelled', `haircut:2026-12-10T10:00:1:x:${rows.bookings![0]!.id}`],
      ['Ion', 'confirmed', 'haircut:2026-12-10T10:00:1'],
    ]);
  });
});

describe('booking a paid service', () => {
  test('held and sent to an order of it; two places; paid, confirmed; refunded, cancelled', async () => {
    const { host, rows, moved, mail, orders } = fresh();
    const answer = await book(host, '/services/yoga/', { date: '2026-12-08', time: '18:00' });
    expect(answer).toEqual({ status: 303, headers: { location: '/_/order/made-1' } });
    expect(moved).toEqual(['make services/yoga Tuesday 8 December, 18:00 on 2026-12-08']);
    expect(rows.bookings).toMatchObject([{ key: 'yoga:2026-12-08T18:00:1', state: 'held', order: 'made-1', held: NOW + 30 * 60_000 }]);
    expect(mail).toEqual([]);
    // A class of two: the second takes the second seat, the third is told it is full.
    await book(host, '/services/yoga/', { date: '2026-12-08', time: '18:00', name: 'Ion', email: 'ion@example.com' });
    expect(rows.bookings![1]).toMatchObject({ key: 'yoga:2026-12-08T18:00:2', order: 'made-2' });
    const full = await book(host, '/services/yoga/', { date: '2026-12-08', time: '18:00', name: 'Eva' });
    expect(full.page.title).toBe('Free times on Tuesday 15 December');

    orders[0]!.state = 'paid';
    await actions.paid({ id: 'made-1' }, host);
    expect(rows.bookings![0]).toMatchObject({ state: 'confirmed', held: 0 });
    expect(mail).toMatchObject([{ id: 'ana@example.com', message: 'booked' }]);

    await actions.refunded({ id: 'made-1' }, host);
    expect(rows.bookings![0]).toMatchObject({ state: 'cancelled' });
    expect(mail.at(-1)).toMatchObject({ message: 'cancelled' });
  });

  test('not paid in time, released; paid late, booked again when the time is still free', async () => {
    const { host, rows, mail } = fresh();
    await book(host, '/services/yoga/', { date: '2026-12-08', time: '18:00' });
    await actions.tick({ now: NOW + 10 * 60_000 }, host);
    expect(rows.bookings![0]!.state).toBe('held');
    await actions.tick({ now: NOW + 31 * 60_000 }, host);
    expect(rows.bookings![0]).toMatchObject({ state: 'cancelled' });
    await actions.paid({ id: 'made-1' }, host);
    expect(rows.bookings).toHaveLength(1);
    expect(rows.bookings![0]).toMatchObject({ state: 'confirmed', key: 'yoga:2026-12-08T18:00:1', order: 'made-1' });
    expect(mail).toMatchObject([{ message: 'booked' }]);
  });

  test('paid late when the time was taken meanwhile: the owner reads why on the order', async () => {
    const { host, rows } = fresh({ entries: { service: [{ ...YOGA, fields: { ...YOGA.fields, places: 1 } }] } });
    await book(host, '/services/yoga/', { date: '2026-12-08', time: '18:00' });
    await actions.tick({ now: NOW + 31 * 60_000 }, host);
    await book(host, '/services/yoga/', { date: '2026-12-08', time: '18:00', name: 'Ion' }, NOW + 32 * 60_000);
    await actions.paid({ id: 'made-1' }, host);
    expect(rows.bookings![0]).toMatchObject({ state: 'cancelled', note: wordsFor('en').paidLate });
  });
});

describe('the clock and the visitor', () => {
  test('a reminder the day before, once; not for one booked within those hours', async () => {
    const { host, rows, mail } = fresh();
    await book(host, '/services/haircut/', { date: '2026-12-07', time: '15:00' });
    await book(host, '/services/haircut/', { date: '2026-12-10', time: '10:00' });
    expect(rows.bookings!.map((b) => b.reminded)).toEqual([true, false]);
    mail.length = 0;
    await actions.tick({ now: Number(rows.bookings![1]!.at) - 25 * HOUR }, host);
    expect(mail).toEqual([]);
    await actions.tick({ now: Number(rows.bookings![1]!.at) - 23 * HOUR }, host);
    await actions.tick({ now: Number(rows.bookings![1]!.at) - 22 * HOUR }, host);
    expect(mail.map((m) => m.message)).toEqual(['reminder']);
  });

  test('My account, the column Booked, download my data, and a member who leaves is forgotten with their address', async () => {
    const { host, rows, moved } = fresh();
    await actions.book({ page: '/services/haircut/', fields: { ...who, date: '2026-12-10', time: '10:00' }, visitor: { id: 'v1' }, query: {}, now: NOW }, host);
    const mine = (await actions.mine({ visitor: 'v1', language: 'en' }, host)) as { rows: { title: string; state: string; href: string }[] };
    expect(mine.rows).toEqual([{ title: 'Haircut, Thursday 10 December, 10:00', state: 'It is confirmed.', progress: null, href: '/services/haircut/' } as never]);
    expect(await actions.booked({ entries: ['haircut', 'yoga'], now: NOW }, host)).toEqual({ values: { haircut: 1, yoga: 0 } });
    expect((await actions.data({ visitor: 'v1' }, host)) as Record<string, unknown[]>).toMatchObject({ bookings: [{ service: 'Haircut', starts: '2026-12-10T10:00', email: 'ana@example.com' }] });
    await actions.forget({ id: 'v1' }, host);
    expect(rows.bookings).toEqual([]);
    expect(moved).toEqual(['forget ana@example.com']);
  });
});

// Since 1.1.0 (ADR 0148).

const SALON: TraitEntry = { type: 'services', slug: 'cut', address: '/services/cut/', title: 'Cut', fields: { minutes: 60, hours: 'Mon-Fri 09:00-12:00', who: 'Ana\nMaria', notice: 0 }, price: null, currency: 'RON' };
const ROOM: TraitEntry = { type: 'services', slug: 'double', address: '/services/double/', title: 'Double room', fields: { by: 'night', who: 'Room 1\nRoom 2', coupons: true }, price: 30000, currency: 'RON' };

describe('people or rooms, each its own calendar', () => {
  test('the one asked for, or the first free; a time is free while anyone is', async () => {
    const { host, rows } = fresh({ entries: { service: [SALON] } });
    await book(host, '/services/cut/', { date: '2026-12-08', time: '10:00', who: 'Maria' });
    expect(rows.bookings![0]).toMatchObject({ who: 'Maria', key: 'cut:Maria:2026-12-08T10:00:1', label: 'Cut · Maria · Ana Pop' });
    // No one asked for: Ana is free at 10:00.
    await book(host, '/services/cut/', { date: '2026-12-08', time: '10:00', name: 'Ion' });
    expect(rows.bookings![1]).toMatchObject({ who: 'Ana', name: 'Ion' });
    // Both taken: 10:00 is offered no more; one not of the service is whoever is free.
    const full = await book(host, '/services/cut/', { date: '2026-12-08', time: '10:00', name: 'Eva', who: 'Nobody' });
    expect(full.page.posts.map((p: { label: string }) => p.label)).toEqual(['09:00', '11:00']);
    // Asked for Maria: only her free times, and the buttons keep her.
    const maria = await book(host, '/services/cut/', { date: '2026-12-08', who: 'Maria' });
    expect(maria.page.posts.map((p: { label: string }) => p.label)).toEqual(['09:00', '11:00']);
    expect(maria.page.posts[0].values.who).toBe('Maria');
    const mine = (await actions.mine({ visitor: '', language: 'en' }, host)) as { rows: unknown[] };
    expect(mine.rows).toEqual([]);
  });
});

describe('stays by the night', () => {
  const stay = (host: ReturnType<typeof fresh>['host'], fields: Record<string, string>, now = NOW) => actions.book({ page: '/services/double/', fields: { ...who, ...fields }, query: {}, now }, host) as Promise<Record<string, any>>;

  test('every night taken in one room, the order counting them with the coupon; the dates checked', async () => {
    const { host, rows, moved } = fresh({ entries: { service: [ROOM] }, coupons: ['WINTER'] });
    const answer = await stay(host, { date: '2026-12-18', until: '2026-12-21', coupon: 'WINTER' });
    expect(answer).toEqual({ status: 303, headers: { location: '/_/order/made-1' } });
    expect(moved).toEqual(['make services/double ×3 arrive Friday 18 December, leave Monday 21 December (3 nights) (with Room 1) on 2026-12-18,2026-12-19,2026-12-20 coupon WINTER']);
    expect(rows.bookings![0]).toMatchObject({ who: 'Room 1', nights: 3, start: '2026-12-18T14:00', end: '2026-12-21T11:00', state: 'held', order: 'made-1' });
    expect(rows.nights!.map((n) => n.key)).toEqual(['double:Room 1:2026-12-18:1', 'double:Room 1:2026-12-19:1', 'double:Room 1:2026-12-20:1']);
    // Room 1 is taken those nights, so the next goes in Room 2; then neither is free.
    await stay(host, { date: '2026-12-19', until: '2026-12-20', name: 'Ion' });
    expect(rows.bookings![1]).toMatchObject({ who: 'Room 2', nights: 1 });
    const full = await stay(host, { date: '2026-12-19', until: '2026-12-21', name: 'Eva', who: 'Room 1' });
    expect(full.page.blocks[0].content.body[0].children[0].text).toBe('There is no free place from Saturday 19 December to Monday 21 December.');
    expect(full.page.posts[0]).toMatchObject({ label: 'Monday 21 December to Wednesday 23 December', values: { date: '2026-12-21', until: '2026-12-23', who: 'Room 1' } });
    // Dates that do not make a stay; a closed night.
    expect((await stay(host, { date: '2026-12-20', until: '2026-12-20' })).page.blocks[0].content.body[0].children[0].text).toBe(wordsFor('en').stayDays);
    expect((await stay(host, { date: '2026-12-01', until: '2026-12-03' })).page.blocks[0].content.body[0].children[0].text).toBe(wordsFor('en').staySoon);
    expect((await stay(host, { date: '2027-01-01', until: '2027-04-01' })).page.blocks[0].content.body[0].children[0].text).toBe('A stay is at most 60 nights here.');
    expect((await stay(host, { date: '2026-12-24', until: '2026-12-26' })).page.blocks[0].content.body[0].children[0].text).toBe('We are closed on Friday 25 December.');
  });

  test('a coupon the order refuses gives the nights back at once; released, cancelled or refunded, the nights are free', async () => {
    const { host, rows } = fresh({ entries: { service: [ROOM] } });
    const refused = await stay(host, { date: '2026-12-18', until: '2026-12-20', coupon: 'NOPE' });
    expect(refused.page.blocks[0].content.body[0].children[0].text).toBe('The coupon could not be used: there is no such coupon, or it has ended. Book again without it, or with another.');
    expect(rows.bookings![0]).toMatchObject({ state: 'cancelled' });
    expect(rows.nights).toEqual([]);
    await stay(host, { date: '2026-12-18', until: '2026-12-20' });
    expect(rows.nights).toHaveLength(2);
    await actions.tick({ now: NOW + 31 * 60_000 }, host);
    expect(rows.nights).toEqual([]);
    // Paid late, it takes its nights again.
    await actions.paid({ id: 'made-1' }, host);
    expect(rows.nights).toHaveLength(2);
    expect(rows.bookings!.find((b) => b.state === 'confirmed')).toMatchObject({ who: 'Room 1', nights: 2 });
    await actions.refunded({ id: 'made-1' }, host);
    expect(rows.nights).toEqual([]);
  });
});

describe('a paid booking cancelled by the visitor', () => {
  test('offered only when the owner allows it, in time, and the payment comes back by itself; the whole order given back', async () => {
    const settings = (cancel_paid: boolean) => ({ settings: [{ id: 's', zone: 'Europe/Bucharest', closed: '', hold_minutes: 30, cancel: true, cancel_hours: 24, cancel_paid, remind: true, remind_hours: 24 }] });
    const { host, rows, orders, moved, mail } = fresh({ rows: settings(false) });
    await book(host, '/services/yoga/', { date: '2026-12-15', time: '18:00' });
    orders[0]!.state = 'paid';
    await actions.paid({ id: 'made-1' }, host);
    const row = rows.bookings![0]!;
    const open = async () => (await actions.cancel({ method: 'GET', query: { b: String(row.id), s: String(row.secret) }, now: NOW }, host)) as Record<string, any>;
    // Not allowed by the owner: no button.
    expect((await open()).page.posts).toBeUndefined();
    rows.settings![0]!.cancel_paid = true;
    // Allowed, but paid by transfer: no button.
    expect((await open()).page.posts).toBeUndefined();
    orders[0]!.refundable = true;
    expect((await open()).page.posts).toEqual([{ label: 'Cancel it and get the money back', values: { b: row.id, s: row.secret } }]);
    const done = (await actions.cancel({ method: 'POST', body: `b=${row.id}&s=${row.secret}`, now: NOW }, host)) as Record<string, any>;
    expect(done.page.blocks[0].content.body[0].children[0].text).toBe('Your booking of Yoga, Tuesday 15 December, 18:00, is cancelled. The money goes back the way you paid.');
    expect(moved.at(-1)).toBe('refund made-1 Cancelled by the visitor on the booking’s page');
    expect(rows.bookings![0]).toMatchObject({ state: 'cancelled' });
    expect(mail.at(-1)).toMatchObject({ message: 'cancelled' });
    // The refund's own notice finds it cancelled and says nothing again.
    const told = mail.length;
    await actions.refunded({ id: 'made-1' }, host);
    expect(mail).toHaveLength(told);
  });

  test('a refund the payment refuses keeps the booking, and the visitor is told to write', async () => {
    const { host, rows, orders } = fresh({ rows: { settings: [{ id: 's', zone: 'Europe/Bucharest', closed: '', cancel_hours: 24, cancel_paid: true }] } });
    await book(host, '/services/yoga/', { date: '2026-12-15', time: '18:00' });
    orders[0]!.state = 'paid';
    await actions.paid({ id: 'made-1' }, host);
    // Says it can, then refuses when asked.
    orders[0]!.refundable = true;
    const row = rows.bookings![0]!;
    const page = (await actions.cancel({ method: 'GET', query: { b: String(row.id), s: String(row.secret) }, now: NOW }, host)) as Record<string, any>;
    expect(page.page.posts).toHaveLength(1);
    host.orders.refund = async () => {
      throw new Error('Stripe: too old');
    };
    const answer = (await actions.cancel({ method: 'POST', body: `b=${row.id}&s=${row.secret}`, now: NOW }, host)) as Record<string, any>;
    expect(answer.page.blocks[1].content.body[0].children[0].text).toBe(wordsFor('en').refundFailed);
    expect(rows.bookings!.filter((b) => b.state === 'confirmed')).toHaveLength(1);
  });
});

describe('the owner’s calendar feed', () => {
  test('its address written once by the clock; events in UTC, escaped and folded; found only by its secret', async () => {
    const { host, rows } = fresh({ entries: { service: [SALON] } });
    await book(host, '/services/cut/', { date: '2026-12-08', time: '10:00', who: 'Maria', name: 'Ana; Pop, Jr' });
    await actions.tick({ now: NOW }, host);
    const feed = String(rows.settings![0]!.feed);
    expect(feed).toMatch(/^https:\/\/example\.com\/_\/x\/bookings\/calendar\?k=[A-Za-z0-9_-]{24}$/);
    await actions.tick({ now: NOW }, host);
    expect(rows.settings![0]!.feed).toBe(feed);
    const k = new URL(feed).searchParams.get('k')!;
    expect(await actions.calendar({ query: { k: 'x'.repeat(24) }, now: NOW }, host)).toEqual({ status: 404, body: 'not found\n' });
    const answer = (await actions.calendar({ query: { k }, now: NOW }, host)) as { body: string; headers: Record<string, string> };
    expect(answer.headers['content-type']).toBe('text/calendar; charset=utf-8');
    expect(answer.body).toContain('DTSTART:20261208T080000Z\r\nDTEND:20261208T090000Z');
    expect(answer.body).toContain('SUMMARY:Cut · Maria · Ana\\; Pop\\, Jr');
    expect(answer.body.split('\r\n').every((line) => new TextEncoder().encode(line).length <= 75)).toBe(true);
    // Cleared by the owner: a new address, and the old one finds nothing.
    rows.settings![0]!.feed = '';
    await actions.tick({ now: NOW }, host);
    expect(rows.settings![0]!.feed).not.toBe(feed);
    expect(await actions.calendar({ query: { k }, now: NOW }, host)).toEqual({ status: 404, body: 'not found\n' });
  });

  test('holds every booking past the first 500', async () => {
    const { host, rows } = fresh({ entries: { service: [SALON] } });
    await book(host, '/services/cut/', { date: '2026-12-08', time: '10:00', who: 'Maria', name: 'Ana' });
    await actions.tick({ now: NOW }, host);
    const { id: _id, ...one } = rows.bookings![0]!;
    for (let i = 1; i <= 600; i++) await host.collections.insert('bookings', { ...one, key: `${String(one.key)}:${i}`, at: Number(one.at) + i * 60_000 });
    const k = new URL(String(rows.settings![0]!.feed)).searchParams.get('k')!;
    const answer = (await actions.calendar({ query: { k }, now: NOW }, host)) as { body: string };
    expect(answer.body.split('BEGIN:VEVENT').length - 1).toBe(601);
  });
});

describe('a feed for each person or room (ADR 0154 d9)', () => {
  test('written beside the owner\'s; each shows that calendar alone, by a secret that does not lead to the owner\'s', async () => {
    const { host, rows } = fresh({ entries: { service: [SALON] } });
    await book(host, '/services/cut/', { date: '2026-12-08', time: '10:00', who: 'Maria', name: 'Ana' });
    await book(host, '/services/cut/', { date: '2026-12-08', time: '11:00', who: 'Ana', name: 'Dan' });
    await actions.tick({ now: NOW }, host);
    const feeds = String(rows.settings![0]!.feeds).split('\n');
    const maria = feeds.find((l) => l.startsWith('Maria: '))!.slice('Maria: '.length);
    expect(maria).toMatch(/^https:\/\/example\.com\/_\/x\/bookings\/calendar\?who=Maria&p=[A-Za-z0-9_-]{24}$/);
    const owner = new URL(String(rows.settings![0]!.feed)).searchParams.get('k')!;
    const p = new URL(maria).searchParams.get('p')!;
    expect(p).not.toBe(owner);
    const answer = (await actions.calendar({ query: { who: 'Maria', p }, now: NOW }, host)) as { body: string };
    expect(answer.body).toContain('Cut · Maria · Ana');
    expect(answer.body).not.toContain('Dan');
    expect(answer.body).toMatch(/X-WR-CALNAME:.* · Maria · Bookings/);
    // Another name with Maria's secret finds nothing; so does a secret given as the owner's.
    expect(await actions.calendar({ query: { who: 'Ana', p }, now: NOW }, host)).toEqual({ status: 404, body: 'not found\n' });
    expect(await actions.calendar({ query: { k: p }, now: NOW }, host)).toEqual({ status: 404, body: 'not found\n' });
    // A new address for the owner makes new ones.
    rows.settings![0]!.feed = '';
    await actions.tick({ now: NOW }, host);
    expect(await actions.calendar({ query: { who: 'Maria', p }, now: NOW }, host)).toEqual({ status: 404, body: 'not found\n' });
    expect(String(rows.settings![0]!.feeds)).not.toContain(p);
  });
});

describe('text messages (ADR 0153 d2)', () => {
  const texting = { id: 's', zone: 'Europe/Bucharest', closed: '', hold_minutes: 30, cancel: true, cancel_hours: 24, remind: false, remind_hours: 24, text_booked: true, text_reminder: true, text_cancelled: true, text_owner: true };

  test('only to a visitor who ticked the box, each one the owner turned on; to the owner for each new booking', async () => {
    const { host, rows, texts, mail } = fresh({ rows: { settings: [texting] }, site: { name: 'Salon', language: 'en', languages: [] } });
    // The box is carried by the buttons of free times.
    const times = await book(host, '/services/haircut/', { date: '2026-12-08', texts: 'yes' });
    expect(times.page.posts[0].values.texts).toBe('yes');
    await book(host, '/services/haircut/', { date: '2026-12-08', time: '10:00', texts: 'yes' });
    await book(host, '/services/haircut/', { date: '2026-12-08', time: '11:00', name: 'Ion' });
    expect(rows.bookings!.map((r) => r.texts)).toEqual([true, false]);
    const row = rows.bookings![0]!;
    expect(texts).toEqual([
      { to: '0722 000 000', text: `Salon: Haircut, Tuesday 8 December, 10:00, is booked. https://example.com/_/x/bookings/cancel?b=${row.id}&s=${row.secret}`, what: 'booking.booked' },
      { to: 'owner', text: 'Salon: a new booking: Haircut, Tuesday 8 December, 10:00, Ana Pop, 0722 000 000.', what: 'booking.new' },
      { to: 'owner', text: 'Salon: a new booking: Haircut, Tuesday 8 December, 11:00, Ion, 0722 000 000.', what: 'booking.new' },
    ]);
    // The e-mail reminder is off, the text one on: only a text, and only to the one who asked.
    texts.length = 0;
    mail.length = 0;
    await actions.tick({ now: Number(row.at) - 23 * HOUR }, host);
    expect(mail).toEqual([]);
    expect(texts.map((t) => [t.what, t.text.slice(0, 60)])).toEqual([['booking.reminder', 'Salon: a reminder of Haircut, Tuesday 8 December, 10:00. htt']]);
    // Cancelled by the visitor: told by text too.
    texts.length = 0;
    await actions.cancel({ method: 'POST', query: { b: String(row.id), s: String(row.secret) }, now: NOW }, host);
    expect(texts).toEqual([{ to: '0722 000 000', text: 'Salon: Haircut, Tuesday 8 December, 10:00, is cancelled.', what: 'booking.cancelled' }]);
  });

  test('in the visitor’s language; a text that cannot be sent does not undo the booking; forgotten with the visitor', async () => {
    const { host, rows, texts, moved } = fresh({ rows: { settings: [texting] }, site: { name: 'Salon', language: 'en', languages: ['ro'] } });
    await actions.book({ page: '/services/haircut/', fields: { ...who, date: '2026-12-08', time: '10:00', texts: true }, query: { l: 'ro' }, visitor: { id: 'v1' }, now: NOW } as Parameters<typeof actions.book>[0], host);
    expect(texts[0]!.text).toStartWith('Salon: Haircut, marți, 8 decembrie, 10:00, este rezervat.');
    // The owner reads theirs in the site's language.
    expect(texts[1]!.text).toStartWith('Salon: a new booking: Haircut, Tuesday 8 December');
    const failing = fresh({ rows: { settings: [texting] }, smsFails: true });
    const answer = await book(failing.host, '/services/haircut/', { date: '2026-12-08', time: '10:00', texts: 'yes' });
    expect(answer.page.title).toBe('Booked');
    await actions.forget({ id: 'v1' }, host);
    expect(rows.bookings).toEqual([]);
    expect(moved).toContain('forget 0722 000 000');
  });
});

// ADR 0153 d1: bookings that repeat, several services in one booking, a price by day or season.

const HAIR: TraitEntry = { ...CUT, fields: { ...CUT.fields, repeats: true, repeat_most: 4 } };
const TRIM: TraitEntry = { type: 'services', slug: 'trim', address: '/services/trim/', title: 'Trim', fields: { minutes: 30, hours: 'Mon-Fri 09:00-17:00', notice: 2, repeats: true, extras: 'Colour\nNails', prices: 'Sat 150\n2026-12-15 130', coupons: true }, price: 10000, currency: 'RON' };
const COLOUR: TraitEntry = { type: 'services', slug: 'colour', address: '/services/colour/', title: 'Colour', fields: { minutes: 60, hours: 'Mon-Fri 09:00-17:00' }, price: 20000, currency: 'RON' };
const NAILS: TraitEntry = { type: 'services', slug: 'nails', address: '/services/nails/', title: 'Nails', fields: { minutes: 30, hours: 'Mon-Fri 09:00-12:00' }, price: null, currency: 'RON' };
const salon = (more: Parameters<typeof testHost>[0] = {}) => fresh({ entries: { service: [HAIR, TRIM, COLOUR, NAILS] }, ...more });
const text0 = (answer: Record<string, any>, i = 0) => answer.page.blocks[i].content.body[0].children[0].text as string;

describe('bookings that repeat', () => {
  test('every week, three times: every date held at once, told once, one page for them all', async () => {
    const { host, rows, mail } = salon();
    const answer = await book(host, '/services/haircut/', { date: '2026-12-08', time: '10:00', repeat: 'every week', times: 3 as unknown as string });
    expect(answer.page.title).toBe('Booked');
    expect(text0(answer)).toBe('Haircut, Tuesday 8 December, 10:00, and 2 more every week. We sent the details to ana@example.com.');
    expect(rows.bookings!.map((b) => [b.start, b.state])).toEqual([
      ['2026-12-08T10:00', 'confirmed'],
      ['2026-12-15T10:00', 'confirmed'],
      ['2026-12-22T10:00', 'confirmed'],
    ]);
    const [first, second] = rows.bookings!;
    expect(first!.series).toBeTruthy();
    expect(new Set(rows.bookings!.map((b) => `${String(b.series)}|${String(b.secret)}`)).size).toBe(1);
    expect(mail.filter((m) => m.message === 'booked')).toHaveLength(1);

    // The page lists the dates, each cancelled on its own or all that are left.
    const page = (await actions.cancel({ method: 'GET', query: { b: String(first!.id), s: String(first!.secret) }, now: NOW }, host)) as Record<string, any>;
    expect(page.page.title).toBe('Your dates');
    expect(page.page.blocks.slice(2, 5).map((b: any) => b.content.body[0].children[0].text)).toEqual(['Tuesday 8 December, 10:00: confirmed', 'Tuesday 15 December, 10:00: confirmed', 'Tuesday 22 December, 10:00: confirmed']);
    expect(page.page.posts.map((p: any) => p.label)).toEqual(['Cancel Tuesday 8 December, 10:00', 'Cancel Tuesday 15 December, 10:00', 'Cancel Tuesday 22 December, 10:00', 'Cancel every date that is left']);
    await actions.cancel({ method: 'POST', body: `b=${first!.id}&s=${first!.secret}&d=${second!.id}`, now: NOW }, host);
    expect(rows.bookings!.map((b) => b.state)).toEqual(['confirmed', 'cancelled', 'confirmed']);
    // A day before 8 December, within the 24 hours of cancelling: only what is left after it goes.
    await actions.cancel({ method: 'POST', body: `b=${first!.id}&s=${first!.secret}&d=all`, now: Date.parse('2026-12-07T09:00:00Z') }, host);
    expect(rows.bookings!.map((b) => b.state)).toEqual(['confirmed', 'cancelled', 'cancelled']);
  });

  test('a date that is taken is shown before booking: the rest, or nothing; times out of bounds are asked again', async () => {
    const { host, rows } = salon();
    await book(host, '/services/haircut/', { date: '2026-12-15', time: '10:00', name: 'Ion' });
    const asked = { date: '2026-12-08', time: '10:00', repeat: 'every week', times: 3 as unknown as string };
    const shown = await book(host, '/services/haircut/', asked);
    expect(shown.page.title).toBe('Your dates');
    expect(text0(shown)).toBe('These dates are not free at 10:00: Tuesday 15 December.');
    expect(text0(shown, 1)).toBe('These are: Tuesday 8 December, Tuesday 22 December.');
    expect(shown.page.posts).toEqual([{ label: 'Book the 2 free dates', values: expect.objectContaining({ date: '2026-12-08', time: '10:00', repeat: 'every week', times: '3', rest: 'yes' }) }]);
    expect(rows.bookings).toHaveLength(1);
    const rest = await actions.book({ page: '/services/haircut/', fields: { ...who, ...asked }, body: 'rest=yes', query: {}, now: NOW }, host);
    expect((rest as Record<string, any>).page.title).toBe('Booked');
    expect(rows.bookings!.filter((b) => b.name === 'Ana Pop').map((b) => b.start)).toEqual(['2026-12-08T10:00', '2026-12-22T10:00']);
    // More than the owner allows, or fewer than two.
    expect(text0(await book(host, '/services/haircut/', { ...asked, times: 5 as unknown as string }))).toBe('Say how many times it repeats, from 2 to 4.');
    expect(text0(await book(host, '/services/haircut/', { ...asked, times: '' }))).toBe('Say how many times it repeats, from 2 to 4.');
    // A service that does not repeat takes it once.
    const plain = fresh();
    await book(plain.host, '/services/yoga/', { date: '2026-12-08', time: '18:00', repeat: 'every week', times: 3 as unknown as string });
    expect(plain.rows.bookings!.filter((b) => b.service === 'yoga')).toHaveLength(1);
  });
});

describe('several services in one booking', () => {
  test('the times follow each other; only a start where all of them fit is offered; one order, a line each', async () => {
    const { host, rows, moved } = salon();
    // Someone has the colour at 11:00 on 8 December.
    await book(host, '/services/colour/', { date: '2026-12-08', time: '11:00', name: 'Ion' });
    const times = await book(host, '/services/trim/', { date: '2026-12-08', extra: 'Colour' });
    const offered = times.page.posts.map((p: any) => p.label);
    // A trim at 10:00, 10:30 or 11:00 would put the colour over Ion's, from 11:00 to 12:00.
    expect(offered.slice(0, 4)).toEqual(['09:00', '09:30', '11:30', '12:00']);
    // The last start where both fit before 17:00.
    expect(offered.at(-1)).toBe('15:30');
    expect(times.page.posts[0].values).toMatchObject({ extra: 'Colour' });
    // The price of both on that day.
    expect(times.page.blocks.at(-1).content.body[0].children[0].text).toMatch(/^Price: .*300/);

    const answer = await book(host, '/services/trim/', { date: '2026-12-08', time: '12:00', extra: 'Colour' });
    expect(answer).toEqual({ status: 303, headers: { location: '/_/order/made-2' } });
    expect(moved.at(-1)).toBe('make services/trim Tuesday 8 December, 12:00 on 2026-12-08 + services/colour Tuesday 8 December, 12:30 on 2026-12-08');
    const mine = rows.bookings!.filter((b) => b.name === 'Ana Pop');
    expect(mine.map((b) => [b.service, b.start, b.end, b.part, b.state, b.line])).toEqual([
      ['trim', '2026-12-08T12:00', '2026-12-08T12:30', 0, 'held', 0],
      ['colour', '2026-12-08T12:30', '2026-12-08T13:30', 1, 'held', 1],
    ]);
  });

  test('an added service out of its own hours makes the start not free; a name the owner did not give is left out', async () => {
    const { host, rows } = salon();
    const times = await book(host, '/services/trim/', { date: '2026-12-08', extra: 'Colour', extra2: 'Nails' });
    // Nails until 12:00: a trim, a colour, then nails end by 12:00 only from a start of 10:00 or before.
    expect(times.page.posts.map((p: any) => p.label)).toEqual(['09:00', '09:30', '10:00']);
    await book(host, '/services/trim/', { date: '2026-12-08', time: '10:00', extra: 'Colour', extra2: 'Nails' });
    expect(rows.bookings!.map((b) => [b.service, b.start, b.part])).toEqual([
      ['trim', '2026-12-08T10:00', 0],
      ['colour', '2026-12-08T10:30', 1],
      ['nails', '2026-12-08T11:30', 2],
    ]);
    expect(new Set(rows.bookings!.map((b) => b.group)).size).toBe(1);
    // Only the first is reminded of.
    expect(rows.bookings!.map((b) => b.reminded)).toEqual([false, true, true]);
    const other = await book(host, '/services/trim/', { date: '2026-12-09', extra: 'Haircut' });
    expect(other.page.posts[0].values.extra).toBeUndefined();
  });
});

describe('a price by day or season', () => {
  test('a series paid at once: one order, a line for each service and price, each naming its days', async () => {
    const { host, rows, moved, orders, mail } = salon();
    // Tuesdays 8, 15 (130 that day) and 22 December, a trim then a colour.
    const asked = { date: '2026-12-08', time: '10:00', extra: 'Colour', repeat: 'every week', times: 3 as unknown as string };
    const times = await book(host, '/services/trim/', { ...asked, time: '' });
    expect(times.page.blocks.at(-1).content.body[0].children[0].text).toMatch(/^Price: .*930.* for the 3 dates\.$/);
    await book(host, '/services/trim/', asked);
    expect(moved).toEqual([
      'make services/trim ×2 Tue 8 Dec, Tue 22 Dec, 10:00 on 2026-12-08,2026-12-22 + services/colour ×3 Tue 8 Dec, Tue 15 Dec, Tue 22 Dec, 10:30 on 2026-12-08,2026-12-15,2026-12-22 + services/trim Tuesday 15 December, 10:00 on 2026-12-15',
    ]);
    expect(rows.bookings!.map((b) => [b.service, String(b.start).slice(0, 10), b.line, b.order])).toEqual([
      ['trim', '2026-12-08', 0, 'made-1'],
      ['colour', '2026-12-08', 1, 'made-1'],
      ['trim', '2026-12-15', 2, 'made-1'],
      ['colour', '2026-12-15', 1, 'made-1'],
      ['trim', '2026-12-22', 0, 'made-1'],
      ['colour', '2026-12-22', 1, 'made-1'],
    ]);
    // Paid: every date confirmed, told once.
    orders[0]!.state = 'paid';
    await actions.paid({ id: 'made-1' }, host);
    expect(rows.bookings!.every((b) => b.state === 'confirmed')).toBe(true);
    expect(mail.filter((m) => m.message === 'booked')).toHaveLength(1);

    // One date cancelled by the visitor: each of its services given back alone, the order standing.
    rows.settings![0]!.cancel_paid = true;
    orders[0]!.refundable = true;
    const head = rows.bookings![2]!;
    await actions.cancel({ method: 'POST', body: `b=${head.id}&s=${head.secret}&d=${head.id}`, now: NOW }, host);
    expect(moved.slice(1)).toEqual(['refund made-1 line 2 ×1 One date cancelled by the visitor on the booking’s page', 'refund made-1 line 1 ×1 One date cancelled by the visitor on the booking’s page']);
    expect(rows.bookings!.map((b) => b.state)).toEqual(['confirmed', 'confirmed', 'cancelled', 'cancelled', 'confirmed', 'confirmed']);
    // A part given back changes nothing more; then every date left goes as one refund of the rest.
    await actions.refunded({ id: 'made-1', refund: { partial: true } }, host);
    expect(rows.bookings!.filter((b) => b.state === 'confirmed')).toHaveLength(4);
    await actions.cancel({ method: 'POST', body: `b=${head.id}&s=${head.secret}&d=all`, now: NOW }, host);
    expect(moved.at(-1)).toBe('refund made-1 Cancelled by the visitor on the booking’s page');
    expect(rows.bookings!.filter((b) => b.state === 'confirmed')).toEqual([]);
  });

  test('each date paid on its own: an order each, the coupon on the first, a later one waiting until a day before', async () => {
    const PAY_EACH: TraitEntry = { ...TRIM, fields: { ...TRIM.fields, repeat_pay: 'each date' } };
    const { host, rows, moved } = fresh({ entries: { service: [PAY_EACH, COLOUR] }, coupons: ['TEN'] });
    const answer = await book(host, '/services/trim/', { date: '2026-12-08', time: '10:00', repeat: 'every week', times: 2 as unknown as string, coupon: 'TEN' });
    expect(answer).toEqual({ status: 303, headers: { location: '/_/order/made-1' } });
    expect(moved).toEqual(['make services/trim Tuesday 8 December, 10:00 on 2026-12-08 coupon TEN', 'make services/trim Tuesday 15 December, 10:00 on 2026-12-15']);
    const [first, second] = rows.bookings!;
    expect([first!.order, second!.order, first!.pay, second!.pay]).toEqual(['made-1', 'made-2', '/_/order/made-1', '/_/order/made-2']);
    expect(first!.held).toBe(NOW + 30 * 60_000);
    expect(second!.held).toBe(Number(second!.at) - 24 * HOUR);
    // The job releases the first when not paid in time; the second waits.
    await actions.tick({ now: NOW + 31 * 60_000 }, host);
    expect(rows.bookings!.map((b) => b.state)).toEqual(['cancelled', 'held']);
    // Its page offers to pay it, and to let it go.
    const page = (await actions.cancel({ method: 'GET', query: { b: String(second!.id), s: String(second!.secret) }, now: NOW + 31 * 60_000 }, host)) as Record<string, any>;
    expect(page.page.blocks.find((b: any) => b.type === 'buttons' && b.content.items[0].action.href === '/_/order/made-2').content.items[0].action.label).toBe('Pay for Tuesday 15 December, 10:00');
  });

  test('a stay adds each night’s price: the nights of one price a line', async () => {
    const INN: TraitEntry = { type: 'services', slug: 'inn', address: '/services/inn/', title: 'Inn', fields: { by: 'night', prices: 'Fri-Sat 400' }, price: 30000, currency: 'RON' };
    const { host, moved } = fresh({ entries: { service: [INN] } });
    await actions.book({ page: '/services/inn/', fields: { ...who, date: '2026-12-17', until: '2026-12-21' }, query: {}, now: NOW }, host);
    expect(moved).toEqual(['make services/inn ×2 nights of Thu 17 Dec, Sun 20 Dec on 2026-12-17,2026-12-20 + services/inn ×2 nights of Fri 18 Dec, Sat 19 Dec on 2026-12-18,2026-12-19']);
  });
});

describe('a deposit (ADR 0154 d10)', () => {
  const PAID_DEPOSIT: TraitEntry = { ...YOGA, slug: 'massage', address: '/services/massage/', title: 'Massage', fields: { minutes: 60, hours: 'Mon-Fri 09:00-17:00', deposit: 30, rest_days: 2 } };
  const AT_PLACE: TraitEntry = { ...PAID_DEPOSIT, slug: 'sauna', address: '/services/sauna/', title: 'Sauna', fields: { ...PAID_DEPOSIT.fields, rest_at: 'at the place' } };
  const open = async (host: ReturnType<typeof fresh>['host'], row: Record<string, unknown>) => (await actions.cancel({ method: 'GET', query: { b: String(row.id), s: String(row.secret) }, now: NOW }, host)) as Record<string, any>;
  const said = (page: Record<string, any>) => page.page.blocks.map((b: any) => b.content.body?.[0]?.children?.[0]?.text ?? b.content.items?.[0]?.action?.label);

  test('the order holds the deposit; the rest is made the days before, the visitor sent the booking’s page, which offers to pay it; paid, paid in full', async () => {
    const { host, rows, orders, moved, mail } = fresh({ entries: { service: [PAID_DEPOSIT] } });
    await book(host, '/services/massage/', { date: '2026-12-15', time: '10:00' });
    expect(moved).toEqual(['make services/massage Tuesday 15 December, 10:00 on 2026-12-15 deposit 30%']);
    expect(rows.bookings![0]).toMatchObject({ order: 'made-1', deposit: 30, rest: '', rest_paid: false });
    orders[0]!.state = 'paid';
    await actions.paid({ id: 'made-1' }, host);
    const row = rows.bookings![0]!;
    expect(said(await open(host, row))).toContain('A deposit of 30% is paid; the rest is paid later.');
    // Three days before: not yet. Two days before: the rest made, untold by the program, the visitor sent the page.
    await actions.tick({ now: Date.parse('2026-12-12T08:00:00Z') }, host);
    expect(moved.filter((m) => m.startsWith('rest'))).toEqual([]);
    await actions.tick({ now: Date.parse('2026-12-13T08:00:00Z') }, host);
    expect(moved.filter((m) => m.startsWith('rest'))).toEqual(['rest made-1 untold']);
    expect(rows.bookings![0]).toMatchObject({ rest: 'made-1-rest', rest_pay: '/_/order/made-1-rest' });
    expect(mail.at(-1)).toEqual({ id: 'ana@example.com', message: 'rest', values: { link: `/_/x/bookings/cancel?b=${row.id}&s=${row.secret}`, name: 'Ana Pop' } });
    // Once.
    await actions.tick({ now: Date.parse('2026-12-13T08:05:00Z') }, host);
    expect(moved.filter((m) => m.startsWith('rest'))).toHaveLength(1);
    orders[1]!.totals = { total: 3500 };
    orders[1]!.currency = 'RON';
    const due = said(await open(host, row));
    expect(due.join('|')).toMatch(/Left to pay: RON\s35\.00\./);
    expect(due).toContain('Pay the rest');
    orders[1]!.state = 'paid';
    await actions.paid({ id: 'made-1-rest' }, host);
    expect(rows.bookings![0]).toMatchObject({ state: 'confirmed', rest_paid: true });
    expect(said(await open(host, row))).toContain('Paid in full.');
    // Told once, when the deposit was paid.
    expect(mail.filter((m) => m.message === 'booked')).toHaveLength(1);
  });

  test('at the place: the rest made untold, for the owner to mark paid', async () => {
    const { host, rows, orders, moved, mail } = fresh({ entries: { service: [AT_PLACE] } });
    await book(host, '/services/sauna/', { date: '2026-12-15', time: '10:00' });
    orders[0]!.state = 'paid';
    await actions.paid({ id: 'made-1' }, host);
    await actions.tick({ now: Date.parse('2026-12-13T08:00:00Z') }, host);
    expect(moved.at(-1)).toBe('rest made-1 untold');
    expect(rows.bookings![0]).toMatchObject({ rest: 'made-1-rest', rest_pay: '' });
    expect(mail.some((m) => m.message === 'rest')).toBe(false);
  });
});
