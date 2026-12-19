/**
 * The Subscriptions extension's own code (ADR 0112), on the SDK's test host:
 * an order paid for a plan starts a subscription with its member level, a
 * renewal extends it, the hourly job renews what is due (taken by the card
 * kept, or waiting for the buyer) and ends what was not paid or will not
 * renew, a member stops renewing, a refund ends it, an account made later
 * takes what was bought before, and a visitor forgotten.
 */
import { describe, expect, test } from 'bun:test';
import { testHost } from '@uhlaka/sdk';
import type { TraitEntry } from '@uhlaka/sdk';
import { actions, addMonths, wordsFor } from '../index.ts';

const PLANS: TraitEntry[] = [
  { type: 'plans', slug: 'gold', address: '/plans/gold/', title: 'Gold', fields: { months: 1, level: 'Gold members' } },
  { type: 'plans', slug: 'yearly', address: '/plans/yearly/', title: 'Yearly', fields: { months: 12, level: 'gold' } },
];
const ANA = { id: 'v1', name: 'Ana', email: 'ana@example.com', language: 'en', levels: [] as string[] };
const ORDER = { id: 'o1', number: 1, state: 'paid', email: 'Ana@Example.com', lines: [{ product: 'plans/gold', quantity: 1, renews: 1 }, { product: 'products/mug', quantity: 2 }] };

const fresh = (more: Parameters<typeof testHost>[0] = {}) =>
  testHost({
    entries: { plan: PLANS },
    members: [{ ...ANA, levels: [] }],
    levels: [{ id: 'gold', name: 'Gold members' }],
    orders: [structuredClone(ORDER)],
    unique: { subscriptions: ['key'], periods: ['key'] },
    ...more,
  });
const at = (iso: string) => Date.parse(`${iso}Z`);
const DAY = 86_400_000;

describe('months', () => {
  test('on the same day of the month, or the last day of a shorter one', () => {
    expect(new Date(addMonths(at('2026-01-31T10:00'), 1)).toISOString()).toBe('2026-02-28T10:00:00.000Z');
    expect(new Date(addMonths(at('2028-01-31T10:00'), 1)).toISOString()).toBe('2028-02-29T10:00:00.000Z');
    expect(new Date(addMonths(at('2026-12-05T08:30'), 1)).toISOString()).toBe('2027-01-05T08:30:00.000Z');
    expect(new Date(addMonths(at('2026-03-15T00:00'), 12)).toISOString()).toBe('2027-03-15T00:00:00.000Z');
  });
});

describe('an order paid for a plan', () => {
  test('starts a subscription with the plan’s level, once; a line that does not renew is left', async () => {
    const { host, rows, members, mail } = fresh();
    await actions.paid({ id: 'o1' }, host);
    await actions.paid({ id: 'o1' }, host);
    expect(rows.subscriptions).toMatchObject([{ key: 'v1:gold', visitor: 'v1', email: 'ana@example.com', plan: 'gold', product: 'plans/gold', level: 'gold', months: 1, state: 'active', order: 'o1', renewal: '' }]);
    expect(rows.periods).toMatchObject([{ key: 'o1:plans/gold', order: 'o1', plan: 'Gold', subscription: 'v1:gold' }]);
    const sub = rows.subscriptions![0]!;
    expect(Date.parse(`${sub.until}Z`) - Date.parse(`${sub.started}Z`)).toBeGreaterThanOrEqual(28 * DAY);
    expect(members[0]!.levels).toEqual(['gold']);
    expect(mail).toEqual([{ id: 'v1', message: 'started', values: { link: '/plans/gold/' } }]);
  });

  test('a buyer with no account is kept by their address, and given the plan when they make one', async () => {
    const { host, rows, members } = fresh({ members: [] });
    await actions.paid({ id: 'o1' }, host);
    expect(rows.subscriptions).toMatchObject([{ key: '@ana@example.com:gold', visitor: '', state: 'active' }]);
    members.push({ ...ANA, levels: [] });
    await actions.joined({ id: 'v1' }, host);
    expect(rows.subscriptions).toMatchObject([{ key: 'v1:gold', visitor: 'v1' }]);
    expect(rows.periods).toMatchObject([{ subscription: 'v1:gold', visitor: 'v1' }]);
    expect(members[0]!.levels).toEqual(['gold']);
  });
});

describe('renewing', () => {
  test('a subscription due is renewed by the card kept: the renewal paid extends it from where it ended', async () => {
    const { host, rows, orders, moved } = fresh({ renewPaid: true });
    await actions.paid({ id: 'o1' }, host);
    const until = String(rows.subscriptions![0]!.until);
    // Not due yet: nothing is made.
    await actions.renew({ now: Date.parse(`${until}Z`) - DAY }, host);
    expect(moved).toEqual([]);
    await actions.renew({ now: Date.parse(`${until}Z`) + 60_000 }, host);
    expect(moved).toEqual(['again o1 plans/gold']);
    expect(rows.subscriptions![0]).toMatchObject({ state: 'renewing', renewal: orders[1]!.id });
    // The program tells it the renewal is paid.
    await actions.paid({ id: orders[1]!.id }, host);
    const sub = rows.subscriptions![0]!;
    expect(sub).toMatchObject({ state: 'active', renewal: '', order: orders[1]!.id });
    expect(String(sub.until) > until).toBe(true);
    expect(rows.periods!.map((p) => p.from)).toEqual([sub.started, until]);
  });

  test('a renewal not paid within the days given ends it, the level taken; one that will not renew ends at its end', async () => {
    const { host, rows, members, mail } = fresh();
    await actions.paid({ id: 'o1' }, host);
    const until = Date.parse(`${rows.subscriptions![0]!.until}Z`);
    await actions.renew({ now: until + 60_000 }, host);
    expect(rows.subscriptions![0]!.state).toBe('renewing');
    // Within the seven days, the member keeps the level.
    await actions.renew({ now: until + 6 * DAY }, host);
    expect(members[0]!.levels).toEqual(['gold']);
    await actions.renew({ now: until + 7 * DAY + 60_000 }, host);
    expect(rows.subscriptions![0]).toMatchObject({ state: 'ended', renewal: '' });
    expect(members[0]!.levels).toEqual([]);
    expect(mail.map((m) => m.message)).toEqual(['started', 'ended']);
  });

  test('a plan no longer sold cannot renew: it ends', async () => {
    const { host, rows } = fresh({ orders: [] });
    await host.collections.insert('subscriptions', { key: 'v1:gold', visitor: 'v1', email: 'ana@example.com', plan: 'gold', product: 'plans/gold', level: 'gold', months: 1, state: 'active', started: '2026-01-01T00:00', until: '2026-02-01T00:00', order: 'gone', renewal: '' });
    await actions.renew({ now: at('2026-02-02T00:00') }, host);
    expect(rows.subscriptions![0]!.state).toBe('ended');
  });
});

describe('stopping and refunds', () => {
  test('the member stops renewing from the plan’s page, keeps it until its end, then it ends', async () => {
    const { host, rows, members } = fresh();
    await actions.paid({ id: 'o1' }, host);
    expect(((await actions.stop({ visitor: null, page: '/plans/gold/' }, host)) as { page: { title: string } }).page.title).toBe('Sign in first');
    expect(((await actions.stop({ visitor: { id: 'v1' }, page: '/about/' }, host)) as { page: { title: string } }).page.title).toBe(wordsFor('en').nowhere);
    expect(((await actions.stop({ visitor: { id: 'v1' }, page: '/plans/yearly' }, host)) as { page: { title: string } }).page.title).toBe('Nothing to stop');
    const out = (await actions.stop({ visitor: { id: 'v1' }, page: '/plans/gold', query: { l: 'ro' } }, host)) as { page: { title: string; blocks: { content: { body?: { children: { text: string }[] }[] } }[] } };
    expect(out.page.title).toBe('Nu se mai reînnoiește');
    expect(rows.subscriptions![0]!.state).toBe('stopped');
    const until = Date.parse(`${rows.subscriptions![0]!.until}Z`);
    await actions.renew({ now: until - 60_000 }, host);
    expect(members[0]!.levels).toEqual(['gold']);
    await actions.renew({ now: until + 60_000 }, host);
    expect(rows.subscriptions![0]!.state).toBe('ended');
    expect(members[0]!.levels).toEqual([]);
  });

  test('the owner stops it from the order; a refund ends it at once', async () => {
    const { host, rows, members } = fresh();
    await actions.paid({ id: 'o1' }, host);
    expect(await actions.stopOrder({ order: { id: 'o9' } }, host)).toBe('This order has no subscription that renews.');
    expect(await actions.stopOrder({ order: { id: 'o1' } }, host)).toMatch(/^It will not renew; it ends on \d+ \w+ \d{4}\.$/);
    await actions.refunded({ id: 'o1' }, host);
    expect(rows.subscriptions![0]!.state).toBe('ended');
    expect(members[0]!.levels).toEqual([]);
  });
});

describe('what the member and the owner see', () => {
  test('the part on the plan’s page, My account, the column and the report', async () => {
    const { host } = fresh();
    expect(await actions.status({ visitor: 'v1', type: 'plans', entry: 'gold', language: 'en' }, host)).toEqual({ rows: [], empty: 'You have not taken this plan.' });
    await actions.paid({ id: 'o1' }, host);
    const status = (await actions.status({ visitor: 'v1', type: 'plans', entry: 'gold', language: 'ro' }, host)) as { rows: { title: string; state: string }[] };
    expect(status.rows[0]!.title).toBe('Gold');
    expect(status.rows[0]!.state).toMatch(/^Se reînnoiește pe \d+ \S+ \d{4}$/);
    expect(await actions.mine({ visitor: 'v2', language: 'en' }, host)).toEqual({ rows: [], empty: 'You have no subscription yet.' });
    expect(((await actions.mine({ visitor: 'v1', language: 'en' }, host)) as { rows: { title: string; href: string }[] }).rows).toMatchObject([{ title: 'Gold', href: '/plans/gold/' }]);
    expect(await actions.subscribers({ entries: ['gold', 'yearly'] }, host)).toEqual({ values: { gold: 1, yearly: 0 } });
    const report = (await actions.report({ range: '30' }, host)) as { totals: { label: string; value: number }[]; lists: { rows: unknown[] }[] };
    expect(report.totals).toEqual([
      { label: 'Active', value: 1 },
      { label: 'Started in this time', value: 1 },
      { label: 'Ended in this time', value: 0 },
    ]);
    expect(report.lists[0]!.rows).toEqual([{ label: 'Gold', value: 1 }]);
  });

  test('a visitor’s data, and nothing kept once they leave', async () => {
    const { host, rows } = fresh();
    await actions.paid({ id: 'o1' }, host);
    const data = (await actions.data({ visitor: 'v1' }, host)) as { subscriptions: Record<string, unknown>[]; periodsPaid: unknown[] };
    expect(data.subscriptions[0]).toMatchObject({ plan: 'gold', state: 'active' });
    expect(data.subscriptions[0]).not.toHaveProperty('visitor');
    expect(data.periodsPaid).toHaveLength(1);
    await actions.forget({ id: 'v1' }, host);
    expect(rows.subscriptions).toEqual([]);
    expect(rows.periods).toEqual([]);
  });
});

describe('weeks, days free and changing plan (ADR 0151 d4)', () => {
  const MORE: TraitEntry[] = [
    { type: 'plans', slug: 'gold', address: '/plans/gold/', title: 'Gold', fields: { months: 1, level: 'Gold members' }, price: 3000, currency: 'RON' },
    { type: 'plans', slug: 'weekly', address: '/plans/weekly/', title: 'Weekly', fields: { months: 1, unit: 'Weeks', level: 'gold' }, price: 1000, currency: 'RON' },
    { type: 'plans', slug: 'basic', address: '/plans/basic/', title: 'Basic', fields: { months: 1, level: 'gold' }, price: 1000, currency: 'RON' },
  ];

  test('a plan by the week renews seven days on; days free make the first period theirs', async () => {
    const weekly = { id: 'o1', number: 1, state: 'paid', email: 'ana@example.com', lines: [{ product: 'plans/weekly', quantity: 1, renews: 2, renewsIn: 'weeks' }] };
    const { host, rows } = fresh({ entries: { plan: MORE }, orders: [weekly] });
    await actions.paid({ id: 'o1' }, host);
    const sub = rows.subscriptions![0]!;
    expect(sub).toMatchObject({ months: 2, unit: 'weeks' });
    expect(Date.parse(`${sub.until}Z`) - Date.parse(`${sub.started}Z`)).toBe(14 * DAY);

    const free = { id: 'o2', number: 2, state: 'paid', email: 'ana@example.com', lines: [{ product: 'plans/gold', quantity: 1, renews: 1, trial: 10, price: 0 }] };
    const other = fresh({ entries: { plan: MORE }, orders: [free] });
    await actions.paid({ id: 'o2' }, other.host);
    const trial = other.rows.subscriptions![0]!;
    expect(Date.parse(`${trial.until}Z`) - Date.parse(`${trial.started}Z`)).toBe(10 * DAY);
    expect(trial).toMatchObject({ months: 1, unit: 'months', state: 'active' });
  });

  test('to a cheaper plan: when the period paid ends, renewed into it', async () => {
    const { host, rows, orders, moved } = fresh({ entries: { plan: MORE }, renewPaid: true });
    await actions.paid({ id: 'o1' }, host);
    const out = (await actions.change({ visitor: { id: 'v1' }, page: '/plans/basic/' }, host)) as { page: { title: string } };
    expect(out.page.title).toBe('Your plan changes when this one ends');
    expect(rows.subscriptions![0]).toMatchObject({ plan: 'gold', next: 'plans/basic' });
    expect(((await actions.mine({ visitor: 'v1', language: 'en' }, host)) as { rows: { state: string }[] }).rows[0]!.state).toMatch(/^Changes to Basic on /);
    const until = Date.parse(`${rows.subscriptions![0]!.until}Z`);
    await actions.renew({ now: until + 60_000 }, host);
    expect(moved).toEqual(['again o1 plans/gold plans/basic']);
    await actions.paid({ id: orders[1]!.id }, host);
    expect(rows.subscriptions).toHaveLength(1);
    expect(rows.subscriptions![0]).toMatchObject({ key: 'v1:basic', plan: 'basic', product: 'plans/basic', state: 'active', next: '' });
    expect(rows.periods!.map((p) => p.subscription)).toEqual(['v1:basic', 'v1:basic']);
  });

  test('to a dearer plan: at once, what is left counted; the one it replaces ends without a message', async () => {
    const basic = { id: 'o1', number: 1, state: 'paid', email: 'ana@example.com', lines: [{ product: 'plans/basic', quantity: 1, renews: 1, price: 1000 }] };
    const { host, rows, orders, moved, mail } = fresh({ entries: { plan: MORE }, orders: [basic], renewPaid: true });
    await actions.paid({ id: 'o1' }, host);
    expect(((await actions.change({ visitor: { id: 'v1' }, page: '/plans/basic/' }, host)) as { page: { title: string } }).page.title).toBe('This is your plan');
    const out = (await actions.change({ visitor: { id: 'v1' }, page: '/plans/gold/' }, host)) as { page: { title: string } };
    expect(out.page.title).toBe('Your plan is changed');
    expect(moved[0]).toMatch(/^change o1 plans\/basic plans\/gold \d{4}-\d\d-\d\dT\d\d:\d\d:00Z \d{4}-\d\d-\d\dT\d\d:\d\d:00Z$/);
    // The program tells it the order is paid.
    await actions.paid({ id: orders[1]!.id }, host);
    expect(rows.subscriptions!.map((r) => [r.plan, r.state])).toEqual([
      ['basic', 'ended'],
      ['gold', 'active'],
    ]);
    expect(mail.map((m) => m.message)).toEqual(['started', 'started']);
  });

  test('no subscription to change from, or no one signed in', async () => {
    const { host } = fresh({ entries: { plan: MORE } });
    expect(((await actions.change({ visitor: null, page: '/plans/gold/' }, host)) as { page: { title: string } }).page.title).toBe('Sign in first');
    expect(((await actions.change({ visitor: { id: 'v1' }, page: '/plans/gold/' }, host)) as { page: { title: string } }).page.title).toBe('Nothing to change');
  });
});
