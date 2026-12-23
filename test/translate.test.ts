/**
 * Translate, the extension, with the program (ADR 0164): its manifest read
 * as the program reads it, packed, installed and run in its own process; a
 * volunteer signs up and suggests, a reviewer the owner named approves, and
 * the approved words are given back. Its own code is tested in `translate/test/`.
 */
import { afterAll, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import manifest from '../translate/manifest.json';
import { rowsOf } from '../translate/index.ts';
import { EXTENSION_FORMAT, extensionAsks, parseExtension } from '../uhlaka/src/core/index.ts';
import { extensionHost } from '../uhlaka/src/site/extensions.ts';
import type { Mail } from '../uhlaka/src/site/mail.ts';
import { startRuntime } from '../uhlaka/src/site/runtime.ts';
import { Store } from '../uhlaka/src/site/store.ts';
import plain from '../uhlaka/styles/plain.json';
import { packExtension } from '../uhlaka/tools/pack-extension.ts';

const dir = await mkdtemp(join(tmpdir(), 'uhlaka-translate-'));
afterAll(() => rm(dir, { recursive: true, force: true }));

test('the manifest is read whole, and calls GitHub\'s public files only', () => {
  const { pkg, problems } = parseExtension({ format: EXTENSION_FORMAT, manifest, code: 'export const actions = {};' });
  expect(problems).toEqual([]);
  expect(pkg!.manifest.egress).toEqual(['raw.githubusercontent.com']);
  expect(extensionAsks(pkg!.manifest)).toMatchObject({ routes: ['/_/x/translate/languages', '/_/x/translate/work', '/_/x/translate/review', '/_/x/translate/export'] });
});

test('a volunteer suggests, a reviewer approves, the words are given back', async () => {
  const store = await Store.open(join(dir, 'site.db'));
  await store.setSiteStyle(plain);
  await store.publishSiteStyle();
  await store.setSite({ name: 'Uhlaka', url: 'https://example.com', language: 'en', languages: [] });
  await store.setVisitorSettings({ on: true, signup: 'open' });
  await store.savePage({ slug: '', title: 'Home', blocks: [] });
  await store.publish('');
  const { file } = await packExtension('translate', dir);
  const pkg = await Bun.file(file).text();
  const host = extensionHost(store);
  await host.install(pkg, (await host.offer(pkg)).sha256);
  await host.enable('translate', true);
  host.close();
  // The texts, as `bring` keeps them: no call to GitHub from a test.
  for (const row of [...rowsOf('en', 'core', { 'admin.a.hello': 'Hello, {name}', 'admin.a.save': 'Save' }), ...rowsOf('fr', 'core', { 'admin.a.hello': 'Salut, {name}', 'admin.a.save': 'Enregistrer' })]) await store.saveExtensionRow('translate', 'texts', row, null, new Date(), ['key']);
  await store.saveExtensionRow('translate', 'languages', { code: 'fr', name: 'Français', total: 2, translated: 2 }, null, new Date(), ['code']);
  await store.saveExtensionRow('translate', 'reviewers', { email: 'luc@example.com', languages: 'fr' }, null, new Date(), []);

  const sent: Mail[] = [];
  const runtime = startRuntime(store, { listen: false, log: () => {}, mailer: async (mail) => void sent.push(mail), from: 'site@example.com' });
  const browser = () => {
    let cookie = '';
    return async (method: string, path: string, fields?: Record<string, string>, origin = 'https://example.com'): Promise<Response> => {
      const response = await runtime.fetch(new Request(`https://example.com${path}`, { method, redirect: 'manual', headers: { ...(cookie ? { cookie } : {}), ...(fields ? { 'content-type': 'application/x-www-form-urlencoded', origin } : {}) }, body: fields ? new URLSearchParams(fields).toString() : undefined }));
      const set = response.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0] as string;
      return response;
    };
  };
  const join_ = async (name: string) => {
    const go = browser();
    sent.length = 0;
    await go('POST', '/_/account/signup', { name, email: `${name.toLowerCase()}@example.com`, password: 'long enough pass', consent: 'yes' });
    await runtime.chores(new Date());
    await go('POST', '/_/account/link', { k: /\/_\/account\/link\?k=([A-Za-z0-9_-]+)/.exec(sent.map((m) => (m.to === `${name.toLowerCase()}@example.com` ? m.text : '')).join())?.[1] as string });
    return go;
  };
  const marks = (html: string) => Object.fromEntries([...html.matchAll(/<input type="hidden" name="([mh]\d+)" value="([^"]*)"/g)].map((m) => [m[1]!, m[2]!.replace(/&quot;/g, '"')]));
  try {
    const listed = await browser()('GET', '/_/x/translate/languages');
    expect(listed.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(await listed.text()).toContain('Français');

    const work = '/_/x/translate/work?language=fr&file=core&section=admin.a';
    const ana = await join_('Ana');
    const form = { ...marks(await (await ana('GET', work)).text()), t0: 'Bonjour, {name}', t1: 'Enregistrer' };
    expect((await ana('POST', work, form, 'https://evil.test')).status).toBe(403);
    const sentBack = await ana('POST', work, form);
    expect([sentBack.status, sentBack.headers.get('location')]).toEqual([303, '/_/x/translate/work?language=fr&file=core&section=admin.a&saved=1&as=sent']);
    expect((await ana('GET', '/_/x/translate/review?language=fr')).status).toBe(403);
    expect(await (await ana('GET', '/_/account')).text()).toContain('My translations');

    const luc = await join_('Luc');
    const waiting = await (await luc('GET', '/_/x/translate/review?language=fr')).text();
    expect(waiting).toContain('Suggested by Ana');
    const id = /name="id" value="([^"]+)"/.exec(waiting)![1]!;
    expect((await luc('POST', '/_/x/translate/review?language=fr', { id, do: 'approve', [`t${id}`]: 'Bonjour, {name}' })).headers.get('location')).toContain('done=approved');
    const given = (await (await browser()('GET', '/_/x/translate/export?language=fr')).json()) as { count: number; messages: unknown[] };
    expect(given).toMatchObject({ count: 1, messages: [{ file: 'core', id: 'admin.a.hello', words: { '': 'Bonjour, {name}' } }] });
    expect(JSON.stringify(given)).not.toContain('Ana');
  } finally {
    await store.close();
  }
}, 30_000);
