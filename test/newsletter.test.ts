/**
 * Newsletter, the extension, with the program (ADR 0115): its manifest read
 * as the program reads it, its package installed and turned on, the type of
 * issues made with the Sign up block on its page; a visitor signs up and
 * confirms by the button of the page "Confirm" links to; an issue published
 * goes to them with its words and the headers that let a mail program
 * unsubscribe, which posts and leaves; with neither the shop nor visitor
 * accounts on. Its own code is tested beside it, in `newsletter/test/`.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import manifest from '../newsletter/manifest.json';
import { EXTENSION_FORMAT, extensionAsks, parseExtension } from '../uhlaka/src/core/index.ts';
import { extensionHost } from '../uhlaka/src/site/extensions.ts';
import type { Mail } from '../uhlaka/src/site/mail.ts';
import { startRuntime } from '../uhlaka/src/site/runtime.ts';
import { startEditor } from '../uhlaka/src/site/server.ts';
import { Store } from '../uhlaka/src/site/store.ts';
import plain from '../uhlaka/styles/plain.json';
import { packExtension } from '../uhlaka/tools/pack-extension.ts';

const dir = await mkdtemp(join(tmpdir(), 'uhlaka-newsletter-'));
afterAll(() => rm(dir, { recursive: true, force: true }));

async function until<T>(read: () => Promise<T>, ok: (value: T) => boolean): Promise<T> {
  let value = await read();
  for (let i = 0; i < 200 && !ok(value); i++) {
    await Bun.sleep(30);
    value = await read();
  }
  return value;
}

/** The first form on a page a route answered: where it posts, and its values. */
function firstPost(html: string): { action: string; values: Record<string, string> } {
  const posted = /<form method="post" action="([^"]+)"[^>]*>((?:<input[^>]+>)+)/.exec(html)!;
  return { action: posted[1]!.replace(/&amp;/g, '&'), values: Object.fromEntries([...posted[2]!.matchAll(/name="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1]!, m[2]!])) };
}

describe('the manifest', () => {
  test('is read whole: a dated type of issues, the block Sign up, Subscribers under People', () => {
    const { pkg, problems } = parseExtension({ format: EXTENSION_FORMAT, manifest, code: 'export const actions = {};' });
    expect(problems).toEqual([]);
    const m = pkg!.manifest;
    expect(m.types.map((t) => [t.trait, t.dated, t.sells, t.fields.map((f) => f.key), t.page])).toEqual([['issue', true, false, ['keep', 'list', 'send_at'], ['header', 'body', 'block:join']]]);
    expect(m.blocks[0]!.fields.map((f) => [f.key, f.kind, f.required])).toEqual([
      ['email', 'email', true],
      ['name', 'text', false],
      ['consent', 'consent', true],
    ]);
    expect(m.views.map((v) => [v.id, v.place, v.type])).toEqual([
      ['newsletter.subscribers', 'people', 'tabs'],
      ['newsletter.settings', 'settings', 'form'],
      ['newsletter.report', 'stats', 'report'],
    ]);
    expect(m.jobs).toEqual([
      { action: 'send', everyMinutes: 1 },
      { action: 'ask', everyMinutes: 1 },
      { action: 'tick', everyMinutes: 60 },
    ]);
    expect(extensionAsks(m)).toMatchObject({ types: ['Newsletter'], routes: ['/_/x/newsletter/join', '/_/x/newsletter/confirm', '/_/x/newsletter/leave'] });
  });
});

describe('a site with a newsletter', () => {
  test('signed up and confirmed by a button; an issue published is sent with its words and a one-click unsubscribe', async () => {
    const store = await Store.open(join(dir, 'site.db'));
    await store.setSiteStyle(plain);
    await store.publishSiteStyle();
    await store.setSite({ name: 'Pottery', url: 'https://example.com', language: 'en', languages: [] });
    await store.savePage({ slug: '', title: 'Home', blocks: [] });
    await store.publish('');
    const sent: Mail[] = [];
    const mailer = async (mail: Mail) => void sent.push({ ...mail, subject: mail.subject.replace(/ /g, ' '), text: mail.text.replace(/ /g, ' ') });

    const { file } = await packExtension('newsletter', dir);
    const pkg = await Bun.file(file).text();
    const host = extensionHost(store, { log: () => {} });
    await host.install(pkg, (await host.offer(pkg)).sha256);
    await host.enable('newsletter', true, { issue: { name: 'Letters', singular: 'Letter' } });
    const letters = (await store.site()).types.find((t) => t.trait === 'newsletter/issue')!;
    expect([letters.path, letters.dated]).toEqual(['letters', true]);
    const joinId = (await store.publishedTemplate(letters.id))!.find((b) => b.type === 'extension')!.id;

    const runtime = startRuntime(store, { listen: false, log: () => {}, mailer, from: 'site@example.com', extensions: host });
    const go = (method: string, path: string, fields?: Record<string, string>) =>
      runtime.fetch(new Request(`https://example.com${path}`, { method, redirect: 'manual', headers: fields ? { 'content-type': 'application/x-www-form-urlencoded' } : {}, body: fields ? new URLSearchParams(fields).toString() : undefined }));
    const subscribers = () => store.extensionRows('newsletter', 'subscribers');
    const unlisten = host.listen();
    try {
      await store.saveEntry(letters.id, { slug: 'first', title: 'First letter', date: '2026-12-01', blocks: [], fields: { keep: true } });
      await store.publishEntry(letters.id, 'first');
      const page = await (await go('GET', '/letters/first/')).text();
      expect(page).toContain('data-extension-block="newsletter/join"');

      // Signing up: the address waits, and "Confirm" goes to it, with neither the shop nor accounts on.
      const joined = await go('POST', '/_/x/newsletter/join', { block: 'join', form: joinId, back: '/letters/first/', email: 'Ana@Example.com', name: 'Ana', consent: 'yes' });
      const answer = await joined.text();
      expect(answer).toContain('Check your inbox');
      expect((await subscribers())[0]).toMatchObject({ email: 'ana@example.com', state: 'waiting' });
      await runtime.chores(new Date(Date.now() + 1000));
      const confirm = sent.find((m) => m.subject === 'Confirm your subscription to Pottery')!;
      expect(confirm.to).toBe('ana@example.com');
      const link = new URL(/https:\/\/\S+/.exec(confirm.text)![0]);
      expect(link.pathname).toBe('/_/x/newsletter/confirm');

      // Opened: nothing changes; its button confirms.
      const shown = await (await go('GET', `${link.pathname}${link.search}`)).text();
      expect((await subscribers())[0]!.state).toBe('waiting');
      const button = firstPost(shown);
      expect(await (await go('POST', button.action, button.values)).text()).toContain('You are subscribed');
      expect((await subscribers())[0]!.state).toBe('confirmed');

      // The first letter was kept off the e-mail; the next is sent.
      expect(await store.extensionRows('newsletter', 'issues')).toEqual([]);
      await store.saveEntry(letters.id, { slug: 'december', title: 'December at the studio', date: '2026-12-05', blocks: [{ id: 'b_t1', type: 'text', content: { body: [{ type: 'paragraph', children: [{ text: 'The kiln is fixed.' }] }] } }] });
      await store.publishEntry(letters.id, 'december');
      const issues = await until(() => store.extensionRows('newsletter', 'issues'), (r) => r.length === 1);
      expect(issues[0]).toMatchObject({ key: `${letters.id}/december`, state: 'sending' });
      expect(await host.jobs(new Date(Date.now() + 120_000))).toContain('newsletter.send');
      expect((await store.extensionRows('newsletter', 'issues'))[0]).toMatchObject({ state: 'sent', sent: 1 });
      await runtime.chores(new Date(Date.now() + 2000));
      const issue = sent.find((m) => m.subject === 'December at the studio')!;
      expect(issue.to).toBe('ana@example.com');
      expect(issue.text).toStartWith('The kiln is fixed.\n\n—\nRead it on Pottery: https://example.com/letters/december/');
      expect(issue.unsubscribe).toStartWith('https://example.com/_/x/newsletter/leave?s=');
      expect(issue.text).toContain(issue.unsubscribe!);

      // The mail program's own Unsubscribe: a post with nothing but its words.
      const leave = new URL(issue.unsubscribe!);
      expect(await (await go('POST', `${leave.pathname}${leave.search}`, { 'List-Unsubscribe': 'One-Click' })).text()).toContain('You left the newsletter');
      expect((await subscribers())[0]).toMatchObject({ email: 'ana@example.com', state: 'left', name: '' });
      expect(await store.extensionRows('newsletter', '~addresses')).toEqual([]);

      // A list from another service (ADR 0159): asked once, and a subscriber only by the button.
      const editor = await startEditor(store, { listen: false, log: () => {} });
      const bring = (people: unknown[]) => editor.fetch(new Request('http://127.0.0.1:4321/api/extensions/newsletter/run/bring', { method: 'POST', headers: { host: '127.0.0.1:4321', 'x-uhlaka-token': editor.token, 'content-type': 'application/json' }, body: JSON.stringify({ people, file: 'audience.csv', agreed: true }) }));
      const brought = await bring([{ email: 'dan@example.com', name: 'Dan' }, { email: 'eva@example.com' }, { email: 'ana@example.com' }]);
      expect(await brought.json()).toMatchObject({ added: 2 });
      expect((await subscribers()).map((r) => [r.email, r.state]).sort()).toEqual([['ana@example.com', 'left'], ['dan@example.com', 'brought'], ['eva@example.com', 'brought']]);
      expect(await host.jobs(new Date(Date.now() + 240_000))).toContain('newsletter.ask');
      await runtime.chores(new Date(Date.now() + 3000));
      const keep = sent.filter((m) => m.subject === 'Do you still want the newsletter of Pottery?');
      expect(keep.map((m) => m.to).sort()).toEqual(['dan@example.com', 'eva@example.com']);
      const agree = new URL(/https:\/\/\S+\/confirm\S*/.exec(keep.find((m) => m.to === 'dan@example.com')!.text)![0]);
      const yes = firstPost(await (await go('GET', `${agree.pathname}${agree.search}`)).text());
      expect(await (await go('POST', yes.action, yes.values)).text()).toContain('You are subscribed');

      await store.saveEntry(letters.id, { slug: 'january', title: 'January', date: '2026-12-06', blocks: [{ id: 'b_t2', type: 'text', content: { body: [{ type: 'paragraph', children: [{ text: 'Glazes.' }] }] } }] });
      await store.publishEntry(letters.id, 'january');
      await until(() => store.extensionRows('newsletter', 'issues'), (r) => r.length === 2);
      await host.jobs(new Date(Date.now() + 400_000));
      await runtime.chores(new Date(Date.now() + 4000));
      expect(sent.filter((m) => m.subject === 'January').map((m) => m.to)).toEqual(['dan@example.com']);
    } finally {
      unlisten();
      host.close();
      runtime.stop();
    }
  });
});
