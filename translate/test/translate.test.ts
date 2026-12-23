/**
 * The Translate extension's own code (ADR 0164), on the SDK's test host: the
 * texts brought from the repository, a volunteer's suggestions, a reviewer's
 * yes and no, what is given back, and a visitor who leaves.
 */
import { describe, expect, test } from 'bun:test';
import { type Reply, testHost } from '@uhlaka/sdk';
import { actions, rowsOf } from '../index.ts';

const FILES = (): Record<string, unknown> => ({
  'languages.config.json': { languages: [{ language: 'fr', name: 'Français' }, { language: 'de', name: 'Deutsch' }, { language: 'en', name: 'no' }], extensions: ['bookings', '../x'] },
  'core/en.json': { 'admin.shop.title': 'Shop <b>', 'admin.shop.page': 'A page for {name}', 'admin.shop.n_one': '{count} order', 'admin.shop.n_other': '{count} orders', 'site.cartEmpty': 'Your cart is empty', 'site.zoom': 'Zoom' },
  'core/fr.json': { 'admin.shop.title': 'Boutique <b>', 'admin.shop.page': 'Une page pour {name}', 'admin.shop.n_one': '{count} commande', 'admin.shop.n_many': '{count} de commandes', 'admin.shop.n_other': '{count} commandes', 'site.cartEmpty': 'Panier vide' },
  'extensions/bookings/en.json': { 'Pay now. Or later.': 'Pay now. Or later.' },
  'glossary/fr.csv': 'source,target\npage,page\ncart,panier\n',
});
const replies = (files: Record<string, unknown>): Reply => (url) => {
  const body = files[url.pathname.replace('/uhlaka-devs/uhlaka-languages/main/', '')];
  return body === undefined ? { status: 404, body: '' } : { body };
};
const people = () => [
  { id: 'ana', name: 'Ana', email: 'ana@example.com', language: 'en', levels: [] },
  { id: 'luc', name: 'Luc <b>', email: 'luc@example.com', language: 'en', levels: [] },
];
const unique = { texts: ['key'], languages: ['code'], translations: ['key'], suggestions: ['key'] };

async function site(files = FILES()) {
  const it = testHost({ reply: replies(files), members: people(), unique, rows: { reviewers: [{ id: 'x', email: 'Luc@Example.com ', languages: 'fr, it' }] }, site: { name: 'Uhlaka', language: 'en', languages: [], url: 'https://uhlaka.org' } });
  await actions.bring({}, it.host);
  return { ...it, files };
}
type Site = Awaited<ReturnType<typeof site>>;
type Answer = { status: number; body: string; headers: Record<string, string> };

const get = (s: Site, action: 'work' | 'review', visitor: string, query: Record<string, string>) => actions[action]({ method: 'GET', query, visitor: visitor ? { id: visitor } : null }, s.host) as Promise<Answer>;
const HEAD = { origin: 'https://uhlaka.org', host: 'uhlaka.org' };
const post = (s: Site, action: 'work' | 'review', visitor: string, query: Record<string, string>, form: Record<string, string>, headers: Record<string, string> = HEAD) =>
  actions[action]({ method: 'POST', query, headers, body: new URLSearchParams(form).toString(), visitor: visitor ? { id: visitor } : null }, s.host) as Promise<Answer>;

const unescape = (t: string) => t.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** A page's form as a browser would send it back, unchanged. */
const formOf = (html: string): Record<string, string> => ({
  ...Object.fromEntries([...html.matchAll(/<input type="hidden" name="([mh]\d+)" value="([^"]*)"/g)].map((m) => [m[1]!, unescape(m[2]!)])),
  ...Object.fromEntries([...html.matchAll(/<textarea[^>]* name="([^"]+)"[^>]*>\n([^<]*)<\/textarea>/g)].map((m) => [m[1]!, unescape(m[2]!)])),
});
const SHOP = { language: 'fr', file: 'core', section: 'admin.shop' };

describe('the texts', () => {
  test('are brought in parts, counted, and written again only when they change', async () => {
    const s = await site();
    expect(s.rows.languages).toMatchObject([{ code: 'fr', total: 6, translated: 4 }, { code: 'de', total: 6, translated: 0 }]);
    expect(s.rows.texts!.map((r) => r.key).sort()).toEqual(['en|bookings||0', 'en|core|admin.shop|0', 'en|core|site.cart|0', 'en|core|site.other|0', 'fr|core|admin.shop|0', 'fr|core|site.cart|0', 'glossary-fr']);
    expect(s.calls.every((c) => c.url.host === 'raw.githubusercontent.com' && !c.url.pathname.includes('..'))).toBe(true);
    expect(await actions.bring({}, s.host)).toEqual({ say: '2 languages. 0 parts of the texts changed.' });
    (s.files['core/fr.json'] as Record<string, string>)['site.zoom'] = 'Agrandir';
    (s.files['languages.config.json'] as { languages: unknown[] }).languages = [{ language: 'fr', name: 'Le français' }];
    expect(await actions.bring({}, s.host)).toEqual({ say: '1 languages. 1 part of the texts changed.' });
    expect(s.rows.languages).toMatchObject([{ code: 'fr', name: 'Le français', translated: 5 }]);
    delete s.files['extensions/bookings/en.json'];
    await actions.bring({}, s.host);
    expect(s.rows.texts!.some((r) => r.file === 'bookings')).toBe(false);
  });

  test('a repository that answers wrongly changes nothing', async () => {
    const s = await site();
    const before = s.rows.texts!.length;
    delete s.files['core/en.json'];
    expect(actions.bring({}, s.host)).rejects.toThrow('no core/en.json');
    const down = testHost({ reply: () => ({ status: 500, body: '' }) });
    expect(actions.bring({}, down.host)).rejects.toThrow('GitHub answered 500');
    const odd = testHost({ rows: { settings: [{ id: 's', repository: 'https://elsewhere' }] } });
    expect(actions.bring({}, odd.host)).rejects.toThrow('owner/name');
    expect(s.rows.texts).toHaveLength(before);
  });

  test('a large part is kept in several rows, none past what a field holds', () => {
    const rows = rowsOf('fr', 'core', Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`admin.shop.k${i}`, 'x'.repeat(100)])));
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.every((r) => String(r.data).length < 100_000)).toBe(true);
    expect(rows.reduce((n, r) => n + Object.keys(JSON.parse(String(r.data))).length, 0)).toBe(2000);
  });
});

describe('a volunteer', () => {
  test('reads without an account, and is asked to sign in to write', async () => {
    const s = await site();
    const list = (await actions.languages({ visitor: null }, s.host)) as Answer;
    expect(list.body).toContain('Français');
    const parts = await get(s, 'work', '', { language: 'fr' });
    expect(parts.body).toContain('0 of 6 texts reviewed by people');
    expect(parts.body).toContain('Start with “Cart”');
    const page = await get(s, 'work', '', SHOP);
    expect(page.body).toContain('Shop &lt;b&gt;');
    expect(page.body).toContain('readonly');
    expect(page.body).toContain('page → <span lang="fr">page</span>');
    expect(page.body).not.toContain('<button type="submit">Send');
    expect((await post(s, 'work', '', SHOP, formOf(page.body))).headers.location).toBe('/_/account');
    expect((await get(s, 'work', '', { language: 'xx' })).status).toBe(404);
    expect((await get(s, 'review', '', { language: 'fr' })).headers.location).toBe('/_/account');
  });

  test('sends only what they changed or ticked, and sees it wait', async () => {
    const s = await site();
    const form = formOf((await get(s, 'work', 'ana', SHOP)).body);
    expect(Object.keys(form).filter((k) => k.startsWith('t'))).toEqual(['t0', 't1', 't2_one', 't2_many', 't2_other']);
    expect((await post(s, 'work', 'ana', SHOP, form)).headers.location).toContain('saved=0');
    expect((await get(s, 'work', 'ana', { ...SHOP, saved: '0', as: 'sent' })).body).toContain('Nothing was changed');
    const sent = await post(s, 'work', 'ana', SHOP, { ...form, t0: 'Magasin <b>', ok1: 'yes' });
    expect(sent.headers.location).toContain('saved=2&as=sent');
    expect(s.rows.suggestions).toMatchObject([{ text: 'admin.shop.title', by: 'ana', name: 'Ana' }, { text: 'admin.shop.page' }]);
    expect(s.rows.translations ?? []).toEqual([]);
    // What they sent is no longer among what is left; it is in every text, as theirs, and may be changed.
    expect((await get(s, 'work', 'ana', SHOP)).body).not.toContain('admin.shop.title');
    const all = (await get(s, 'work', 'ana', { ...SHOP, show: 'all' })).body;
    expect(all).toContain('Your suggestion, waiting');
    expect(all).toContain('Magasin');
    await post(s, 'work', 'ana', { ...SHOP, show: 'all' }, { ...formOf(all), t0: 'La boutique <b>' });
    expect(s.rows.suggestions).toHaveLength(2);
    expect(await actions.mine({ visitor: 'ana' }, s.host)).toEqual({ rows: [{ title: 'Français', state: '0 texts approved, 2 waiting', href: '/_/x/translate/work?language=fr' }], empty: '' });
    expect(await actions.data({ visitor: 'ana' }, s.host)).toMatchObject({ suggestionsWaiting: 2, translationsApproved: 0 });
  });

  test('is told what does not fit, and loses nothing they wrote', async () => {
    const s = await site();
    const form = formOf((await get(s, 'work', 'ana', SHOP)).body);
    const page = await post(s, 'work', 'ana', SHOP, { ...form, t0: 'Magasin <b>', t1: 'Une "page"' });
    expect(page.status).toBe(200);
    expect(page.body).toContain('1 text was saved. 1 text was not saved');
    expect(page.body).toContain('It must keep {name}');
    expect(page.body).toContain('Une &quot;page&quot;');
    // The text shown again is sent again, corrected.
    await post(s, 'work', 'ana', SHOP, { ...formOf(page.body), t0: 'Page pour {name}' });
    expect(s.rows.suggestions!.map((r) => r.values)).toEqual(['{"":"Magasin <b>"}', '{"":"Page pour {name}"}']);
  });

  test('a form from another site, or one naming texts that are not there, keeps nothing', async () => {
    const s = await site();
    const form = { ...formOf((await get(s, 'work', 'ana', SHOP)).body), t0: 'Magasin <b>' };
    for (const headers of [{ origin: 'https://evil.test', host: 'uhlaka.org' }, { host: 'uhlaka.org' }, { origin: 'null', referer: 'not an address' }] as Record<string, string>[]) expect((await post(s, 'work', 'ana', SHOP, form, headers)).status).toBe(403);
    expect((await post(s, 'review', 'luc', { language: 'fr' }, {}, { origin: 'https://evil.test' })).status).toBe(403);
    await post(s, 'work', 'ana', SHOP, { m0: '["core","admin.shop","nope"]', t0: 'x', m1: 'not json', m2: '[1,2,3]' }, { 'sec-fetch-site': 'same-origin' });
    expect(s.rows.suggestions ?? []).toEqual([]);
  });

  test('finds a text by its words, English or not, and by an extension\'s', async () => {
    const s = await site();
    expect((await get(s, 'work', 'ana', { language: 'fr', q: 'PANIER' })).body).toContain('site.cartEmpty');
    const page = await get(s, 'work', 'ana', { language: 'fr', q: 'or later' });
    await post(s, 'work', 'ana', { language: 'fr', q: 'or later' }, { ...formOf(page.body), t0: 'Payer. Ou non.' });
    expect(s.rows.suggestions).toMatchObject([{ file: 'bookings', text: 'Pay now. Or later.' }]);
    expect((await get(s, 'work', 'ana', { language: 'fr', q: 'zzz' })).body).toContain('No text says that');
  });

  test('may have only so many waiting', async () => {
    const s = await site();
    const form = formOf((await get(s, 'work', 'ana', SHOP)).body);
    s.rows.suggestions = Array.from({ length: 1000 }, (_, i) => ({ id: `w${i}`, key: `w${i}`, by: 'ana', language: 'de' }));
    expect((await post(s, 'work', 'ana', SHOP, { ...form, t0: 'Magasin <b>' })).body).toContain('1000 suggestions waiting');
    expect(s.rows.suggestions).toHaveLength(1000);
  });
});

describe('a reviewer', () => {
  const suggested = async (t0 = 'Magasin <b>') => {
    const s = await site();
    await post(s, 'work', 'ana', SHOP, { ...formOf((await get(s, 'work', 'ana', SHOP)).body), t0 });
    return { s, id: String(s.rows.suggestions![0]!.id) };
  };

  test('is only for the languages the owner named', async () => {
    const { s } = await suggested();
    expect((await get(s, 'review', 'ana', { language: 'fr' })).status).toBe(403);
    expect((await get(s, 'review', 'luc', { language: 'de' })).status).toBe(403);
    expect((await get(s, 'work', 'luc', { language: 'fr' })).body).toContain('waiting for a reviewer: 1');
    const page = (await get(s, 'review', 'luc', { language: 'fr' })).body;
    expect(page).toContain('Suggested by Ana');
    expect(page).toContain('Now, a draft by AI');
  });

  test('approves, changed or not; it is given to the repository without a name', async () => {
    const { s, id } = await suggested();
    const wrong = await post(s, 'review', 'luc', { language: 'fr' }, { id, do: 'approve', [`t${id}`]: 'Magasin' });
    expect(wrong.body).toContain('must keep the English&#39;s tags'.replace('&#39;', "'"));
    expect(s.rows.suggestions).toHaveLength(1);
    expect((await post(s, 'review', 'luc', { language: 'fr' }, { id, do: 'approve', [`t${id}`]: 'Le magasin <b>' })).headers.location).toContain('done=approved');
    expect(s.rows.suggestions).toEqual([]);
    expect(s.rows.translations).toMatchObject([{ state: 'approved', by: 'ana', reviewer: 'luc' }]);
    const given = await actions.exported({ query: { language: 'fr' } }, s.host);
    expect(given.body).toEqual({ language: 'fr', count: 1, offset: 0, messages: [{ file: 'core', id: 'admin.shop.title', english: { '': 'Shop <b>' }, words: { '': 'Le magasin <b>' } }] });
    expect((await actions.exported({ query: { language: 'xx' } }, s.host)).status).toBe(404);
    // Asked twice, it is gone, not kept again.
    expect((await post(s, 'review', 'luc', { language: 'fr' }, { id, do: 'approve' })).headers.location).toContain('done=gone');
    expect((await get(s, 'review', 'luc', { language: 'fr', done: 'gone' })).body).toContain('no longer waiting');
    // Someone else who says the same as what is reviewed sends nothing.
    const again = formOf((await get(s, 'work', 'ana', { ...SHOP, show: 'all' })).body);
    await post(s, 'work', 'ana', { ...SHOP, show: 'all' }, { ...again, ok0: 'yes' });
    expect(s.rows.suggestions).toEqual([]);
  });

  test('rejects', async () => {
    const { s, id } = await suggested();
    expect((await post(s, 'review', 'luc', { language: 'fr' }, { id, do: 'reject' })).headers.location).toContain('done=rejected');
    expect([s.rows.suggestions, s.rows.translations ?? []]).toEqual([[], []]);
  });

  test('their own work is reviewed at once, and lets go of what waited for it', async () => {
    const { s } = await suggested();
    const form = formOf((await get(s, 'work', 'luc', SHOP)).body);
    expect((await post(s, 'work', 'luc', SHOP, { ...form, ok0: 'yes', t1: 'Page de {name}' })).headers.location).toContain('saved=2&as=reviewed');
    expect(s.rows.translations).toMatchObject([{ by: '', reviewer: 'luc' }, { by: 'luc', reviewer: 'luc' }]);
    expect(s.rows.suggestions).toEqual([]);
    const all = (await get(s, 'work', 'luc', { ...SHOP, show: 'all' })).body;
    expect(all).toContain('Reviewed by people');
    // A page open since before says a text is right as it was: it is shown as it is now.
    expect((await post(s, 'work', 'luc', SHOP, { ...form, ok1: 'yes' })).body).toContain('changed by someone else');
  });

  test('is asked again when the English changes; a text that left comes back with it', async () => {
    const { s, id } = await suggested();
    await post(s, 'review', 'luc', { language: 'fr' }, { id, do: 'approve', [`t${id}`]: 'Magasin <b>' });
    const english = s.files['core/en.json'] as Record<string, string>;
    english['admin.shop.title'] = 'Your shop';
    await post(s, 'work', 'ana', SHOP, { ...formOf((await get(s, 'work', 'ana', SHOP)).body), t0: 'Pour {name}' });
    english['admin.shop.page'] = 'The page of {name}';
    await actions.bring({}, s.host);
    expect(s.rows.translations![0]!.state).toBe('changed');
    expect((await get(s, 'work', 'luc', SHOP)).body).toContain('The English changed since this was reviewed');
    expect((await get(s, 'review', 'luc', { language: 'fr' })).body).toContain('The English changed since this was suggested');
    expect((await actions.exported({ query: { language: 'fr' } }, s.host)).body).toMatchObject({ count: 0 });
    delete english['admin.shop.title'];
    delete english['admin.shop.page'];
    await actions.bring({}, s.host);
    expect(s.rows.translations![0]!.state).toBe('gone');
    // A suggestion for a text that left is shown, and approving it only lets it go.
    const waiting = String(s.rows.suggestions![0]!.id);
    expect((await get(s, 'review', 'luc', { language: 'fr' })).body).toContain('Not translated now');
    expect((await post(s, 'review', 'luc', { language: 'fr' }, { id: waiting, do: 'approve' })).headers.location).toContain('done=gone');
    english['admin.shop.title'] = 'Shop <b>';
    await actions.bring({}, s.host);
    expect(s.rows.translations![0]!.state).toBe('approved');
  });
});

test('a visitor who leaves takes what waited, and their name from what was approved', async () => {
  const s = await site();
  s.rows.suggestions = [{ id: '1', key: 'a', by: 'ana', language: 'fr' }, { id: '2', key: 'b', by: 'luc', language: 'fr' }];
  s.rows.translations = [{ id: '3', key: 'c', by: 'ana', reviewer: 'luc' }, { id: '4', key: 'd', by: 'luc', reviewer: 'ana' }];
  await actions.forget({}, s.host);
  expect(s.rows.suggestions).toHaveLength(2);
  await actions.forget({ id: 'ana' }, s.host);
  expect(s.rows.suggestions).toMatchObject([{ by: 'luc' }]);
  expect(s.rows.translations).toMatchObject([{ by: '', reviewer: 'luc' }, { by: 'luc', reviewer: '' }]);
  expect(await actions.mine({}, s.host)).toEqual({ rows: [], empty: '' });
  expect(await actions.data({}, s.host)).toEqual({});
});
