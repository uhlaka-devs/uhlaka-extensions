/**
 * The Newsletter extension's own code (ADR 0115), on the SDK's test host:
 * signing up sends "Confirm" and answers the same for every address; a link
 * opened confirms nothing, its button does; an issue published is queued
 * once, unless kept off the e-mail, and sent in batches with where to leave;
 * leaving by the button or a mail program's post; sign-ups never confirmed
 * forgotten; a member's section and data.
 */
import { describe, expect, test } from 'bun:test';
import { testHost } from '@uhlaka/sdk';
import type { TraitEntry } from '@uhlaka/sdk';
import { actions, BATCH, receives, sendAt, wordsFor } from '../index.ts';

const ISSUE: TraitEntry = { type: 'newsletter', slug: 'december', address: '/newsletter/december/', title: 'December news', fields: {} };
const QUIET: TraitEntry = { type: 'newsletter', slug: 'archive-only', address: '/newsletter/archive-only/', title: 'Old', fields: { keep: true } };
const NOW = Date.parse('2026-12-07T06:00:00Z');
const DAY = 86_400_000;

const fresh = (more: Parameters<typeof testHost>[0] = {}) =>
  testHost({
    entries: { issue: [ISSUE, QUIET] },
    rows: { settings: [{ id: 's', waiting_days: 7 }] },
    unique: { subscribers: ['email'], issues: ['key'] },
    ...more,
  });

const join = (host: ReturnType<typeof fresh>['host'], fields: Record<string, unknown>, now = NOW) =>
  actions.join({ page: '/newsletter/december/', fields: { consent: true, ...fields }, query: { l: 'en' }, now }, host) as Promise<Record<string, any>>;
const params = (link: string) => Object.fromEntries(new URL(link, 'https://example.com').searchParams);

describe('signing up', () => {
  test('waits for its confirmation; "Confirm" links to a page whose button confirms', async () => {
    const { host, rows, mail } = fresh();
    const answer = await join(host, { email: ' Ana@Example.com ', name: 'Ana' });
    expect(answer.page.title).toBe('Check your inbox');
    expect(rows.subscribers).toHaveLength(1);
    const row = rows.subscribers![0]!;
    expect(row).toMatchObject({ email: 'ana@example.com', name: 'Ana', state: 'waiting', language: 'en' });
    expect(String(row.consent)).toContain("Send me this site's newsletter");
    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({ id: 'ana@example.com', message: 'confirm', values: { name: 'Ana' } });
    const link = mail[0]!.values!.link!;
    expect(link).toStartWith('/_/x/newsletter/confirm?s=');

    // Opened: a page with a button; nothing changes.
    const page = (await actions.confirm({ method: 'GET', query: params(link) }, host)) as Record<string, any>;
    expect(page.page.posts[0].label).toBe('Confirm');
    expect(rows.subscribers![0]!.state).toBe('waiting');
    // Pressed: confirmed.
    const body = new URLSearchParams(page.page.posts[0].values).toString();
    const done = (await actions.confirm({ method: 'POST', query: params(link), body, now: NOW }, host)) as Record<string, any>;
    expect(done.page.title).toBe('You are subscribed');
    expect(rows.subscribers![0]).toMatchObject({ state: 'confirmed', confirmed: '2026-12-07T06:00' });

    // A wrong secret finds nothing.
    const wrong = (await actions.confirm({ method: 'POST', query: { ...params(link), k: 'nope' } }, host)) as Record<string, any>;
    expect(wrong.page.title).toBe('Not found');
  });

  test('the same answer for every address; "Confirm" not sent again within ten minutes, nor to one subscribed', async () => {
    const { host, rows, mail } = fresh();
    await join(host, { email: 'ana@example.com' });
    expect((await join(host, { email: 'ana@example.com' }, NOW + 60_000)).page.title).toBe('Check your inbox');
    expect(mail).toHaveLength(1);
    await join(host, { email: 'ana@example.com' }, NOW + 11 * 60_000);
    expect(mail).toHaveLength(2);
    rows.subscribers![0]!.state = 'confirmed';
    expect((await join(host, { email: 'ana@example.com' }, NOW + DAY)).page.title).toBe('Check your inbox');
    expect(mail).toHaveLength(2);
    // No consent, or no address: refused.
    expect((await join(host, { email: 'ion@example.com', consent: false })).page.title).toBe('Not signed up');
    expect((await join(host, { email: 'not an address' })).page.title).toBe('Not signed up');
    expect(rows.subscribers).toHaveLength(1);
    expect(wordsFor('ro-RO').checkTitle).toBe('Verifică-ți e-mailul');
  });
});

describe('an issue', () => {
  const subscribed = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `s${String(i).padStart(4, '0')}`, email: `p${i}@example.com`, name: `P${i}`, state: i % 10 === 9 ? 'left' : 'confirmed', language: 'en', secret: `k${i}` }));

  test('published once is queued once; one kept off the e-mail is not', async () => {
    const { host, rows } = fresh();
    await actions.published({ type: 'newsletter', slug: 'december', now: NOW }, host);
    await actions.published({ type: 'newsletter', slug: 'december', now: NOW + DAY }, host);
    await actions.published({ type: 'newsletter', slug: 'archive-only' }, host);
    await actions.published({ type: 'posts', slug: 'december' }, host);
    expect(rows.issues).toHaveLength(1);
    expect(rows.issues![0]).toMatchObject({ key: 'newsletter/december', state: 'sending', sent: 0 });
  });

  test('sent in batches to those confirmed, each with the issue and where to leave', async () => {
    const { host, rows, mail } = fresh({ rows: { subscribers: subscribed(150), settings: [] } });
    await actions.published({ type: 'newsletter', slug: 'december', now: NOW }, host);
    await actions.send({ now: NOW }, host);
    expect(mail).toHaveLength(BATCH);
    expect(rows.issues![0]).toMatchObject({ state: 'sending', sent: BATCH });
    expect(mail[0]).toEqual({ id: 'p0@example.com', message: 'issue', values: { entry: 'newsletter/december', link: '/newsletter/december/', name: 'P0', unsubscribe: '/_/x/newsletter/leave?s=s0000&k=k0&l=en', html: true } });
    await actions.send({ now: NOW + 60_000 }, host);
    expect(mail).toHaveLength(135);
    expect(new Set(mail.map((m) => m.id)).size).toBe(135);
    expect(mail.some((m) => m.id === 'p9@example.com')).toBe(false);
    expect(rows.issues![0]).toMatchObject({ state: 'sent', sent: 135, failed: 0 });
    await actions.send({ now: NOW + 120_000 }, host);
    expect(mail).toHaveLength(135);
    expect(((await actions.sent({ entries: ['december', 'archive-only'] }, host)) as { values: unknown }).values).toEqual({ december: '135' });
  });

  test('taken off the site while it is sent: the rest are not sent', async () => {
    const { host, rows, mail } = fresh({ rows: { subscribers: subscribed(3) } });
    await actions.published({ type: 'newsletter', slug: 'december' }, host);
    const gone = fresh({ entries: { issue: [] }, rows: { issues: rows.issues!, subscribers: rows.subscribers! } });
    await actions.send({ now: NOW }, gone.host);
    expect(gone.rows.issues![0]!.state).toBe('stopped');
    expect(mail).toHaveLength(0);
  });
});

describe('leaving', () => {
  test('by the button, or by a mail program posting to the address; only the address and the day are kept', async () => {
    const { host, rows, mail } = fresh({ rows: { subscribers: [{ id: 'a', email: 'ana@example.com', name: 'Ana', state: 'confirmed', language: 'ro', secret: 'k', consent: 'yes', visitor: 'v1' }] } });
    const page = (await actions.leave({ method: 'GET', query: { s: 'a', k: 'k', l: 'ro' } }, host)) as Record<string, any>;
    expect(page.page.posts[0].label).toBe('Dezabonează-mă');
    expect(rows.subscribers![0]!.state).toBe('confirmed');
    // RFC 8058: the mail program posts "List-Unsubscribe=One-Click" to the address in the header.
    const left = (await actions.leave({ method: 'POST', query: { s: 'a', k: 'k' }, body: 'List-Unsubscribe=One-Click', now: NOW }, host)) as Record<string, any>;
    expect(left.page.title).toBe('You left the newsletter');
    expect(rows.subscribers![0]).toMatchObject({ email: 'ana@example.com', name: '', state: 'left', consent: '', visitor: '', left: '2026-12-07T06:00' });
    expect(rows.subscribers![0]!.secret).not.toBe('k');
    expect(mail).toHaveLength(0);
    // Signing up again asks for a confirmation again.
    await join(host, { email: 'ana@example.com' });
    expect(rows.subscribers![0]!.state).toBe('waiting');
    expect(mail).toHaveLength(1);
  });

  test('sign-ups never confirmed are forgotten after the days set', async () => {
    const { host, rows } = fresh({ rows: { settings: [{ id: 's', waiting_days: 2 }], subscribers: [{ id: 'a', email: 'a@example.com', state: 'waiting', asked: NOW - 3 * DAY }, { id: 'b', email: 'b@example.com', state: 'waiting', asked: NOW - DAY }, { id: 'c', email: 'c@example.com', state: 'confirmed', asked: NOW - 30 * DAY }] } });
    await actions.tick({ now: NOW }, host);
    expect(rows.subscribers!.map((r) => r.id)).toEqual(['b', 'c']);
  });
});

describe('a member', () => {
  test('sees it in My account, finds it in their data, and is forgotten when they leave', async () => {
    const { host, rows } = fresh({
      members: [{ id: 'v1', name: 'Ana', email: 'Ana@example.com', language: 'en', levels: [] }],
      rows: { subscribers: [{ id: 'a', email: 'ana@example.com', name: 'Ana', state: 'confirmed', language: 'en', secret: 'k', consent: 'yes', visitor: '' }] },
    });
    const mine = (await actions.mine({ visitor: 'v1', language: 'en' }, host)) as { rows: { title: string; state: string; href: string }[] };
    expect(mine.rows).toEqual([{ title: 'ana@example.com', state: 'Subscribed, at ana@example.com', progress: null, href: '/_/x/newsletter/leave?s=a&k=k&l=en' } as never]);
    expect(((await actions.mine({ visitor: '' }, host)) as { rows: unknown[] }).rows).toEqual([]);
    expect(await actions.data({ visitor: 'v1' }, host)).toMatchObject({ newsletter: [{ email: 'ana@example.com', state: 'confirmed', consent: 'yes' }] });
    rows.subscribers![0]!.visitor = 'v1';
    await actions.forget({ id: 'v1' }, host);
    expect(rows.subscribers).toEqual([]);
  });

  test("an address typed while signed in is theirs only when it is their account's, or once they confirm it", async () => {
    const { host, rows, mail } = fresh({
      members: [
        { id: 'v1', name: 'Ana', email: 'ana@example.com', language: 'en', levels: [] },
        { id: 'v2', name: 'Mallory', email: 'mallory@example.com', language: 'en', levels: [] },
      ],
    });
    // Someone else's address, typed by a member signed in: kept for nobody, so it never shows in their account.
    await actions.join({ page: '/newsletter/december/', fields: { consent: true, email: 'ion@example.com' }, query: { l: 'en' }, visitor: { id: 'v2' }, now: NOW }, host);
    expect(rows.subscribers![0]).toMatchObject({ email: 'ion@example.com', visitor: '' });
    const link = String(mail.at(-1)!.values!.link);
    await actions.confirm({ method: 'POST', query: params(link), body: new URLSearchParams(params(link)).toString(), now: NOW }, host);
    expect(((await actions.mine({ visitor: 'v2', language: 'en' }, host)) as { rows: unknown[] }).rows).toEqual([]);
    expect(await actions.data({ visitor: 'v2' }, host)).toEqual({});
    await actions.forget({ id: 'v2' }, host);
    expect(rows.subscribers).toHaveLength(1);
    // Their own address: theirs at once.
    await actions.join({ page: '/newsletter/december/', fields: { consent: true, email: 'Ana@Example.com' }, query: { l: 'en' }, visitor: { id: 'v1' }, now: NOW }, host);
    expect(rows.subscribers!.find((r) => r.email === 'ana@example.com')).toMatchObject({ visitor: 'v1' });
    // Another address, confirmed from its own link by the member signed in: theirs from then on.
    await actions.join({ page: '/newsletter/december/', fields: { consent: true, email: 'ana.work@example.com' }, query: { l: 'en' }, visitor: { id: 'v1' }, now: NOW }, host);
    const work = String(mail.at(-1)!.values!.link);
    expect(rows.subscribers!.find((r) => r.email === 'ana.work@example.com')).toMatchObject({ visitor: '' });
    await actions.confirm({ method: 'POST', query: params(work), body: new URLSearchParams(params(work)).toString(), visitor: { id: 'v1' }, now: NOW }, host);
    expect(rows.subscribers!.find((r) => r.email === 'ana.work@example.com')).toMatchObject({ state: 'confirmed', visitor: 'v1' });
  });

  test('the report counts those subscribed, waiting, joined and left', async () => {
    const { host } = fresh({ rows: { subscribers: [{ id: 'a', state: 'confirmed', confirmed: '2026-12-06T10:00' }, { id: 'b', state: 'waiting' }, { id: 'c', state: 'left', left: '2026-12-01T10:00' }, { id: 'd', state: 'confirmed', confirmed: '2026-01-01T10:00' }], issues: [{ id: 'i', title: 'December news', sent: 2, started: '2026-12-06T10:00' }] } });
    const report = (await actions.report({ range: 30, now: NOW }, host)) as { totals: { value: number }[]; lists: { rows: unknown[] }[] };
    expect(report.totals.map((t) => t.value)).toEqual([2, 1, 1, 1]);
    expect(report.lists[0]!.rows).toEqual([{ label: 'December news', value: 2 }]);
  });
});

describe('lists and a time to send (ADR 0148)', () => {
  const LISTS = 'Workshops\nNew pieces';
  const post = (values: Record<string, string>) => new URLSearchParams(values).toString();

  test('confirming chooses every list or one; the page then joins or leaves each, and the last one left leaves', async () => {
    const { host, rows, mail } = fresh({ rows: { settings: [{ id: 's', waiting_days: 7, lists: LISTS }] } });
    await join(host, { email: 'ana@example.com' });
    const link = mail[0]!.values!.link!;
    const page = (await actions.confirm({ method: 'GET', query: params(link) }, host)) as Record<string, any>;
    expect(page.page.posts.map((p: { label: string }) => p.label)).toEqual(['Confirm: every list', 'Confirm: only Workshops', 'Confirm: only New pieces']);
    const done = (await actions.confirm({ method: 'POST', query: params(link), body: post(page.page.posts[1].values), now: NOW }, host)) as Record<string, any>;
    expect(rows.subscribers![0]).toMatchObject({ state: 'confirmed', lists: 'Workshops' });
    expect(done.page.posts.map((p: { label: string }) => p.label)).toEqual(['Stop receiving Workshops', 'Also receive New pieces', 'Leave the newsletter, every list']);

    // Pressed on the same page: it joins.
    await actions.confirm({ method: 'POST', query: params(link), body: post(done.page.posts[1].values) }, host);
    expect(rows.subscribers![0]!.lists).toBe('');
    const leave = { s: String(rows.subscribers![0]!.id), k: String(rows.subscribers![0]!.secret) };
    const shown = (await actions.leave({ method: 'GET', query: leave }, host)) as Record<string, any>;
    expect(shown.page.posts.map((p: { label: string }) => p.label)).toEqual(['Stop receiving Workshops', 'Stop receiving New pieces', 'Leave the newsletter, every list']);
    await actions.leave({ method: 'POST', query: leave, body: post(shown.page.posts[0].values) }, host);
    expect(rows.subscribers![0]).toMatchObject({ state: 'confirmed', lists: 'New pieces' });
    await actions.leave({ method: 'POST', query: leave, body: post({ ...leave, do: 'leave:New pieces' }), now: NOW }, host);
    expect(rows.subscribers![0]).toMatchObject({ state: 'left', lists: '' });
  });

  test('an issue for one list reaches only those who receive it; one for a list no longer named is stopped', async () => {
    const all = ['Workshops', 'New pieces'];
    expect(receives({ lists: '' }, 'Workshops', all)).toBe(true);
    expect(receives({ lists: 'New pieces' }, 'Workshops', all)).toBe(false);
    expect(receives({ lists: 'New pieces' }, '', all)).toBe(true);
    const issue = { ...ISSUE, fields: { list: 'Workshops' } };
    const subscribers = [
      { id: 'a', email: 'a@example.com', state: 'confirmed', lists: '', secret: 'k' },
      { id: 'b', email: 'b@example.com', state: 'confirmed', lists: 'New pieces', secret: 'k' },
      { id: 'c', email: 'c@example.com', state: 'confirmed', lists: 'Workshops', secret: 'k' },
    ];
    const { host, rows, mail } = fresh({ entries: { issue: [issue] }, rows: { settings: [{ id: 's', lists: LISTS }], subscribers } });
    await actions.published({ type: 'newsletter', slug: 'december', now: NOW }, host);
    await actions.send({ now: NOW }, host);
    expect(mail.map((m) => m.id)).toEqual(['a@example.com', 'c@example.com']);
    expect(rows.issues![0]).toMatchObject({ state: 'sent', list: 'Workshops', sent: 2 });

    const gone = fresh({ entries: { issue: [issue] }, rows: { settings: [{ id: 's', lists: 'New pieces' }], subscribers } });
    await actions.published({ type: 'newsletter', slug: 'december', now: NOW }, gone.host);
    await actions.send({ now: NOW }, gone.host);
    expect(gone.mail).toHaveLength(0);
    expect(gone.rows.issues![0]).toMatchObject({ state: 'stopped', note: 'no list named "Workshops" in the settings' });
  });

  test('"Send at" is read in the settings\' zone; the issue waits for it, and the time is read again', async () => {
    expect(new Date(sendAt('2026-12-24 09:00', 'Europe/Bucharest')!).toISOString()).toBe('2026-12-24T07:00:00.000Z');
    expect(new Date(sendAt('2026-07-01T18:30', 'Europe/Bucharest')!).toISOString()).toBe('2026-07-01T15:30:00.000Z');
    expect(new Date(sendAt('2026-12-24', 'UTC')!).toISOString()).toBe('2026-12-24T09:00:00.000Z');
    expect(sendAt('', 'UTC')).toBeNull();
    expect(sendAt('next Tuesday', 'UTC')).toBeNull();

    const issue = { ...ISSUE, fields: { send_at: '2026-12-08 09:00' } };
    const { host, rows, mail } = fresh({ entries: { issue: [issue] }, rows: { settings: [{ id: 's', zone: 'Europe/Bucharest' }], subscribers: [{ id: 'a', email: 'a@example.com', state: 'confirmed', secret: 'k' }] } });
    await actions.published({ type: 'newsletter', slug: 'december', now: NOW }, host);
    expect(rows.issues![0]).toMatchObject({ state: 'waiting', due: Date.parse('2026-12-08T07:00:00Z'), started: '' });
    expect(((await actions.sent({ entries: ['december'] }, host)) as { values: Record<string, string> }).values.december).toContain('2026-12-08');
    await actions.send({ now: NOW }, host);
    expect(mail).toHaveLength(0);
    // The owner moves it a day later: it waits for that.
    issue.fields.send_at = '2026-12-09 09:00';
    await actions.send({ now: Date.parse('2026-12-08T08:00:00Z') }, host);
    expect(mail).toHaveLength(0);
    expect(rows.issues![0]!.due).toBe(Date.parse('2026-12-09T07:00:00Z'));
    await actions.send({ now: Date.parse('2026-12-09T07:00:00Z') }, host);
    expect(mail).toHaveLength(1);
    expect(rows.issues![0]).toMatchObject({ state: 'sent', sent: 1 });
  });

  test('people brought from another service are asked once, and only those who agree are written to (ADR 0159)', async () => {
    const { host, rows, mail } = fresh({ rows: { subscribers: [
      { id: 'a', email: 'in@example.com', state: 'confirmed', consent: 'old words', secret: 'k1' },
      { id: 'b', email: 'gone@example.com', state: 'left', secret: 'k2' },
    ] } });
    const people = [
      { email: 'Ana@Example.com', name: 'Ana', since: '2024-03-01', language: 'xx' },
      { email: 'in@example.com', name: 'In' },
      { email: 'gone@example.com', name: 'Gone' },
      { email: 'not an address' },
      { email: 'dan@example.com' },
    ];
    expect(await actions.bring({ people, file: 'mailchimp.csv', now: NOW }, host)).toEqual({ added: 2 });
    const of = (email: string) => rows.subscribers!.find((r) => r.email === email)!;
    expect(of('ana@example.com')).toMatchObject({ state: 'brought', name: 'Ana', consent: '', language: 'en' });
    expect(of('ana@example.com').source).toContain('mailchimp.csv');
    expect(of('in@example.com')).toMatchObject({ state: 'confirmed', consent: 'old words' });
    expect(of('gone@example.com').state).toBe('left');

    await actions.ask({ now: NOW }, host);
    expect(mail.map((m) => m.id)).toEqual(['ana@example.com', 'dan@example.com']);
    await actions.ask({ now: NOW }, host);
    expect(mail).toHaveLength(2);
    expect(of('dan@example.com').state).toBe('asked');

    await actions.confirm({ method: 'POST', query: { s: String(of('ana@example.com').id), k: String(of('ana@example.com').secret) }, now: NOW }, host);
    expect(of('ana@example.com')).toMatchObject({ state: 'confirmed' });
    expect(of('ana@example.com').consent).toContain('Keep receiving');

    await actions.tick({ now: NOW + 29 * 86_400_000 }, host);
    expect(of('dan@example.com')).toBeDefined();
    await actions.tick({ now: NOW + 31 * 86_400_000 }, host);
    expect(of('dan@example.com')).toBeUndefined();
    expect(of('ana@example.com').state).toBe('confirmed');
  });
});
