/**
 * The Courses extension's own code (ADR 0089 step 6), on the SDK's test
 * host: who may see a lesson, enrolling (free, by "Start this course", by an
 * order paid, by an account made after the order), "Mark as done" and the
 * course finished, the learner's rows, the admin's columns, the report, and
 * a visitor forgotten.
 */
import { describe, expect, test } from 'bun:test';
import { testHost } from '@uhlaka/sdk';
import { actions, certificateOf, courseOf, lessonsOf, wordsFor } from '../index.ts';
import { ANA, entries, ORDER } from './answers.ts';

const fresh = (more: Parameters<typeof testHost>[0] = {}) => testHost({ entries: entries(), members: [{ ...ANA, levels: [] }], unique: { enrolments: ['key'], progress: ['key'] }, ...more });

describe('a course and its lessons', () => {
  test('the order is the one the course keeps; either side may be filled alone', () => {
    const { course: [pottery, weaving], lesson } = entries() as { course: ReturnType<typeof entries>['course']; lesson: ReturnType<typeof entries>['lesson'] };
    expect(lessonsOf(pottery!, lesson).map((l) => l.slug)).toEqual(['clay', 'wheel', 'glaze']);
    // Weaving's "Lessons" are empty: the lesson that names it is its lesson.
    expect(lessonsOf(weaving!, lesson).map((l) => l.slug)).toEqual(['loom']);
    // "Glaze" names no course: it is in the one whose "Lessons" hold it.
    expect(courseOf(lesson.find((l) => l.slug === 'glaze')!, [pottery!, weaving!])?.slug).toBe('pottery');
    expect(courseOf(lesson.find((l) => l.slug === 'loom')!, [pottery!, weaving!])?.slug).toBe('weaving');
  });
});

describe('who may see a lesson', () => {
  test('a free course enrols the learner the first time; one bought is only for its buyers', async () => {
    const { host, rows } = fresh();
    expect(await actions.allowed({ visitor: '', entry: 'clay', trait: 'lesson' }, host)).toEqual({ allowed: false });
    expect(await actions.allowed({ visitor: 'v1', entry: 'clay', trait: 'lesson' }, host)).toEqual({ allowed: true });
    expect(rows.enrolments).toMatchObject([{ visitor: 'v1', course: 'pottery', via: 'free', key: 'v1:pottery' }]);
    // Asked again, nothing new is kept.
    await actions.allowed({ visitor: 'v1', entry: 'wheel', trait: 'lesson' }, host);
    expect(rows.enrolments).toHaveLength(1);
    // Weaving is only for those who bought it.
    expect(await actions.allowed({ visitor: 'v1', entry: 'loom', trait: 'lesson' }, host)).toEqual({ allowed: false });
    expect(await actions.allowed({ visitor: 'v1', entry: 'weaving', trait: 'course' }, host)).toEqual({ allowed: false });
    // A lesson in no course is for anyone signed in; one that is not there, for nobody.
    expect(await actions.allowed({ visitor: 'v1', entry: 'alone', trait: 'lesson' }, host)).toEqual({ allowed: true });
    expect(await actions.allowed({ visitor: 'v1', entry: 'gone', trait: 'lesson' }, host)).toEqual({ allowed: false });
  });
});

describe('"Start this course" and "Mark as done"', () => {
  test('ask the visitor to sign in first, and say a page that is no course', async () => {
    const { host } = fresh();
    const out = (await actions.enrol({ visitor: null, page: '/courses/pottery/' }, host)) as { page: { title: string; blocks: { content: { items?: { action: { href: string } }[] } }[] } };
    expect(out.page.title).toBe('Sign in first');
    expect(out.page.blocks[1]!.content.items![0]!.action.href).toBe('/_/account');
    expect(((await actions.done({ visitor: null, page: '/lessons/clay', query: { l: 'ro' } }, host)) as { page: { title: string } }).page.title).toBe('Intră mai întâi în cont');
    expect(((await actions.enrol({ visitor: { id: 'v1' }, page: '/about/' }, host)) as { page: { title: string } }).page.title).toBe(wordsFor('en').nowhere);
  });

  test('enrol, go to the first lesson, mark each done, and finish the course once', async () => {
    const { host, rows, mail } = fresh();
    expect(await actions.enrol({ visitor: { id: 'v1' }, page: '/courses/pottery/' }, host)).toEqual({ status: 303, headers: { location: '/lessons/clay/' } });
    expect(mail).toEqual([{ id: 'v1', message: 'enrolled', values: { link: '/lessons/clay/' } }]);
    // A second time enrols nothing new and sends nothing.
    await actions.enrol({ visitor: { id: 'v1' }, page: '/courses/pottery' }, host);
    expect(rows.enrolments).toHaveLength(1);
    expect(mail).toHaveLength(1);

    expect(await actions.done({ visitor: { id: 'v1' }, page: '/lessons/clay/' }, host)).toEqual({ status: 303, headers: { location: '/lessons/wheel/' } });
    await actions.done({ visitor: { id: 'v1' }, page: '/lessons/clay/' }, host);
    expect(rows.progress).toHaveLength(1);
    // A page in another language is found by its last part.
    await actions.done({ visitor: { id: 'v1' }, page: '/ro/lectii/wheel/' }, host);
    expect(rows.enrolments![0]!.finished).toBe('');
    // The last one: no lesson after it, so back to the block, and the course is finished.
    expect(await actions.done({ visitor: { id: 'v1' }, page: '/lessons/glaze/' }, host)).toBeNull();
    expect(rows.enrolments![0]!.finished).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(mail.map((m) => m.message)).toEqual(['enrolled', 'finished']);
    expect(mail[1]!.values).toEqual({ link: certificateOf('pottery') });
    await actions.done({ visitor: { id: 'v1' }, page: '/lessons/glaze/' }, host);
    expect(mail).toHaveLength(2);
  });

  test('a course only for buyers is not started by the button; the owner may turn the messages off', async () => {
    const { host, rows, mail } = fresh({ rows: { settings: [{ id: 's', mail_enrolled: false, mail_finished: false }] } });
    expect(((await actions.enrol({ visitor: { id: 'v1' }, page: '/courses/weaving/' }, host)) as { page: { title: string } }).page.title).toBe('This course is for those who bought it');
    expect(((await actions.done({ visitor: { id: 'v1' }, page: '/lessons/loom/' }, host)) as { page: { title: string } }).page.title).toBe('This course is for those who bought it');
    expect(rows.enrolments ?? []).toEqual([]);
    await actions.enrol({ visitor: { id: 'v1' }, page: '/courses/pottery/' }, host);
    expect(rows.enrolments).toHaveLength(1);
    expect(mail).toEqual([]);
  });
});

describe('an order paid', () => {
  test('enrols a buyer who has an account, by the address they bought with', async () => {
    const { host, rows, mail } = fresh({ orders: [ORDER] });
    await actions.paid({ id: 'o1' }, host);
    expect(rows.enrolments).toMatchObject([{ visitor: 'v1', course: 'weaving', via: 'order', email: 'ana@example.com' }]);
    expect(mail).toEqual([{ id: 'v1', message: 'enrolled', values: { link: '/courses/weaving/' } }]);
    expect(await actions.allowed({ visitor: 'v1', entry: 'loom', trait: 'lesson' }, host)).toEqual({ allowed: true });
    // Told twice, as a provider may: nothing new.
    await actions.paid({ id: 'o1' }, host);
    expect(rows.enrolments).toHaveLength(1);
    await actions.paid({ id: 'nope' }, host);
  });

  test('keeps a buyer with no account by their address, and gives them the course when they make one', async () => {
    const { host, rows, members } = fresh({ orders: [ORDER], members: [] });
    await actions.paid({ id: 'o1' }, host);
    expect(rows.enrolments).toMatchObject([{ visitor: '', email: 'ana@example.com', course: 'weaving', key: '@ana@example.com:weaving' }]);
    members.push({ ...ANA, levels: [] });
    await actions.joined({ id: 'v1' }, host);
    expect(rows.enrolments).toMatchObject([{ visitor: 'v1', key: 'v1:weaving' }]);
    await actions.joined({ id: 'nobody' }, host);
  });
});

describe('what the learner sees', () => {
  test('My courses, their progress on a course and on a lesson, in their language', async () => {
    const { host } = fresh();
    expect(await actions.mine({ visitor: 'v1', language: 'en' }, host)).toEqual({ rows: [], empty: 'You have not started a course yet.' });
    expect(await actions.progress({ visitor: 'v1', type: 'courses', entry: 'pottery', language: 'ro' }, host)).toEqual({ rows: [], empty: 'Nu ai început încă acest curs.' });
    await actions.enrol({ visitor: { id: 'v1' }, page: '/courses/pottery/' }, host);
    await actions.done({ visitor: { id: 'v1' }, page: '/lessons/clay/' }, host);
    expect(await actions.mine({ visitor: 'v1', language: 'en' }, host)).toEqual({
      rows: [{ title: 'Pottery', state: '1 of 3 lessons done', progress: 33, href: '/lessons/wheel/' }],
      empty: 'You have not started a course yet.',
    });
    expect(await actions.progress({ visitor: 'v1', type: 'courses', entry: 'pottery', language: 'ro' }, host)).toEqual({
      rows: [{ title: 'Pottery', state: '1 din 3 lecții terminate', progress: 33, href: '/lessons/wheel/' }],
    });
    expect(await actions.progress({ visitor: 'v1', type: 'lessons', entry: 'clay', language: 'en' }, host)).toEqual({
      rows: [{ title: 'Pottery', state: 'This lesson is done', progress: 33, href: '/courses/pottery/' }],
    });
    expect((await actions.progress({ visitor: 'v1', type: 'lessons', entry: 'wheel', language: 'en' }, host)).rows[0]!.state).toBe('Lesson 2 of 3');
    expect(await actions.progress({ visitor: '', type: 'lessons', entry: 'wheel' }, host)).toEqual({ rows: [] });
  });
});

describe('a test, a certificate and what is kept', () => {
  test('a test passed marks the lesson done; one failed says the mark; a lesson with a test is not done by the button', async () => {
    const { host, rows } = fresh({ entries: { ...entries(), lesson: entries().lesson.map((l) => (l.slug === 'wheel' ? { ...l, fields: { ...l.fields, test: true } } : l)) } });
    await actions.enrol({ visitor: { id: 'v1' }, page: '/courses/pottery/' }, host);
    const refused = (await actions.done({ visitor: { id: 'v1' }, page: '/lessons/wheel/' }, host)) as { page: { title: string } };
    expect(refused.page.title).toBe('Pass the test first');
    const failed = (await actions.tested({ visitor: { id: 'v1' }, page: '/lessons/wheel/', test: { score: 50, pass: 80, passed: false } }, host)) as { page: { title: string; blocks: { content: { body?: { children: { text: string }[] }[]; items?: { action: { href: string } }[] } }[] } };
    expect(failed.page.title).toBe('Not yet');
    expect(failed.page.blocks[0]!.content.body![0]!.children[0]!.text).toBe('You got 50% of the answers right; 80% is needed.');
    expect(failed.page.blocks[1]!.content.items![0]!.action.href).toBe('/lessons/wheel/');
    expect(rows.progress ?? []).toEqual([]);
    const passed = (await actions.tested({ visitor: { id: 'v1' }, page: '/lessons/wheel/', query: { l: 'ro' }, test: { score: 100, pass: 80, passed: true } }, host)) as typeof failed;
    expect(passed.page.title).toBe('Ai trecut');
    expect(passed.page.blocks[1]!.content.items![0]!.action.href).toBe('/lessons/glaze/');
    expect(rows.progress).toMatchObject([{ lesson: 'wheel' }]);
    // Failed after passing: still passed.
    await actions.tested({ visitor: { id: 'v1' }, page: '/lessons/wheel/', test: { score: 0, pass: 80, passed: false } }, host);
    expect(rows.results).toMatchObject([{ lesson: 'wheel', score: 0, passed: true }]);
    expect(await actions.done({ visitor: { id: 'v1' }, page: '/lessons/wheel/' }, host)).toEqual({ status: 303, headers: { location: '/lessons/glaze/' } });
    expect(((await actions.tested({ visitor: null, page: '/lessons/wheel/', test: { score: 0, pass: 80, passed: false } }, host)) as { page: { title: string } }).page.title).toBe('Sign in first');
  });

  test('the certificate is for a learner who finished, in their words or the owner\'s', async () => {
    const { host, rows } = fresh();
    expect(((await actions.certificate({ visitor: null, query: { course: 'pottery' } }, host)) as { page: { title: string } }).page.title).toBe('Sign in first');
    await actions.enrol({ visitor: { id: 'v1' }, page: '/courses/pottery/' }, host);
    expect(((await actions.certificate({ visitor: { id: 'v1' }, query: { course: 'pottery' } }, host)) as { page: { title: string } }).page.title).toBe('Not finished yet');
    for (const lesson of ['clay', 'wheel', 'glaze']) await actions.done({ visitor: { id: 'v1' }, page: `/lessons/${lesson}/` }, host);
    expect((await actions.mine({ visitor: 'v1' }, host)).rows[0]!.href).toBe(certificateOf('pottery'));
    type Shown = { page: { title: string; blocks: { content: { body: { children: { text: string }[] }[] } }[] } };
    const shown = (await actions.certificate({ visitor: { id: 'v1' }, query: { course: 'pottery' } }, host)) as Shown;
    expect(shown.page.title).toBe('Certificate: Pottery');
    expect(shown.page.blocks[0]!.content.body[1]!.children[0]!.text).toMatch(/^This is to certify that Ana finished the course “Pottery” on A site, on \d{4}-\d{2}-\d{2}\.$/);
    rows.settings = [{ id: 's', certificate: '{name}: {course}.' }];
    expect(((await actions.certificate({ visitor: { id: 'v1' }, query: { course: 'pottery' } }, host)) as Shown).page.blocks[0]!.content.body[1]!.children[0]!.text).toBe('Ana: Pottery.');
  });

  test('a visitor\'s data holds their courses, lessons and tests, without the keys', async () => {
    const { host } = fresh();
    expect(await actions.data({ visitor: '' }, host)).toEqual({});
    await actions.enrol({ visitor: { id: 'v1' }, page: '/courses/pottery/' }, host);
    await actions.done({ visitor: { id: 'v1' }, page: '/lessons/clay/' }, host);
    const data = (await actions.data({ visitor: 'v1' }, host)) as { enrolments: Record<string, unknown>[]; lessonsDone: Record<string, unknown>[]; tests: unknown[] };
    expect(data.enrolments).toMatchObject([{ course: 'pottery', via: 'free' }]);
    expect(data.enrolments[0]).not.toHaveProperty('visitor');
    expect(data.lessonsDone).toMatchObject([{ course: 'pottery', lesson: 'clay' }]);
    expect(data.tests).toEqual([]);
  });
});

describe('the owner', () => {
  test('sees learners and those who finished in the courses\' list, and the report in Statistics', async () => {
    const { host } = fresh({ orders: [ORDER] });
    await actions.enrol({ visitor: { id: 'v1' }, page: '/courses/pottery/' }, host);
    for (const lesson of ['clay', 'wheel', 'glaze']) await actions.done({ visitor: { id: 'v1' }, page: `/lessons/${lesson}/` }, host);
    await actions.paid({ id: 'o1' }, host);
    expect(await actions.learners({ column: 'learners', entries: ['pottery', 'weaving'] }, host)).toEqual({ values: { pottery: 1, weaving: 1 } });
    expect(await actions.learners({ column: 'finished', entries: ['pottery', 'weaving'] }, host)).toEqual({ values: { pottery: 1, weaving: 0 } });
    const report = await actions.report({ range: '30' }, host);
    expect(report.totals).toEqual([
      { label: 'Enrolled', value: 2 },
      { label: 'Finished', value: 1 },
      { label: 'Lessons marked done', value: 3 },
    ]);
    expect(report.lists[0]!.rows).toEqual([
      { label: 'Pottery', value: 1 },
      { label: 'Weaving', value: 1 },
    ]);
    expect(report.lists[2]).toEqual({ title: 'Where learners stop', rows: [{ label: 'Weaving: The loom', value: 1 }] });
    // A year from now, nothing of today is in the last 7 days.
    expect((await actions.report({ range: '7', now: Date.now() + 365 * 86_400_000 }, host)).totals[0]!.value).toBe(0);
  });

  test('more than 500 rows are all counted: learners, lessons done and the report', async () => {
    const { host } = fresh();
    for (let i = 0; i < 520; i++) await host.collections.insert('enrolments', { key: `v${i}:pottery`, visitor: `v${i}`, email: '', course: 'pottery', via: 'free', started: new Date().toISOString(), finished: i < 510 ? new Date().toISOString() : '' });
    for (let i = 0; i < 510; i++) await host.collections.insert('progress', { key: `v0:l${i}`, visitor: 'v0', course: 'pottery', lesson: `l${i}`, at: new Date().toISOString() });
    expect(await actions.learners({ column: 'learners', entries: ['pottery'] }, host)).toEqual({ values: { pottery: 520 } });
    expect(await actions.learners({ column: 'finished', entries: ['pottery'] }, host)).toEqual({ values: { pottery: 510 } });
    expect(((await actions.data({ visitor: 'v0' }, host)) as { lessonsDone: unknown[] }).lessonsDone).toHaveLength(510);
    const report = await actions.report({ range: '30' }, host);
    expect(report.totals).toEqual([
      { label: 'Enrolled', value: 520 },
      { label: 'Finished', value: 510 },
      { label: 'Lessons marked done', value: 510 },
    ]);
  });

  test('a visitor who removed their account is forgotten', async () => {
    const { host, rows } = fresh();
    await actions.enrol({ visitor: { id: 'v1' }, page: '/courses/pottery/' }, host);
    await actions.done({ visitor: { id: 'v1' }, page: '/lessons/clay/' }, host);
    await actions.forget({ id: 'v1' }, host);
    expect(rows.enrolments).toEqual([]);
    expect(rows.progress).toEqual([]);
  });
});
