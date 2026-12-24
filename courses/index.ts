/**
 * Courses (ADR 0089 step 6): courses made of lessons, as content of the site.
 * A course and a lesson are entries of two types the owner names when it is
 * turned on (`course` and `lesson`, d1): what a visitor reads is theirs, with
 * the editor, the templates and "Who sees it" every entry has. This extension
 * keeps only what is not content: who enrolled in which course, and which
 * lessons each learner marked as done (d1, "What it keeps").
 *
 * - A lesson is for those enrolled in its course (`access.check`, d7). A free
 *   course enrols a learner signed in the first time they open one of its
 *   lessons; one "only for those who bought it" enrols its buyer when the
 *   order is paid (d3), or when the buyer makes an account with the address
 *   they bought with.
 * - "Start this course" and "Mark as done" are blocks posted to its routes
 *   (ADR 0062 d6); the page they were sent from says which course or lesson.
 * - What depends on the learner (their progress on a course or a lesson, My
 *   courses in My account, the block "Courses of this visitor") is given as
 *   rows the site draws (d5, d6).
 *
 * The order of a course's lessons is the one its "Lessons" keep. Either side
 * may be filled alone: a course whose "Lessons" is empty has the lessons
 * that name it, and a lesson that names no course belongs to the course
 * whose "Lessons" hold it, as the site draws them.
 */
type Host = import('@uhlaka/sdk').ExtensionHost;
type Entry = import('@uhlaka/sdk').TraitEntry;

type Row = Record<string, unknown>;

/** The words a learner reads in the rows the site draws, in the languages it ships; English for any other. */
const WORDS = {
  en: {
    lessonsDone: '{done} of {all} lessons done',
    finished: 'Finished',
    lessonDone: 'This lesson is done',
    lessonOf: 'Lesson {n} of {all}',
    notStarted: 'You have not started this course yet.',
    none: 'You have not started a course yet.',
    signInTitle: 'Sign in first',
    signIn: 'Sign in to your account, or make one: your lessons and your progress are kept there.',
    signInButton: 'Sign in',
    boughtTitle: 'This course is for those who bought it',
    bought: 'Buy it first, with the account you sign in with; its lessons open as soon as the order is paid.',
    backButton: 'Back to the course',
    nowhere: 'This page is not a course or a lesson.',
    passedTitle: 'You passed',
    failedTitle: 'Not yet',
    score: 'You got {score}% of the answers right; {pass}% is needed.',
    nextButton: 'Next lesson',
    againButton: 'Try again',
    lessonButton: 'Back to the lesson',
    testFirstTitle: 'Pass the test first',
    testFirst: 'This lesson is done once its test is passed: answer its questions on the lesson\'s page.',
    certificate: 'Certificate',
    certificateText: 'This is to certify that {name} finished the course “{course}” on {site}, on {date}.',
    certificateLink: 'Your certificate',
    notFinishedTitle: 'Not finished yet',
    notFinished: 'The certificate is given once every lesson of the course is done.',
  },
  ro: {
    lessonsDone: '{done} din {all} lecții terminate',
    finished: 'Terminat',
    lessonDone: 'Lecția aceasta e terminată',
    lessonOf: 'Lecția {n} din {all}',
    notStarted: 'Nu ai început încă acest curs.',
    none: 'Nu ai început încă niciun curs.',
    signInTitle: 'Intră mai întâi în cont',
    signIn: 'Intră în contul tău sau fă-ți unul: lecțiile tale și cât ai parcurs se păstrează acolo.',
    signInButton: 'Intră în cont',
    boughtTitle: 'Cursul acesta este pentru cei care l-au cumpărat',
    bought: 'Cumpără-l mai întâi, cu contul cu care intri; lecțiile se deschid de îndată ce comanda e plătită.',
    backButton: 'Înapoi la curs',
    nowhere: 'Pagina aceasta nu este un curs sau o lecție.',
    passedTitle: 'Ai trecut',
    failedTitle: 'Încă nu',
    score: 'Ai răspuns corect la {score}% din întrebări; e nevoie de {pass}%.',
    nextButton: 'Lecția următoare',
    againButton: 'Încearcă din nou',
    lessonButton: 'Înapoi la lecție',
    testFirstTitle: 'Treci mai întâi testul',
    testFirst: 'Lecția aceasta e terminată când îi treci testul: răspunde la întrebările de pe pagina lecției.',
    certificate: 'Certificat',
    certificateText: 'Se certifică faptul că {name} a terminat cursul „{course}” pe {site}, la {date}.',
    certificateLink: 'Certificatul tău',
    notFinishedTitle: 'Încă nu e terminat',
    notFinished: 'Certificatul se dă după ce toate lecțiile cursului sunt terminate.',
  },
} as const;
type Words = Record<keyof (typeof WORDS)['en'], string>;

export const wordsFor = (language: unknown): Words => {
  const code = typeof language === 'string' ? language.toLowerCase().split('-')[0] : '';
  return code === 'ro' ? WORDS.ro : WORDS.en;
};
const say = (word: string, values: Record<string, string | number>): string => word.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

/** A day and time as a collection keeps it: `2026-11-30T14:05`, in UTC. */
const now = (): string => new Date().toISOString().slice(0, 16);
const slugs = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);

/** The lessons of a course, in the order its "Lessons" keep; with none there, those that name it, in their type's order. */
export function lessonsOf(course: Entry, lessons: Entry[]): Entry[] {
  const bySlug = new Map(lessons.map((l) => [l.slug, l]));
  const given = slugs(course.fields.lessons).flatMap((slug) => bySlug.get(slug) ?? []);
  return given.length ? given : lessons.filter((l) => slugs(l.fields.course).includes(course.slug));
}

/** The course a lesson is in: the one it names, else the first whose "Lessons" hold it. */
export function courseOf(lesson: Entry, courses: Entry[]): Entry | undefined {
  const named = slugs(lesson.fields.course)[0];
  return courses.find((c) => c.slug === named) ?? courses.find((c) => slugs(c.fields.lessons).includes(lesson.slug));
}

/** An address as a page sends it, without the end slash: `/lessons/clay`. */
const bare = (address: string): string => address.replace(/\/+$/, '') || '/';

/** The entry a page is: by its address, else by its last part (a page in another language has another address). */
function entryAt(page: unknown, entries: Entry[]): Entry | undefined {
  if (typeof page !== 'string' || !page.startsWith('/')) return undefined;
  const at = bare(page);
  const last = at.split('/').pop() ?? '';
  return entries.find((e) => bare(e.address) === at) ?? entries.find((e) => e.slug === last);
}

const isOn = (value: unknown): boolean => value !== false;
async function settingsOf(host: Host): Promise<{ mail_enrolled: boolean; mail_finished: boolean; certificate: string }> {
  const [row] = await host.collections.list('settings');
  return { mail_enrolled: isOn(row?.mail_enrolled), mail_finished: isOn(row?.mail_finished), certificate: typeof row?.certificate === 'string' ? row.certificate.trim() : '' };
}

/** Where a learner who finished a course finds their certificate. */
export const certificateOf = (course: string): string => `/_/x/courses/certificate?course=${encodeURIComponent(course)}`;

/** A message to a learner; one that cannot be sent (no mail set up yet) does not undo what was done. */
async function tell(host: Host, visitor: string, message: 'enrolled' | 'finished', link: string): Promise<void> {
  try {
    await host.mail.send(visitor, message, { link });
  } catch {
    // Not sent, and not tried again: the enrolment and the progress stand.
  }
}

const enrolmentOf = async (host: Host, visitor: string, course: string): Promise<Row | null> =>
  (await host.collections.find('enrolments', { where: { visitor, course }, limit: 1 })).rows[0] ?? null;

/** Enrols a learner, once: the enrolment they have already, or a new one. */
async function enrol(host: Host, visitor: string, course: string, via: 'free' | 'order', email = ''): Promise<{ row: Row; made: boolean }> {
  const had = await enrolmentOf(host, visitor, course);
  if (had) return { row: had, made: false };
  const row = await host.collections.insert('enrolments', { key: `${visitor}:${course}`, visitor, email, course, via, started: now(), finished: '' });
  return { row, made: true };
}

/** Every row a query finds, page by page: the host answers at most 500 at once. Stops at a bound no site reaches. */
async function findAll(host: Host, collection: string, where: Record<string, unknown>): Promise<Row[]> {
  const all: Row[] = [];
  for (let offset = 0; offset < 100_000; offset += 500) {
    const { rows, count } = await host.collections.find(collection, { where, limit: 500, offset });
    all.push(...(rows as Row[]));
    if (rows.length < 500 || all.length >= count) break;
  }
  return all;
}

/** The lessons a learner marked as done, by slug. */
async function doneBy(host: Host, visitor: string): Promise<Set<string>> {
  const rows = await findAll(host, 'progress', { visitor });
  return new Set(rows.map((r) => String(r.lesson)));
}

/** What a page answers with: a title, a few words and one button, drawn by the site with its theme. */
const page = (title: string, text: string, button: string, href: string) => ({
  page: {
    title,
    blocks: [
      { type: 'text', content: { body: [{ type: 'paragraph', children: [{ text }] }] } },
      { type: 'buttons', content: { items: [{ action: { label: button, href } }] } },
    ],
  },
});

/** A row of My account for one course: how far the learner got, and a link to where they go on. */
function courseRow(course: Entry, lessons: Entry[], done: Set<string>, finished: boolean, words: Words) {
  const mine = lessons.filter((l) => done.has(l.slug)).length;
  const next = lessons.find((l) => !done.has(l.slug));
  return {
    title: course.title,
    state: finished ? words.finished : say(words.lessonsDone, { done: mine, all: lessons.length }),
    progress: lessons.length ? Math.round((mine / lessons.length) * 100) : 0,
    href: finished ? certificateOf(course.slug) : (next ?? course).address,
  };
}

/**
 * A lesson done by a learner enrolled in its course: kept once, and the
 * course finished when it was the last left, with its message. Gives the
 * next lesson, if there is one.
 */
async function markDone(host: Host, visitor: string, lesson: Entry, course: Entry, lessons: Entry[], enrolment: Row): Promise<Entry | undefined> {
  const done = await doneBy(host, visitor);
  if (!done.has(lesson.slug)) {
    await host.collections.insert('progress', { key: `${visitor}:${lesson.slug}`, visitor, course: course.slug, lesson: lesson.slug, at: now() });
    done.add(lesson.slug);
  }
  const all = lessonsOf(course, lessons);
  if (!enrolment.finished && all.length && all.every((l) => done.has(l.slug))) {
    await host.collections.update('enrolments', String(enrolment.id), { finished: now() });
    if ((await settingsOf(host)).mail_finished) await tell(host, visitor, 'finished', certificateOf(course.slug));
  }
  return all[all.findIndex((l) => l.slug === lesson.slug) + 1];
}

/** Whether a learner passed a lesson's test. */
const passedTest = async (host: Host, visitor: string, lesson: string): Promise<boolean> =>
  (await host.collections.find('results', { where: { visitor, lesson, passed: true }, limit: 1 })).count > 0;

interface Asked {
  visitor?: unknown;
  type?: unknown;
  entry?: unknown;
  trait?: unknown;
  language?: unknown;
}

interface Posted {
  visitor?: { id: string } | null;
  page?: unknown;
  query?: Record<string, string>;
  /** A Test, as the site marked it. */
  test?: { score: number; pass: number; passed: boolean };
}

export const actions = {
  /**
   * Whether a learner may see a course or a lesson (`access.check`, d7): one
   * enrolled in its course may. A free course enrols them now, the first
   * time; a lesson in no course is for anyone signed in.
   */
  async allowed(input: Asked, host: Host) {
    const visitor = typeof input.visitor === 'string' ? input.visitor : '';
    if (!visitor) return { allowed: false };
    const courses = await host.entries('course');
    let course: Entry | undefined;
    if (input.trait === 'course') course = courses.find((c) => c.slug === input.entry);
    else {
      const lesson = (await host.entries('lesson')).find((l) => l.slug === input.entry);
      if (!lesson) return { allowed: false };
      course = courseOf(lesson, courses);
      if (!course) return { allowed: true };
    }
    if (!course) return { allowed: false };
    if (await enrolmentOf(host, visitor, course.slug)) return { allowed: true };
    if (course.fields.bought === true) return { allowed: false };
    await enrol(host, visitor, course.slug, 'free');
    return { allowed: true };
  },

  /** My courses (`account.section`, d6) and the block "Courses of this visitor": a row for each course they started. */
  async mine(input: Asked, host: Host) {
    const words = wordsFor(input.language);
    const visitor = typeof input.visitor === 'string' ? input.visitor : '';
    const { rows } = await host.collections.find('enrolments', { where: { visitor }, order: '-started', limit: 50 });
    if (!visitor || !rows.length) return { rows: [], empty: words.none };
    const [courses, lessons, done] = await Promise.all([host.entries('course'), host.entries('lesson'), doneBy(host, visitor)]);
    const out = rows.flatMap((row) => {
      const course = courses.find((c) => c.slug === row.course);
      return course ? [courseRow(course, lessonsOf(course, lessons), done, !!row.finished, words)] : [];
    });
    return { rows: out, empty: words.none };
  },

  /**
   * The learner's progress, a part of the entry (d5): on a course, how many
   * of its lessons they did; on a lesson, where it is in its course and
   * whether it is done.
   */
  async progress(input: Asked, host: Host) {
    const words = wordsFor(input.language);
    const visitor = typeof input.visitor === 'string' ? input.visitor : '';
    const [courses, lessons] = await Promise.all([host.entries('course'), host.entries('lesson')]);
    // Asked on a course's page, or on a lesson's.
    const own = courses.find((c) => c.type === input.type && c.slug === input.entry);
    const lesson = own ? undefined : lessons.find((l) => l.type === input.type && l.slug === input.entry);
    const course = own ?? (lesson ? courseOf(lesson, courses) : undefined);
    if (!visitor || !course) return { rows: [] };
    const enrolment = await enrolmentOf(host, visitor, course.slug);
    if (!enrolment) return { rows: [], empty: words.notStarted };
    const all = lessonsOf(course, lessons);
    const done = await doneBy(host, visitor);
    const row = courseRow(course, all, done, !!enrolment.finished, words);
    if (!lesson) return { rows: [row] };
    const at = all.findIndex((l) => l.slug === lesson.slug);
    return { rows: [{ ...row, state: done.has(lesson.slug) ? words.lessonDone : at >= 0 ? say(words.lessonOf, { n: at + 1, all: all.length }) : row.state, href: course.address }] };
  },

  /** The columns of the courses' list in the admin: how many enrolled in each, and how many finished. */
  async learners(input: { column?: unknown; entries?: unknown }, host: Host) {
    const asked = slugs(input.entries);
    const values: Record<string, number> = {};
    for (const course of asked) {
      const where = input.column === 'finished' ? { course, finished: { ne: '' } } : { course };
      values[course] = (await host.collections.find('enrolments', { where, limit: 0 })).count;
    }
    return { values };
  },

  /** "Start this course", posted from a course's page: enrols the learner signed in, when the course lets them. */
  async enrol(input: Posted, host: Host) {
    const words = wordsFor(input.query?.l);
    const courses = await host.entries('course');
    const course = entryAt(input.page, courses);
    if (!course) return page(words.nowhere, words.nowhere, words.backButton, '/');
    if (!input.visitor?.id) return page(words.signInTitle, words.signIn, words.signInButton, '/_/account');
    const had = await enrolmentOf(host, input.visitor.id, course.slug);
    if (!had && course.fields.bought === true) return page(words.boughtTitle, words.bought, words.backButton, course.address);
    const { made } = await enrol(host, input.visitor.id, course.slug, 'free');
    const first = lessonsOf(course, await host.entries('lesson'))[0];
    if (made && (await settingsOf(host)).mail_enrolled) await tell(host, input.visitor.id, 'enrolled', (first ?? course).address);
    // Straight to the first lesson; with none yet, back to the course, which says it is done.
    return first ? { status: 303, headers: { location: first.address } } : null;
  },

  /**
   * "Mark as done", posted from a lesson's page: kept for the learner, then
   * on to the next lesson. The last one finishes the course.
   */
  async done(input: Posted, host: Host) {
    const words = wordsFor(input.query?.l);
    const [courses, lessons] = await Promise.all([host.entries('course'), host.entries('lesson')]);
    const lesson = entryAt(input.page, lessons);
    if (!lesson) return page(words.nowhere, words.nowhere, words.backButton, '/');
    if (!input.visitor?.id) return page(words.signInTitle, words.signIn, words.signInButton, '/_/account');
    const visitor = input.visitor.id;
    const course = courseOf(lesson, courses);
    if (!course) {
      // A lesson in no course: kept, and nothing more to finish.
      await host.collections.insert('progress', { key: `${visitor}:${lesson.slug}`, visitor, course: '', lesson: lesson.slug, at: now() }).catch(() => null);
      return null;
    }
    let enrolment = await enrolmentOf(host, visitor, course.slug);
    if (!enrolment) {
      if (course.fields.bought === true) return page(words.boughtTitle, words.bought, words.backButton, course.address);
      enrolment = (await enrol(host, visitor, course.slug, 'free')).row;
    }
    // A lesson with a test is done by passing it.
    if (lesson.fields.test === true && !(await passedTest(host, visitor, lesson.slug))) return page(words.testFirstTitle, words.testFirst, words.lessonButton, lesson.address);
    const next = await markDone(host, visitor, lesson, course, lessons, enrolment);
    return next ? { status: 303, headers: { location: next.address } } : null;
  },

  /**
   * A Test sent from a lesson's page, marked by the site (the right answers
   * never reach this extension's pages nor the visitor): the result kept,
   * passed for good once passed, and a test passed marks the lesson done.
   */
  async tested(input: Posted, host: Host) {
    const words = wordsFor(input.query?.l);
    const [courses, lessons] = await Promise.all([host.entries('course'), host.entries('lesson')]);
    const lesson = entryAt(input.page, lessons);
    if (!lesson || !input.test) return page(words.nowhere, words.nowhere, words.backButton, '/');
    if (!input.visitor?.id) return page(words.signInTitle, words.signIn, words.signInButton, '/_/account');
    const visitor = input.visitor.id;
    const course = courseOf(lesson, courses);
    let enrolment = course ? await enrolmentOf(host, visitor, course.slug) : null;
    if (course && !enrolment) {
      if (course.fields.bought === true) return page(words.boughtTitle, words.bought, words.backButton, course.address);
      enrolment = (await enrol(host, visitor, course.slug, 'free')).row;
    }
    const { score, pass, passed } = input.test;
    const key = `${visitor}:${lesson.slug}`;
    const had = (await host.collections.find('results', { where: { key }, limit: 1 })).rows[0];
    const result = { key, visitor, course: course?.slug ?? '', lesson: lesson.slug, score, passed: passed || had?.passed === true, at: now() };
    if (had) await host.collections.update('results', String(had.id), result);
    else await host.collections.insert('results', result);
    const said = say(words.score, { score, pass });
    if (!passed) return page(words.failedTitle, said, words.againButton, lesson.address);
    const next = course && enrolment ? await markDone(host, visitor, lesson, course, lessons, enrolment) : undefined;
    return next ? page(words.passedTitle, said, words.nextButton, next.address) : page(words.passedTitle, said, words.backButton, (course ?? lesson).address);
  },

  /** A learner's certificate for a course they finished, as a page of the site they may print. */
  async certificate(input: Posted, host: Host) {
    const member = input.visitor?.id ? await host.members.get(input.visitor.id) : null;
    const words = wordsFor(input.query?.l ?? member?.language);
    if (!member) return page(words.signInTitle, words.signIn, words.signInButton, '/_/account');
    const course = (await host.entries('course')).find((c) => c.slug === input.query?.course);
    const enrolment = course ? await enrolmentOf(host, member.id, course.slug) : null;
    if (!course || !enrolment?.finished) return page(words.notFinishedTitle, words.notFinished, words.backButton, course?.address ?? '/_/account');
    const site = await host.site();
    const text = say((await settingsOf(host)).certificate || words.certificateText, { name: member.name, course: course.title, site: site.name, date: String(enrolment.finished).slice(0, 10) });
    return {
      page: {
        title: `${words.certificate}: ${course.title}`,
        blocks: [{ type: 'text', content: { body: [{ type: 'heading', level: 2, children: [{ text: member.name }] }, { type: 'paragraph', children: [{ text }] }] } }],
      },
    };
  },

  /** What it keeps of a visitor, for "download my data" (ADR 0064 d6). */
  async data(input: Asked, host: Host) {
    const visitor = typeof input.visitor === 'string' ? input.visitor : '';
    if (!visitor) return {};
    const strip = (rows: Row[]) => rows.map(({ id: _id, key: _key, visitor: _visitor, ...rest }) => rest);
    const [enrolments, progress, results] = await Promise.all(['enrolments', 'progress', 'results'].map((c) => findAll(host, c, { visitor })));
    return { enrolments: strip(enrolments!), lessonsDone: strip(progress!), tests: strip(results!) };
  },

  /**
   * An order paid (d3): each of its lines that is a course enrols the buyer,
   * by the account with the address they bought with. A buyer with no account
   * yet is kept by that address, and enrolled when they make one.
   */
  async paid(input: { id?: unknown }, host: Host) {
    const order = await host.orders.get(String(input.id ?? ''));
    if (!order) return;
    const email = String(order.email ?? '').toLowerCase();
    const lines = Array.isArray(order.lines) ? (order.lines as Row[]) : [];
    const courses = await host.entries('course');
    const bought = courses.filter((c) => lines.some((line) => line.product === `${c.type}/${c.slug}`));
    if (!bought.length || !email) return;
    const member = await host.members.find(email);
    const told = (await settingsOf(host)).mail_enrolled;
    for (const course of bought) {
      if (!member) {
        const kept = await host.collections.find('enrolments', { where: { visitor: '', email, course: course.slug }, limit: 1 });
        if (!kept.count) await host.collections.insert('enrolments', { key: `@${email}:${course.slug}`, visitor: '', email, course: course.slug, via: 'order', started: now(), finished: '' });
        continue;
      }
      const { made } = await enrol(host, member.id, course.slug, 'order', email);
      if (made && told) await tell(host, member.id, 'enrolled', course.address);
    }
  },

  /** A new account (its address confirmed): the courses bought with that address before it are its own now. */
  async joined(input: { id?: unknown }, host: Host) {
    const member = await host.members.get(String(input.id ?? ''));
    if (!member) return;
    const { rows } = await host.collections.find('enrolments', { where: { visitor: '', email: member.email.toLowerCase() }, limit: 100 });
    for (const row of rows) {
      if (await enrolmentOf(host, member.id, String(row.course))) await host.collections.delete('enrolments', String(row.id));
      else await host.collections.update('enrolments', String(row.id), { key: `${member.id}:${row.course}`, visitor: member.id });
    }
  },

  /** A visitor who removed their account (ADR 0064 d6): nothing of theirs is kept. */
  async forget(input: { id?: unknown }, host: Host) {
    const visitor = String(input.id ?? '');
    if (!visitor) return;
    for (const collection of ['enrolments', 'progress', 'results']) {
      for (;;) {
        const { rows } = await host.collections.find(collection, { where: { visitor }, limit: 500 });
        if (!rows.length) break;
        for (const row of rows) await host.collections.delete(collection, String(row.id));
      }
    }
  },

  /**
   * The tab Courses of Statistics (d2): who enrolled and finished in the
   * time asked, by course, and the lesson where those who have not finished
   * stopped (the first they have not done).
   */
  async report(input: { range?: unknown; now?: unknown }, host: Host) {
    const at = typeof input.now === 'number' ? input.now : Date.now();
    const days = input.range === 'today' ? 0 : Number(input.range) || 30;
    const since = days === 0 ? new Date(at).toISOString().slice(0, 10) : new Date(at - days * 86_400_000).toISOString().slice(0, 16);
    const [courses, lessons, enrolments, progress] = await Promise.all([
      host.entries('course'),
      host.entries('lesson'),
      findAll(host, 'enrolments', { visitor: { ne: '' } }),
      findAll(host, 'progress', { at: { gte: since } }),
    ]);
    const title = (slug: unknown): string => courses.find((c) => c.slug === slug)?.title ?? String(slug);
    const count = (rows: Row[], label: (row: Row) => string) => {
      const by = new Map<string, number>();
      for (const row of rows) by.set(label(row), (by.get(label(row)) ?? 0) + 1);
      return [...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 20).map(([label, value]) => ({ label, value }));
    };
    const started = enrolments.filter((r) => String(r.started ?? '') >= since);
    const finished = enrolments.filter((r) => typeof r.finished === 'string' && r.finished >= since);
    // Where those who have not finished stopped: the first lesson of their course they have not done.
    const stopped: Row[] = [];
    for (const row of enrolments.filter((r) => !r.finished)) {
      const course = courses.find((c) => c.slug === row.course);
      if (!course) continue;
      const done = await doneBy(host, String(row.visitor));
      const next = lessonsOf(course, lessons).find((l) => !done.has(l.slug));
      if (next) stopped.push({ lesson: `${course.title}: ${next.title}` });
    }
    return {
      totals: [
        { label: 'Enrolled', value: started.length },
        { label: 'Finished', value: finished.length },
        { label: 'Lessons marked done', value: progress.length },
      ],
      chart: null,
      lists: [
        { title: 'Enrolments by course', rows: count(started, (r) => title(r.course)) },
        { title: 'Finished by course', rows: count(finished, (r) => title(r.course)) },
        { title: 'Where learners stop', rows: count(stopped, (r) => String(r.lesson)) },
      ],
    };
  },
};
