/**
 * The AI extension with the program (ADR 0027): its package installed and run
 * in its own process. Its own code is tested beside it, in
 * `ai/test/`.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { entryTextKeys, parseExtension } from '../uhlaka/src/core/index.ts';
import { extensionHost } from '../uhlaka/src/site/extensions.ts';
import { askDraft, keptDraft } from '../uhlaka/src/site/site-draft.ts';
import { Store } from '../uhlaka/src/site/store.ts';
import { packExtension } from '../uhlaka/tools/pack-extension.ts';
import { claude, page, site } from '../ai/test/answers.ts';

const dir = await mkdtemp(join(tmpdir(), 'uhlaka-ai-'));
afterAll(() => rm(dir, { recursive: true, force: true }));

describe('the package', () => {
  test('installs and translates a page in its own process, calling only Anthropic', async () => {
    const { file } = await packExtension(join(import.meta.dir, '..', 'ai'), dir);
    const text = await Bun.file(file).text();
    const { pkg, problems } = parseExtension(JSON.parse(text));
    expect(problems).toEqual([]);
    expect(pkg?.manifest.actions.map((a) => `${a.name}:${a.on}:${a.each}`)).toEqual(['write:block:null', 'translate:page:language', 'describe:page:null', 'title:page:null', 'pictures:block:null', 'library:media:null', 'check:null:null', 'similar:null:null', 'summary:null:null', 'site:null:null']);
    // The questions about conversations (ADR 0120 d7), and a site from its description (ADR 0157).
    expect(pkg?.manifest.answers.map((a) => `${a.question}:${a.action}`)).toEqual(['comment.check:check', 'conversation.similar:similar', 'conversation.summary:summary', 'site.draft:site']);
    expect(pkg?.manifest.actions.filter((a) => a.pictures).map((a) => a.name)).toEqual(['pictures', 'library']);
    const store = await Store.open(join(dir, 'site.db'));
    const called: string[] = [];
    const host = extensionHost(store, {
      fetch: async (url, init) => {
        called.push(url);
        const body = JSON.parse(String(init.body)) as { messages: { content: string }[] };
        const prompt = body.messages[0]?.content ?? '';
        const places = JSON.parse(prompt.slice(prompt.indexOf('['))) as { text: string }[];
        return Response.json(claude(places.map((p) => `ro:${p.text}`)));
      },
    });
    try {
      const offer = await host.offer(text);
      expect(offer.asks.secrets).toEqual(['Providers: API key']);
      await host.install(text, offer.sha256);
      await host.enable('ai', true);
      await store.saveExtensionRow('ai', 'providers', { name: 'Claude', kind: 'anthropic', model: '', api_key: 'sk-ant', base_url: '', default: true });
      const answer = (await host.run('ai', 'translate', { page, language: 'ro', site })) as { page: { title: string } };
      expect(answer.page.title).toBe('ro:About');
      expect(called).toEqual(['https://api.anthropic.com/v1/messages']);
      expect((await store.extensionRows('ai', 'usage')).map((r) => r.action)).toEqual(['translate']);
      // An entry's type fields that hold words are translated with it, and kept in its translation (ADR 0152 d5).
      await store.setSite({ name: 'Oak & Co', languages: ['ro'], types: [{ name: 'Recipes', id: 'recipes', fields: [{ key: 'ingredients', label: 'Ingredients', kind: 'longtext' }, { key: 'minutes', label: 'Minutes', kind: 'number' }, { key: 'photo', label: 'Photo', kind: 'image' }] }] });
      await store.saveEntry('recipes', { slug: 'bread', title: 'Bread', excerpt: 'Slow bread', blocks: [], fields: { ingredients: 'Flour, water', minutes: 90, photo: { src: '/media/b.jpg', alt: 'A loaf' } } });
      const type = (await store.site()).types.find((t) => t.id === 'recipes');
      const main = await store.entryDraft('recipes', 'bread');
      if (!type || !main) throw new Error('the recipe was not kept');
      const shown = await store.translateEntry('recipes', 'bread', 'ro');
      const texts = entryTextKeys(type, main);
      expect(texts).toEqual(['ingredients', 'photo.alt']);
      const entry = (await host.run('ai', 'translate', { page: shown?.post, language: 'ro', texts, site })) as { page: Record<string, unknown> };
      await store.fillEntryTranslation('recipes', 'bread', 'ro', { ...entry.page, slug: 'bread' });
      const kept = await store.entryDraft('recipes', 'bread');
      expect(kept?.translations?.ro).toMatchObject({ title: 'ro:Bread', excerpt: 'ro:Slow bread', values: { ingredients: 'ro:Flour, water', 'photo.alt': 'ro:A loaf' } });
      expect(kept?.fields.minutes).toBe(90);
      // A post that insults someone is held with why, through the program's question (ADR 0120 d7).
      const talking = extensionHost(store, { fetch: async () => Response.json(claude(['abuse', 'It insults another visitor.'])) });
      try {
        expect(await talking.ask('comment.check', { name: 'Bob', words: 'You idiot.', language: 'en', entry: '/blog/oak/', title: 'On oak' })).toEqual([{ answer: 'hold', by: 'AI writing', reason: 'It insults another visitor.' }]);
      } finally {
        talking.close();
      }
      // A site is written from its description, and is a draft until its owner takes it (ADR 0157).
      let asked = '';
      const site2 = { style: 'Studio', palette: 'honey', footer: 'Oak & Co', button: 'Ask', to: 'contact', phone: '0722 000 111', email: '', street: '', city: '', pages: [{ slug: '', title: 'Home', description: 'Oak tables made to measure.', menu: true, sections: [{ part: 'hero', title: 'Tables made to measure', text: 'From one oak.', button: 'Ask', to: 'contact', picture: '', items: [] }] }, { slug: 'contact', title: 'Contact', description: '', menu: true, sections: [{ part: 'contact', title: 'Write to us', text: '', button: '', to: '', picture: '', items: [] }] }] };
      const writing = extensionHost(store, { fetch: async (_url, init) => ((asked = String(init.body)), Response.json(claude(JSON.stringify(site2)))) });
      try {
        expect(await writing.drafter.who()).toBe('AI writing');
        const { written } = await askDraft(store, writing.drafter, [], { description: 'We make oak tables to measure, for homes in Cluj.', change: '' });
        await written;
        const kept = await keptDraft(store);
        expect(kept?.error).toBe('');
        expect(kept?.draft?.pages.map((p) => p.title)).toEqual(['Home', 'Contact']);
        // The phone number is the model's own: the description says none.
        expect(kept?.draft?.phone).toBe('');
        expect(asked).toContain('We make oak tables');
        expect((await store.pages()).map((p) => p.slug)).not.toContain('contact');
      } finally {
        writing.close();
      }
    } finally {
      host.close();
      store.close();
    }
  }, 30_000);
});
