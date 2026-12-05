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
    expect(moved).toEqual(['make services/yoga Tuesday 8 December, 18:00']);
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
