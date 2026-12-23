/**
 * Translate (ADR 0164): volunteers translate Uhlaka's words on the site
 * itself, uhlaka.org, with their visitor account, in place of a platform of
 * someone else's.
 *
 * - The texts live in a public repository (`uhlaka-languages`): the English,
 *   and a file a language, drafted by AI. `bring` reads them from there every
 *   few hours, over https; the site needs no key and writes nothing there.
 * - Anyone with an account corrects a text, or says that a draft is right.
 *   That is a suggestion, which changes nothing until a reviewer of that
 *   language approves it. The owner names the reviewers, by e-mail.
 * - What is approved is given at the route `export`, public as the
 *   translations are; the repository's own workflow takes it from there, checks
 *   it again, and releases the signed packs sites download (ADR 0137 d4).
 *
 * What it keeps of the repository is one row for each part of each file, so
 * bringing the texts writes a few hundred rows, not one for each of thirty
 * thousand messages; what people wrote is a row for each message.
 */
import { at, languagesPage, type LanguageRow, note, page, partsPage, type PartRow, reviewPage, type Shown, type Waiting, workPage } from './pages.ts';
import { CORE, flat, keyOf, mark, markOf, problemOf, readCsv, same, sectionOf, tidy, type Unit, unitsOf, type Values, valuesIn, type Words } from './units.ts';

type Host = import('@uhlaka/sdk').ExtensionHost;
type Row = Record<string, unknown>;

const REPOSITORY = 'uhlaka-devs/uhlaka-languages';
/** Texts on a page, and at most so many letters of English: what is sent back must stay under a route's 64 KB, in any script. */
const PAGE_TEXTS = 20;
const PAGE_LETTERS = 3000;
/** Suggestions of one person that may wait at once, so nobody fills the site's database. */
const WAITING_MOST = 1000;
/** Letters of a row's data: a long text holds 100,000. */
const PART_LETTERS = 80_000;
const FIND = 500;
const REVIEWS = 10;

const str = (value: unknown): string => (typeof value === 'string' ? value : '');
const now = (): string => new Date().toISOString().slice(0, 16);
const read = <T>(json: unknown, or: T): T => {
  try {
    return (JSON.parse(str(json)) as T) ?? or;
  } catch {
    return or;
  }
};

/** Every row a search finds, five hundred at a time. */
async function every(host: Host, collection: string, where: Row): Promise<Row[]> {
  const out: Row[] = [];
  for (;;) {
    const { rows, count } = await host.collections.find(collection, { where, order: 'key', limit: FIND, offset: out.length });
    out.push(...rows);
    if (!rows.length || out.length >= count) return out;
  }
}
const countOf = async (host: Host, collection: string, where: Row): Promise<number> => (await host.collections.find(collection, { where, limit: 0 })).count;

/** The name of what people wrote for a message in a language: the same for everyone. */
const nameOf = (language: string, file: string, id: string): string => `${language}|${file}|${mark(id)}`;

/** The words of a language, of one part or of all, by `file|section`. */
async function textsOf(host: Host, language: string, only?: { file: string; section: string }): Promise<Map<string, Words>> {
  const out = new Map<string, Words>();
  for (const row of await every(host, 'texts', { language, ...(only ?? {}) })) {
    const place = `${str(row.file)}|${str(row.section)}`;
    out.set(place, { ...(out.get(place) ?? {}), ...read<Words>(row.data, {}) });
  }
  return out;
}

interface Request {
  method?: string;
  query?: Record<string, string>;
  headers?: Record<string, string>;
  body?: string;
  visitor?: { id: string } | null;
}
interface Who {
  id: string;
  name: string;
  reviews: (language: string) => boolean;
}

/** Who asks, and which languages they review; null for someone not signed in. */
async function whoIs(host: Host, input: Request): Promise<Who | null> {
  const member = input.visitor?.id ? await host.members.get(input.visitor.id) : null;
  if (!member) return null;
  const email = member.email.trim().toLowerCase();
  const mine = (await host.collections.list('reviewers')).filter((r) => str(r.email).trim().toLowerCase() === email).flatMap((r) => str(r.languages).toLowerCase().split(/[\s,;]+/));
  return { id: member.id, name: member.name, reviews: (language) => mine.includes(language.toLowerCase()) };
}

/** Whether a form came from this site's own page: a cookie alone is not asked to say so. */
function ownForm(input: Request, url: string): boolean {
  const headers = input.headers ?? {};
  const own = new Set([str(headers.host).toLowerCase()]);
  try {
    own.add(new URL(url).host);
  } catch {
    // No address set yet: the one asked for is the site's.
  }
  own.delete('');
  const from = headers.origin && headers.origin !== 'null' ? headers.origin : headers.referer;
  if (!from) return headers['sec-fetch-site'] === 'same-origin';
  try {
    return own.has(new URL(from).host);
  } catch {
    return false;
  }
}

const languageAt = async (host: Host, code: unknown): Promise<Row | null> => (str(code) ? ((await host.collections.find('languages', { where: { code: str(code) }, limit: 1 })).rows[0] ?? null) : null);

const partName = (file: string, section: string): string => {
  if (file !== CORE) return file;
  const words = (section.split('.')[1] ?? section).replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/** What the site's own words are about, by their first letters (`site.cartEmpty`): they are one flat list. Any other is among the rest. */
const SITE_PARTS = new Set(['account', 'mail', 'cart', 'checkout', 'invoice', 'order', 'shop', 'form', 'review', 'comment', 'gift', 'community', 'notice']);
const partOf = (file: string, key: string): string => {
  const section = sectionOf(file, key);
  if (!section.startsWith('site.')) return section;
  const about = /^site\.([a-z]+)/.exec(section)?.[1] ?? '';
  return `site.${SITE_PARTS.has(about) ? about : 'other'}`;
};

/** A file's words cut into the rows they are kept in, by part. */
export function rowsOf(language: string, file: string, words: Words): Row[] {
  const parts = new Map<string, Words[]>();
  const size = new Map<string, number>();
  for (const [key, text] of Object.entries(words)) {
    const section = partOf(file, key);
    const list = parts.get(section) ?? [{}];
    parts.set(section, list);
    const more = JSON.stringify(key).length + JSON.stringify(text).length + 2;
    const had = size.get(section) ?? 0;
    if (had && had + more > PART_LETTERS) {
      list.push({});
      size.set(section, more);
    } else size.set(section, had + more);
    (list[list.length - 1] as Words)[key] = text;
  }
  return [...parts].flatMap(([section, list]) => list.map((data, n) => ({ key: `${language}|${file}|${section}|${n}`, language, file, section, data: JSON.stringify(data) })));
}

/** A message, what the repository says for it, and what people wrote. */
interface Text {
  file: string;
  section: string;
  unit: Unit;
  draft: Values | null;
  /** The words the repository has, by form, some perhaps missing. */
  said: Values;
  kept: Row | null;
  mine: Row | null;
}

/** The texts of some parts in a language, in the English's order. */
async function textsIn(host: Host, language: string, only: { file: string; section: string } | undefined, visitor: string): Promise<Text[]> {
  const where = { language, ...(only ?? {}) };
  const [english, said, kept, mine] = await Promise.all([
    textsOf(host, 'en', only),
    textsOf(host, language, only),
    every(host, 'translations', where),
    visitor ? every(host, 'suggestions', { ...where, by: visitor }) : Promise.resolve([]),
  ]);
  const keptBy = new Map(kept.map((r) => [str(r.key), r]));
  const mineBy = new Map(mine.map((r) => [str(r.message), r]));
  return [...english].flatMap(([place, source]) => {
    const [file = '', section = ''] = place.split('|');
    return unitsOf(file, source, language).map((unit) => {
      const name = nameOf(language, file, unit.id);
      const words = said.get(place) ?? {};
      return { file, section, unit, draft: valuesIn(unit, words), said: Object.fromEntries(unit.forms.map((f) => [f, words[keyOf(unit.id, f)] ?? ''])), kept: keptBy.get(name) ?? null, mine: mineBy.get(name) ?? null };
    });
  });
}

const reviewed = (t: Text): boolean => t.kept?.state === 'approved';
/** What sites say, or will once released: a person's words, else the draft. */
const current = (t: Text): Values | null => (t.kept ? read<Values | null>(t.kept.values, null) : t.draft);
/** What the fields hold: the visitor's own suggestion, else what sites say; a form nobody wrote is empty. */
const shownIn = (t: Text): Values => {
  const values = (t.mine ? read<Values | null>(t.mine.values, null) : current(t)) ?? t.said;
  return Object.fromEntries(t.unit.forms.map((f) => [f, values[f] ?? '']));
};

/** Keeps a translation a reviewer stands by, and lets go of what was suggested for it. */
async function approve(host: Host, language: string, t: { file: string; section: string; unit: Unit }, values: Values, by: string, reviewer: string): Promise<void> {
  const key = nameOf(language, t.file, t.unit.id);
  const row = { key, language, file: t.file, section: t.section, message: t.unit.id, english: JSON.stringify(t.unit.english), values: JSON.stringify(values), state: 'approved', by, reviewer, at: now() };
  const [had] = (await host.collections.find('translations', { where: { key }, limit: 1 })).rows;
  if (had) await host.collections.update('translations', str(had.id), row);
  else await host.collections.insert('translations', row);
  for (const s of await every(host, 'suggestions', { message: key })) await host.collections.delete('suggestions', str(s.id));
}

const redirect = (to: string) => ({ status: 303, headers: { location: to }, body: '' });

/** The parts a form names, each once; anything that is not one is left out. */
function refs(form: URLSearchParams): { n: number; file: string; section: string; id: string }[] {
  const out: { n: number; file: string; section: string; id: string }[] = [];
  for (let n = 0; n < PAGE_TEXTS; n++) {
    const ref = read<unknown>(form.get(`m${n}`), null);
    if (Array.isArray(ref) && ref.length === 3 && ref.every((p) => typeof p === 'string')) out.push({ n, file: str(ref[0]), section: str(ref[1]), id: str(ref[2]) });
  }
  return out;
}

const typed = (form: URLSearchParams, n: string, unit: Unit): Values => Object.fromEntries(unit.forms.map((f) => [f, form.get(`t${n}${f ? `_${f}` : ''}`) ?? '']));

/** The glossary's words that a text uses. */
function termsIn(unit: Unit, glossary: Words): Shown['terms'] {
  const text = Object.values(unit.english).join(' ').toLowerCase();
  return Object.entries(glossary)
    .filter(([term]) => new RegExp(`(^|[^a-z])${term.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s?([^a-z]|$)`).test(text))
    .slice(0, 6)
    .map(([term, says]) => ({ term, says }));
}

const counted = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const actions = {
  /** Every language, and how far it is. */
  async languages(input: Request, host: Host) {
    const site = await host.site();
    const rows: LanguageRow[] = [];
    for (const l of (await host.collections.list('languages')).sort((a, b) => str(a.name).localeCompare(str(b.name)))) {
      const code = str(l.code);
      rows.push({
        code,
        name: str(l.name),
        total: Number(l.total) || 0,
        translated: Number(l.translated) || 0,
        reviewed: await countOf(host, 'translations', { language: code, state: 'approved' }),
        waiting: await countOf(host, 'suggestions', { language: code }),
      });
    }
    return languagesPage({ site: site.name, signedIn: !!input.visitor }, rows);
  },

  /** A language's parts; the texts of one, with a field for each; or those a search finds. A form sent back keeps what changed. */
  async work(input: Request, host: Host) {
    const site = await host.site();
    const query = input.query ?? {};
    const who = await whoIs(host, input);
    const frame = { site: site.name, signedIn: !!who };
    const row = await languageAt(host, query.language);
    if (!row) return page(frame, 'No such language', `<p>Choose one of <a href="${at('languages')}">the languages</a>.</p>`, 404);
    const language = { code: str(row.code), name: str(row.name) };
    const reviewer = who?.reviews(language.code) ?? false;
    const file = str(query.file);
    const section = str(query.section);
    const q = str(query.q).trim().slice(0, 100);

    if (!file && !q) {
      const [english, kept] = await Promise.all([textsOf(host, 'en'), every(host, 'translations', { language: language.code, state: 'approved' })]);
      const done = new Map<string, number>();
      for (const r of kept) done.set(`${str(r.file)}|${str(r.section)}`, (done.get(`${str(r.file)}|${str(r.section)}`) ?? 0) + 1);
      const parts: PartRow[] = [...english].map(([place, words]) => {
        const [f = '', s = ''] = place.split('|');
        return { file: f, section: s, name: partName(f, s), total: unitsOf(f, words, language.code).length, reviewed: done.get(place) ?? 0 };
      });
      parts.sort((a, b) => a.name.localeCompare(b.name));
      return partsPage(frame, language, parts, reviewer, reviewer ? await countOf(host, 'suggestions', { language: language.code }) : 0);
    }

    const asked = { language: language.code, ...(q ? { q } : { file, section, show: query.show === 'all' ? 'all' : '' }) };
    const visitor = who?.id ?? '';
    const texts = await textsIn(host, language.code, q ? undefined : { file, section }, visitor);
    const found = (t: Text): boolean => [...Object.values(t.unit.english), ...Object.values(shownIn(t))].some((w) => w.toLowerCase().includes(q.toLowerCase()));
    const listed = texts.filter((t) => (q ? found(t) : query.show === 'all' || (!reviewed(t) && !t.mine)));

    const glossary = read<Words>((await host.collections.find('texts', { where: { language: `glossary-${language.code}` }, limit: 1 })).rows[0]?.data, {});
    const draw = (t: Text, over: Partial<Shown> = {}): Shown => {
      const values = shownIn(t);
      return {
        ref: JSON.stringify([t.file, t.section, t.unit.id]),
        unit: t.unit,
        file: t.file,
        values,
        mark: markOf(values),
        state: t.mine ? 'yours' : reviewed(t) ? 'reviewed' : t.kept ? 'changed' : t.draft ? 'draft' : 'empty',
        terms: termsIn(t.unit, glossary),
        ...over,
      };
    };
    const title = q ? `${language.name}: “${q}”` : `${language.name}: ${partName(file, section)}`;

    if (input.method === 'POST') {
      if (!who) return redirect('/_/account');
      if (!ownForm(input, site.url)) return page(frame, 'Not saved', note('This form did not come from this site. Go back and try again.', true), 403);
      const form = new URLSearchParams(input.body ?? '');
      const wrong: Shown[] = [];
      let kept = 0;
      let room = reviewer ? Number.POSITIVE_INFINITY : WAITING_MOST - (await countOf(host, 'suggestions', { by: who.id }));
      for (const ref of refs(form)) {
        const t = texts.find((x) => x.file === ref.file && x.section === ref.section && x.unit.id === ref.id);
        if (!t) continue;
        const values = tidy(t.unit, typed(form, String(ref.n), t.unit));
        const ticked = form.get(`ok${ref.n}`) === 'yes';
        const drawn = form.get(`h${ref.n}`) ?? '';
        if (markOf(values) === drawn && !ticked) continue;
        if (!Object.values(values).some((w) => w.trim())) continue;
        // Ticked as right, but someone changed it meanwhile: it is shown again, as it is now.
        const problem = markOf(values) === drawn && drawn !== markOf(shownIn(t)) ? 'It was changed by someone else meanwhile. This is what it says now.' : problemOf(t.unit, values);
        if (problem) {
          wrong.push(draw(t, { problem, ticked, ...(problem.startsWith('It was') ? {} : { values, mark: drawn }) }));
          continue;
        }
        if (reviewer) await approve(host, language.code, t, values, t.mine ? who.id : same(values, current(t)) ? str(t.kept?.by) : who.id, who.id);
        else {
          if (reviewed(t) && same(values, current(t))) continue;
          if (!t.mine && room <= 0) {
            wrong.push(draw(t, { values, mark: drawn, problem: `You have ${WAITING_MOST} suggestions waiting for a reviewer. Send more once some of them are read.` }));
            continue;
          }
          const message = nameOf(language.code, t.file, t.unit.id);
          const suggestion = { key: `${message}|${who.id}`, message, language: language.code, file: t.file, section: t.section, text: t.unit.id, english: JSON.stringify(t.unit.english), values: JSON.stringify(values), by: who.id, name: who.name, at: now() };
          if (t.mine) await host.collections.update('suggestions', str(t.mine.id), suggestion);
          else {
            await host.collections.insert('suggestions', suggestion);
            room--;
          }
        }
        kept++;
      }
      if (!wrong.length) return redirect(at('work', { ...asked, saved: kept, as: reviewer ? 'reviewed' : 'sent' }));
      const told = `${kept ? `${counted(kept, 'text was', 'texts were')} saved. ` : ''}${counted(wrong.length, 'text was', 'texts were')} not saved; ${wrong.length === 1 ? 'it is' : 'they are'} below, with the reason.`;
      return workPage(frame, { language, title, query: asked, items: wrong, more: 0, next: '', reviewer, told, failed: true });
    }

    // As many as one form may send back.
    const from = Math.max(0, Math.floor(Number(query.from)) || 0);
    const items: Shown[] = [];
    let letters = 0;
    for (const t of listed.slice(from, from + PAGE_TEXTS)) {
      const more = Math.max(...Object.values(t.unit.english).map((w) => w.length)) * t.unit.forms.length;
      if (items.length && letters + more > PAGE_LETTERS) break;
      letters += more;
      items.push(draw(t));
    }
    const more = Math.max(0, listed.length - from - items.length);
    const saved = Number(query.saved) || 0;
    const told = query.saved === undefined ? '' : !saved ? 'Nothing was changed or ticked, so nothing was sent.' : query.as === 'reviewed' ? `${counted(saved, 'text', 'texts')} saved as reviewed.` : `${counted(saved, 'text', 'texts')} sent to a reviewer. Thank you.`;
    return workPage(frame, { language, title, query: asked, items, more, next: more ? at('work', { ...asked, from: from + items.length }) : '', reviewer, told });
  },

  /** What waits in a language, for its reviewers: approved, changed or not, or rejected. */
  async review(input: Request, host: Host) {
    const site = await host.site();
    const who = await whoIs(host, input);
    const frame = { site: site.name, signedIn: !!who };
    if (!who) return redirect('/_/account');
    const row = await languageAt(host, input.query?.language);
    if (!row || !who.reviews(str(row.code))) return page(frame, 'For reviewers', '<p>This page is for the reviewers of a language. They are chosen from those who translated a good share of it.</p>', 403);
    const language = { code: str(row.code), name: str(row.name) };

    let wrong: { id: string; values: Values; problem: string } | null = null;
    if (input.method === 'POST') {
      if (!ownForm(input, site.url)) return page(frame, 'Not saved', note('This form did not come from this site. Go back and try again.', true), 403);
      const form = new URLSearchParams(input.body ?? '');
      const id = form.get('id') ?? '';
      const s = id ? await host.collections.read('suggestions', id) : null;
      const done = (as: string) => redirect(at('review', { language: language.code, done: as }));
      if (!s || s.language !== language.code) return done('gone');
      const place = { file: str(s.file), section: str(s.section) };
      const unit = unitsOf(place.file, (await textsOf(host, 'en', place)).get(`${place.file}|${place.section}`) ?? {}, language.code).find((u) => u.id === s.text);
      if (form.get('do') === 'reject' || !unit) {
        await host.collections.delete('suggestions', id);
        return done(unit ? 'rejected' : 'gone');
      }
      if (form.get('do') !== 'approve') return done('gone');
      const values = tidy(unit, typed(form, id, unit));
      const problem = problemOf(unit, values);
      if (!problem) {
        await approve(host, language.code, { ...place, unit }, values, str(s.by), who.id);
        return done('approved');
      }
      wrong = { id, values, problem };
    }

    const { rows, count } = await host.collections.find('suggestions', { where: { language: language.code }, order: 'at', limit: REVIEWS });
    // A text that could not be saved is drawn again, whatever its place.
    if (wrong && !rows.some((r) => r.id === wrong.id)) rows.unshift(...[await host.collections.read('suggestions', wrong.id)].flatMap((r) => (r ? [r] : [])));
    const items: Waiting[] = [];
    const parts = new Map<string, Text[]>();
    for (const s of rows) {
      const place = `${str(s.file)}|${str(s.section)}`;
      if (!parts.has(place)) parts.set(place, await textsIn(host, language.code, { file: str(s.file), section: str(s.section) }, ''));
      const t = parts.get(place)?.find((x) => x.unit.id === s.text);
      const english = read<Values>(s.english, {});
      // A text English no longer has can only be let go: it is shown as it was suggested.
      const unit = t?.unit ?? { id: str(s.text), english, forms: Object.keys(read<Values>(s.values, {})) };
      const bad = wrong?.id === s.id ? wrong : null;
      items.push({ id: str(s.id), unit, file: str(s.file), now: t ? current(t) : null, read: t ? reviewed(t) : false, values: bad?.values ?? read<Values>(s.values, {}), by: str(s.name), stale: !t || !same(english, unit.english), ...(bad ? { problem: bad.problem } : {}) });
    }
    const told = wrong ? 'It was not saved: the reason is below.' : ({ approved: 'Approved.', rejected: 'Rejected.', gone: 'That suggestion is no longer waiting.' }[str(input.query?.done)] ?? '');
    return reviewPage(frame, language, items, count, told, !!wrong);
  },

  /**
   * What people approved in a language, five hundred at a time, for the
   * repository's workflow. Public, as the translations are; nobody is named.
   */
  async exported(input: Request, host: Host) {
    const row = await languageAt(host, input.query?.language);
    if (!row) return { status: 404, body: { error: 'no such language' } };
    const offset = Math.max(0, Math.floor(Number(input.query?.offset)) || 0);
    const { rows, count } = await host.collections.find('translations', { where: { language: str(row.code), state: 'approved' }, order: 'key', limit: FIND, offset });
    return {
      status: 200,
      body: { language: str(row.code), count, offset, messages: rows.map((r) => ({ file: str(r.file), id: str(r.message), english: read<Values>(r.english, {}), words: read<Values>(r.values, {}) })) },
    };
  },

  /**
   * The texts, brought from the repository: only the parts that changed are
   * written. A reviewed text whose English changed is asked about again; one
   * English no longer has is set aside, and comes back if the English does.
   */
  async bring(_input: unknown, host: Host) {
    const [settings] = await host.collections.list('settings');
    const repository = str(settings?.repository).trim() || REPOSITORY;
    if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) throw new Error('the repository is written as owner/name');
    const get = async (path: string): Promise<string | null> => {
      const answer = await host.fetch(`https://raw.githubusercontent.com/${repository}/main/${path}`);
      if (answer.status === 404) return null;
      if (answer.status !== 200) throw new Error(`${path}: GitHub answered ${answer.status}`);
      return answer.body;
    };
    const config = JSON.parse((await get('languages.config.json')) ?? '{}') as { languages?: { language?: unknown; name?: unknown }[]; extensions?: unknown[] };
    const languages = (config.languages ?? []).flatMap((l) => (/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(str(l.language)) && l.language !== 'en' ? [{ code: str(l.language), name: str(l.name).slice(0, 80) || str(l.language) }] : []));
    const files = [CORE, ...(config.extensions ?? []).map(str).filter((n) => /^[a-z][a-z0-9-]{1,39}$/.test(n) && n !== CORE)];
    const pathOf = (file: string, language: string): string => (file === CORE ? `core/${language}.json` : `extensions/${file}/${language}.json`);

    const wanted = [...['en', ...languages.map((l) => l.code)].flatMap((language) => files.map((file) => ({ language, file, path: pathOf(file, language) }))), ...languages.map((l) => ({ language: l.code, file: '', path: `glossary/${l.code}.csv` }))];
    const got = new Map<string, Words>();
    const rows: Row[] = [];
    for (let i = 0; i < wanted.length; i += 8) {
      await Promise.all(
        wanted.slice(i, i + 8).map(async ({ language, file, path }) => {
          const body = await get(path);
          if (body === null) return;
          if (!file) {
            const words = Object.fromEntries(readCsv(body).flatMap((r) => (r.source && r.target ? [[r.source, r.target]] : [])));
            rows.push({ key: `glossary-${language}`, language: `glossary-${language}`, file: '', section: '', data: JSON.stringify(words) });
            return;
          }
          const parsed = JSON.parse(body) as Record<string, unknown>;
          // An extension's words are keyed by their English, which may hold full stops: never read as nested.
          const words = file === CORE ? flat(parsed) : Object.fromEntries(Object.entries(parsed).filter((e): e is [string, string] => typeof e[1] === 'string'));
          got.set(`${language}|${file}`, words);
          rows.push(...rowsOf(language, file, words));
        }),
      );
    }
    // Never read a repository that answers wrongly as one that lost its texts.
    if (!Object.keys(got.get(`en|${CORE}`) ?? {}).length || !languages.length) throw new Error(`${repository} has no core/en.json, or no languages`);

    let changed = 0;
    const had = new Map((await host.collections.list('texts')).map((r) => [str(r.key), r]));
    for (const row of rows) {
      const before = had.get(str(row.key));
      had.delete(str(row.key));
      if (before?.data === row.data) continue;
      changed++;
      if (before) await host.collections.update('texts', str(before.id), row);
      else await host.collections.insert('texts', row);
    }
    for (const gone of had.values()) await host.collections.delete('texts', str(gone.id));

    const kept = new Map((await host.collections.list('languages')).map((r) => [str(r.code), r]));
    for (const { code, name } of languages) {
      const units = new Map<string, { unit: Unit; section: string }>();
      let total = 0;
      let translated = 0;
      for (const file of files) {
        for (const unit of unitsOf(file, got.get(`en|${file}`) ?? {}, code)) {
          units.set(nameOf(code, file, unit.id), { unit, section: partOf(file, unit.id) });
          total++;
          if (valuesIn(unit, got.get(`${code}|${file}`) ?? {})) translated++;
        }
      }
      for (const t of await every(host, 'translations', { language: code })) {
        const now = units.get(str(t.key));
        const state = !now ? 'gone' : same(read<Values>(t.english, {}), now.unit.english) ? 'approved' : 'changed';
        if (state !== t.state) await host.collections.update('translations', str(t.id), { state });
      }
      const row = { code, name, total, translated };
      const before = kept.get(code);
      kept.delete(code);
      if (!before) await host.collections.insert('languages', row);
      else if (before.name !== name || before.total !== total || before.translated !== translated) await host.collections.update('languages', str(before.id), row);
    }
    for (const gone of kept.values()) await host.collections.delete('languages', str(gone.id));
    return { say: `${languages.length} languages. ${counted(changed, 'part', 'parts')} of the texts changed.` };
  },

  /** What a volunteer sees in My account: the languages they wrote in. */
  async mine(input: { visitor?: unknown }, host: Host) {
    const visitor = str(input.visitor);
    const rows = [];
    for (const l of visitor ? await host.collections.list('languages') : []) {
      const [waiting, taken] = [await countOf(host, 'suggestions', { by: visitor, language: str(l.code) }), await countOf(host, 'translations', { by: visitor, language: str(l.code) })];
      if (waiting || taken) rows.push({ title: str(l.name), state: `${counted(taken, 'text', 'texts')} approved, ${waiting} waiting`, href: at('work', { language: str(l.code) }) });
    }
    return { rows, empty: '' };
  },

  /** What it keeps of a visitor, for them to download. */
  async data(input: { visitor?: unknown }, host: Host) {
    const by = str(input.visitor);
    const say = (r: Row, text: unknown) => ({ language: r.language, text, translation: Object.values(read<Values>(r.values, {})).join(' / '), at: r.at });
    if (!by) return {};
    // The newest of them: a download holds 256 KB of each extension at most.
    const [waiting, approved] = await Promise.all([host.collections.find('suggestions', { where: { by }, order: '-at', limit: 300 }), host.collections.find('translations', { where: { by }, order: '-at', limit: 300 })]);
    return { suggestionsWaiting: waiting.count, translationsApproved: approved.count, newestWaiting: waiting.rows.map((r) => say(r, r.text)), newestApproved: approved.rows.map((r) => say(r, r.message)) };
  },

  /** A visitor who left: what waited goes; what was approved stays, under no name. */
  async forget(input: { visitor?: unknown; id?: unknown }, host: Host) {
    const visitor = str(input.visitor) || str(input.id);
    if (!visitor) return;
    for (const s of await every(host, 'suggestions', { by: visitor })) await host.collections.delete('suggestions', str(s.id));
    for (const field of ['by', 'reviewer']) for (const t of await every(host, 'translations', { [field]: visitor })) await host.collections.update('translations', str(t.id), { [field]: '' });
  },
};
