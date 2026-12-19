/**
 * Courses, the extension, with the program (ADR 0089 step 6): its manifest
 * read as the program reads it, its package installed and turned on, the two
 * types made with their fields and parts, the lessons for those enrolled,
 * and a learner who starts a course, marks its lessons done and finds it in
 * My account. Its own code is tested beside it, in `courses/test/`.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import manifest from '../courses/manifest.json';
import { blocksText, describeBlocks, EXTENSION_FORMAT, extensionAsks, markTest, normalizeBlocks, parseExtension, testPass, testQuestions, traitPartShown, withoutRightAnswers } from '../uhlaka/src/core/index.ts';
import { extensionHost } from '../uhlaka/src/site/extensions.ts';
import type { Mail } from '../uhlaka/src/site/mail.ts';
import { startRuntime } from '../uhlaka/src/site/runtime.ts';
import { Store } from '../uhlaka/src/site/store.ts';
import plain from '../uhlaka/styles/plain.json';
import { packExtension } from '../uhlaka/tools/pack-extension.ts';

const dir = await mkdtemp(join(tmpdir(), 'uhlaka-courses-'));
afterAll(() => rm(dir, { recursive: true, force: true }));

describe('the manifest', () => {
  test('is read whole, in the fifth format, and says where it shows', async () => {
    const { pkg, problems } = parseExtension({ format: EXTENSION_FORMAT, manifest, code: 'export const actions = {};' });
    expect(problems).toEqual([]);
    const m = pkg!.manifest;
    expect(m.types.map((t) => [t.trait, t.guarded, t.fields.map((f) => f.key), t.parts.map((p) => p.id)])).toEqual([
      ['course', false, ['lessons', 'bought'], ['progress', 'lessons']],
      ['lesson', true, ['course', 'minutes', 'test'], ['where', 'around']],
    ]);
    expect(m.blocks.map((b) => [b.name, b.group])).toEqual([
      ['enrol', 'learning'],
      ['done', 'learning'],
      ['test', 'learning'],
      ['mine', 'learning'],
    ]);
    expect(m.blocks.find((b) => b.name === 'test')?.asks).toBe('questions');
    expect(m.types[1]!.page).toEqual(['header', 'trait:where', 'body', 'block:done', 'trait:around']);
    expect(m.answers.map((a) => a.question)).toEqual(['access.check', 'account.section', 'account.data']);
    // A page that names what is neither a part nor one of its blocks is refused.
    const wrong = { ...manifest, types: [{ ...manifest.types[0], page: ['header', 'block:nowhere', 'trait:nothing', 'sidebar'] }, manifest.types[1]] };
    const said = parseExtension({ format: EXTENSION_FORMAT, manifest: wrong, code: 'export const actions = {};' }).problems.filter((p) => p.startsWith('types.course.page'));
    expect(said).toHaveLength(3);
    expect(extensionAsks(m)).toMatchObject({ types: ['Courses', 'Lessons'], routes: ['/_/x/courses/enrol', '/_/x/courses/done', '/_/x/courses/test', '/_/x/courses/certificate'] });
  });
});

describe('the lessons\' part, filled from one side only', () => {
  test('a course with no lessons named lists those that name it; a lesson with no course has the one that lists it', () => {
    const lessons = { id: 'lessons', name: 'Lessons', singular: 'Lesson', path: 'lessons', dated: false, categories: false, feed: false, fields: [{ key: 'course', label: 'Course', kind: 'entries' as const, to: 'courses' }] };
    const courses = { id: 'courses', name: 'Courses', singular: 'Course', path: 'courses', dated: false, categories: false, feed: false, fields: [{ key: 'lessons', label: 'Lessons', kind: 'entries' as const, to: 'lessons', many: true as const }] };
    const post = (slug: string, fields: Record<string, unknown>) => ({ slug, title: slug, date: '', description: '', blocks: [], fields }) as never;
    const lists = {
      lessons: { type: lessons, entries: [post('a', { course: ['empty'] }), post('b', {}), post('c', {})] },
      courses: { type: courses, entries: [post('full', { lessons: ['c', 'b'] }), post('empty', {})] },
    };
    expect(traitPartShown({ shows: 'links', field: 'lessons' }, courses, post('empty', {}), lists)?.entries.map((e) => e.slug)).toEqual(['a']);
    const around = traitPartShown({ shows: 'siblings', field: 'course' }, lessons, post('b', {}), lists);
    expect([around?.previous?.slug, around?.next?.slug]).toEqual(['c', undefined]);
  });
});

describe('a Test', () => {
  const written = normalizeBlocks([
    {
      type: 'extension',
      content: { block: 'courses/test', questions: [{ question: 'What is fired?', answers: '*Clay\nWool' }, { question: 'Which glaze?', answers: '* Ash\nNone\n*Salt' }, { question: 'No right one', answers: 'A\nB' }], pass: 50 },
    },
    { type: 'extension', content: { block: 'courses/done' } },
  ]).blocks;

  test('keeps its questions, and knows which answers are right; a block that is no Test keeps none', () => {
    const content = written[0]!.content;
    expect(testQuestions(content)).toEqual([
      { question: 'What is fired?', answers: ['Clay', 'Wool'], right: [0] },
      { question: 'Which glaze?', answers: ['Ash', 'None', 'Salt'], right: [0, 2] },
    ]);
    expect(testPass(content)).toBe(50);
    expect(testPass({})).toBe(100);
    expect(written[1]!.content).toEqual({ block: 'courses/done', title: '', intro: '' });
  });

  test('is marked right only for exactly the right answers, and its data never says which they are', () => {
    const questions = testQuestions(written[0]!.content);
    const picked = (chosen: Record<string, string[]>) => (key: string) => chosen[key] ?? [];
    expect(markTest(questions, 50, picked({ q0: ['0'], q1: ['0', '2'] }))).toEqual({ score: 100, pass: 50, passed: true, right: [true, true] });
    expect(markTest(questions, 50, picked({ q0: ['0'], q1: ['0'] }))).toEqual({ score: 50, pass: 50, passed: true, right: [true, false] });
    expect(markTest(questions, 100, picked({ q0: ['1', '9', 'x'] })).passed).toBe(false);
    expect(markTest([], 0, picked({})).passed).toBe(false);
    expect(JSON.stringify(withoutRightAnswers(written))).not.toContain('*');
  });

  test('never says which answers are right in the words a page shows elsewhere: its description, excerpt or search', () => {
    // The page has no description of its own, so the site writes one from its blocks.
    const description = describeBlocks(written);
    expect(description).toContain('What is fired?');
    expect(description).not.toContain('*');
    expect(blocksText(written, Number.POSITIVE_INFINITY)).not.toContain('*');
    // Inside a container too.
    const nested = normalizeBlocks([{ type: 'group', content: {}, children: [written[0]] }]).blocks;
    expect(describeBlocks(nested)).toContain('Which glaze?');
    expect(describeBlocks(nested)).not.toContain('*');
  });
});

describe('a site with courses', () => {
  test('a learner starts a course, marks its lessons done, and finds it in My account', async () => {
    const store = await Store.open(join(dir, 'site.db'));
    await store.setSiteStyle(plain);
    await store.publishSiteStyle();
    await store.setSite({ name: 'Atelier', url: 'https://example.com', language: 'en', languages: [] });
    await store.setVisitorSettings({ on: true, signup: 'open' });
    await store.savePage({ slug: '', title: 'Home', blocks: [] });
    await store.publish('');
    const { file } = await packExtension('courses', dir);
    const pkg = await Bun.file(file).text();
    const host = extensionHost(store);
    await host.install(pkg, (await host.offer(pkg)).sha256);
    await host.enable('courses', true, { course: { name: 'Workshops', singular: 'Workshop' } });
    host.close();

    // The two types, named by the owner or as proposed, with the trait's fields and parts; the lessons for those enrolled.
    const types = (await store.site()).types;
    const workshops = types.find((t) => t.trait === 'courses/course')!;
    const lessons = types.find((t) => t.trait === 'courses/lesson')!;
    expect([workshops.path, lessons.path]).toEqual(['workshops', 'lessons']);
    expect(lessons.fields.map((f) => [f.key, f.kind, f.to])).toEqual([
      ['course', 'entries', 'workshops'],
      ['minutes', 'number', undefined],
      ['test', 'yesno', undefined],
    ]);
    expect((await store.audiences()).types[lessons.id]).toEqual({ who: 'extension', extension: 'courses' });
    expect((await store.audiences()).types[workshops.id]).toBeUndefined();

    // Their pages come ready-made: the buttons are on them from the start.
    const lessonPage = (await store.publishedTemplate(lessons.id))!;
    expect(lessonPage.map((b) => (b.type === 'entry' ? b.content.part : b.content.block))).toEqual(['header', 'trait:where', 'body', 'courses/done', 'trait:around']);
    const doneId = lessonPage[3]!.id;
    const startId = (await store.publishedTemplate(workshops.id))!.find((b) => b.type === 'extension')!.id;

    await store.saveEntry(lessons.id, { slug: 'clay', title: 'Clay', blocks: [], fields: {} });
    await store.publishEntry(lessons.id, 'clay');
    // The wheel has a test, which must be passed.
    const test = { id: 'b_test', type: 'extension', content: { block: 'courses/test', title: 'Check', questions: [{ question: 'What turns?', answers: 'The kiln\n*The wheel' }] } };
    await store.saveEntry(lessons.id, { slug: 'wheel', title: 'The wheel', blocks: [test], fields: { test: true } });
    await store.publishEntry(lessons.id, 'wheel');
    await store.saveEntry(workshops.id, { slug: 'pottery', title: 'Pottery', fields: { lessons: ['clay', 'wheel'] }, blocks: [] });
    await store.publishEntry(workshops.id, 'pottery');

    const sent: Mail[] = [];
    const runtime = startRuntime(store, { listen: false, log: () => {}, mailer: async (mail) => void sent.push(mail), from: 'site@example.com' });
    let cookie = '';
    const go = async (method: string, path: string, fields?: Record<string, string>): Promise<Response> => {
      const response = await runtime.fetch(
        new Request(`https://example.com${path}`, { method, redirect: 'manual', headers: { ...(cookie ? { cookie } : {}), ...(fields ? { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://example.com' } : {}) }, body: fields ? new URLSearchParams(fields).toString() : undefined }),
      );
      const set = response.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0] as string;
      return response;
    };
    try {
      // The course is for everyone, with its lessons listed and the button to start; a lesson asks to sign in.
      const course = await (await go('GET', '/workshops/pottery/')).text();
      expect(course).toContain('<a href="/lessons/clay/">');
      expect(course).toContain('data-extension-block="courses/enrol"');
      expect((await go('GET', '/lessons/clay/')).status).toBe(403);
      const asked = await go('POST', '/_/x/courses/enrol', { back: '/workshops/pottery/', block: 'enrol', form: startId });
      expect(asked.status).toBe(200);
      expect(await asked.text()).toContain('Sign in first');

      await go('POST', '/_/account/signup', { name: 'Ana', email: 'ana@example.com', password: 'long enough pass', consent: 'yes' });
      await runtime.chores(new Date());
      const k = /\/_\/account\/link\?k=([A-Za-z0-9_-]+)/.exec(sent[0]?.text ?? '')?.[1] as string;
      await go('POST', '/_/account/link', { k });

      // Started: straight to the first lesson, and told by e-mail.
      const started = await go('POST', '/_/x/courses/enrol', { back: '/workshops/pottery/', block: 'enrol', form: startId });
      expect([started.status, started.headers.get('location')]).toEqual([303, '/lessons/clay/']);
      const clay = await go('GET', '/lessons/clay/');
      expect(clay.status).toBe(200);
      const lesson = await clay.text();
      expect(lesson).toContain('Lesson 1 of 2');
      expect(lesson).toContain('rel="next" href="/lessons/wheel/"');
      expect(lesson).toContain('data-extension-block="courses/done"');
      expect(lesson).toContain('<input type="hidden" name="back" value="/lessons/clay/"');

      const marked = await go('POST', '/_/x/courses/done', { back: '/lessons/clay/', block: 'done', form: doneId });
      expect(marked.headers.get('location')).toBe('/lessons/wheel/');
      expect(await (await go('GET', '/lessons/clay/')).text()).toContain('This lesson is done');
      // The wheel's test: drawn without saying which answer is right, marked by the site.
      const wheel = await (await go('GET', '/lessons/wheel/')).text();
      expect(wheel).toContain('<legend>What turns?</legend>');
      expect(wheel).toContain('type="radio" name="q0" value="1"');
      expect(wheel).not.toContain('*The wheel');
      const refused = await go('POST', '/_/x/courses/done', { back: '/lessons/wheel/', block: 'done', form: doneId });
      expect(await refused.text()).toContain('Pass the test first');
      const wrong = await go('POST', '/_/x/courses/test', { back: '/lessons/wheel/', block: 'test', form: 'b_test', q0: '0' });
      expect(await wrong.text()).toContain('You got 0% of the answers right; 100% is needed.');
      // A Test that is not where it says is not marked.
      const lost = await go('POST', '/_/x/courses/test', { back: '/lessons/wheel/', block: 'test', form: doneId, q0: '1' });
      expect(lost.headers.get('location')).toBe(`/lessons/wheel/#f-${doneId}-failed`);
      const right = await go('POST', '/_/x/courses/test', { back: '/lessons/wheel/', block: 'test', form: 'b_test', q0: '1' });
      expect(await right.text()).toContain('You passed');

      const account = await (await go('GET', '/_/account')).text();
      expect(account).toContain('<h2>My courses</h2>');
      expect(account).toContain('<a href="/_/x/courses/certificate?course=pottery">Pottery</a> · <span class="account-state">Finished</span>');
      const certificate = await (await go('GET', '/_/x/courses/certificate?course=pottery')).text();
      expect(certificate).toContain('This is to certify that Ana finished the course “Pottery” on Atelier');
      // What she downloads holds what Courses keeps of her.
      const data = (await (await go('GET', '/_/account/data')).json()) as { extensions: { courses: { lessonsDone: unknown[]; tests: { score: number; passed: boolean }[] } } };
      expect(data.extensions.courses.lessonsDone).toHaveLength(2);
      expect(data.extensions.courses.tests).toMatchObject([{ score: 100, passed: true }]);
      // The owner sees her courses on her line in People → Visitors.
      const ask = async (path: string) => {
        const at = new URL(`https://example.com${path}`);
        return (await runtime.visitors.admin(new Request(at), at, {} as never, {})).json();
      };
      const ana = ((await ask('/api/visitors')) as { visitors: { id: string; email: string }[] }).visitors.find((v) => v.email === 'ana@example.com')!;
      const url = new URL(`https://example.com/api/visitors/sections?id=${ana.id}&l=en`);
      const shown = (await (await runtime.visitors.admin(new Request(url), url, {} as never, {})).json()) as { sections: { id: string; rows: { state: string }[] }[] };
      expect(shown.sections).toMatchObject([{ id: 'courses/section', rows: [{ state: 'Finished' }] }]);
      await runtime.chores(new Date());
      expect(sent.map((m) => m.subject)).toEqual(expect.arrayContaining(['You are enrolled on Atelier', 'You finished a course on Atelier']));
    } finally {
      await store.close();
    }
  }, 30000);
});
