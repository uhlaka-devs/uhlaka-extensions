/**
 * The pages volunteers translate on (ADR 0164), whole documents with no
 * script: the site's rules for what an extension may draw (`{ page }`) have
 * no fields to type in but a block's, and those are counted, at most twenty
 * sent in ten minutes. Every word drawn here goes through {@link esc}.
 */
import { englishFor, type Unit, type Values } from './units.ts';

export const esc = (text: unknown): string => String(text ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** An address of this extension, with what it asks. */
export const at = (path: string, query: Record<string, string | number | undefined> = {}): string => {
  const q = new URLSearchParams(Object.entries(query).flatMap(([k, v]) => (v === undefined || v === '' ? [] : [[k, String(v)]])));
  return `/_/x/translate/${path}${q.size ? `?${q}` : ''}`;
};
const link = (href: string, words: string, more = ''): string => `<a href="${esc(href)}"${more}>${esc(words)}</a>`;

const CSS = `
:root{color-scheme:light dark;--bg:#fff;--soft:#f4f5f9;--ink:#15182b;--dim:#5a607a;--line:#d5d8e4;--accent:#2337a8;--on:#fff;--good:#1b7a43;--warn:#8a5a00;--bad:#b3261e}
@media(prefers-color-scheme:dark){:root{--bg:#11131f;--soft:#1a1d2d;--ink:#eceefa;--dim:#a5abc6;--line:#343953;--accent:#9fb0ff;--on:#11131f;--good:#6fd39a;--warn:#f0c05a;--bad:#ff9b92}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:1rem/1.55 system-ui,sans-serif}
a{color:var(--accent)}
header,main,footer{max-width:62rem;margin:0 auto;padding:1rem}
header{display:flex;flex-wrap:wrap;gap:.25rem 1.25rem;align-items:baseline;border-bottom:1px solid var(--line)}
header strong{margin-inline-end:auto}
h1{font-size:1.7rem;line-height:1.2;margin:1rem 0 .5rem}
h2{font-size:1.15rem;margin:2rem 0 .5rem}
p{margin:.5rem 0;max-width:46rem}
.dim,footer{color:var(--dim);font-size:.9rem}
table{border-collapse:collapse;width:100%}
th,td{text-align:start;padding:.55rem .5rem .55rem 0;border-bottom:1px solid var(--line);vertical-align:middle}
th{font-size:.85rem;color:var(--dim);font-weight:600}
progress{accent-color:var(--good);width:7rem;max-width:22vw;vertical-align:middle}
.item{border:1px solid var(--line);border-radius:.6rem;padding:1rem;margin:0 0 1rem;scroll-margin-top:1rem}
.item.wrong{border-color:var(--bad)}
.english{font-size:1.05rem;margin:0 0 .5rem;white-space:pre-wrap;overflow-wrap:anywhere}
.key{font:.8rem/1.4 ui-monospace,monospace;color:var(--dim);overflow-wrap:anywhere;margin:0 0 .4rem}
label{display:block;margin:.5rem 0 .2rem;font-size:.9rem;color:var(--dim)}
textarea,input[type=search],select{font:inherit;color:inherit;background:var(--bg);border:1px solid var(--dim);border-radius:.4rem;padding:.5rem;max-width:100%}
textarea{width:100%;field-sizing:content;min-height:2.6rem;resize:vertical;display:block}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.ok{display:flex;gap:.5rem;align-items:center;color:var(--ink);margin:.7rem 0 0}
.ok input{width:1.15rem;height:1.15rem;accent-color:var(--accent)}
button{font:inherit;font-weight:600;border-radius:.4rem;border:1px solid var(--accent);background:var(--accent);color:var(--on);padding:.55rem 1.1rem;cursor:pointer;min-height:2.75rem}
button.quiet{background:transparent;color:var(--accent)}
.bar{display:flex;flex-wrap:wrap;gap:.6rem;align-items:end;margin:1rem 0}
.bar label{margin:0}
.save{position:sticky;bottom:0;background:var(--bg);border-top:1px solid var(--line);padding:.75rem 0;display:flex;flex-wrap:wrap;gap:.75rem;align-items:center}
.note{border-inline-start:4px solid var(--accent);background:var(--soft);padding:.6rem .9rem;margin:1rem 0;max-width:none}
.note.bad{border-color:var(--bad)}
.state{font-size:.85rem;font-weight:600}
.good{color:var(--good)}.warn{color:var(--warn)}.bad{color:var(--bad)}
.terms{font-size:.85rem;color:var(--dim);margin:.4rem 0 0}
code{font-family:ui-monospace,monospace}
@media(max-width:36rem){table.wide thead{display:none}table.wide tr{display:block;padding:.5rem 0;border-bottom:1px solid var(--line)}table.wide td{display:block;border:0;padding:.1rem 0}table.wide td[data-of]::before{content:attr(data-of) ': ';color:var(--dim)}}
`;

export interface Frame {
  site: string;
  signedIn: boolean;
}

/** A whole page. */
export const page = (frame: Frame, title: string, body: string, status = 200) => ({
  status,
  headers: { 'content-type': 'text/html' },
  body: `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)} · ${esc(frame.site)}</title><style>${CSS}</style></head>
<body>
<header><strong>${link('/', frame.site)}</strong><nav>${link(at('languages'), 'Languages')}</nav>${frame.signedIn ? link('/_/account', 'My account') : link('/_/account', 'Sign in or make an account')}</header>
<main>
<h1>${esc(title)}</h1>
${body}
</main>
<footer>Translations are published under the MIT licence. By sending one, you agree to that.</footer>
</body></html>`,
});

export const note = (words: string, bad = false): string => `<p class="note${bad ? ' bad' : ''}" role="${bad ? 'alert' : 'status'}">${esc(words)}</p>`;

const percent = (part: number, all: number): number => (all ? Math.floor((part / all) * 100) : 0);
const bar = (part: number, all: number, of: string): string => `<progress max="${all || 1}" value="${Math.min(part, all)}" aria-label="${esc(of)}"></progress> ${percent(part, all)}%`;

export interface LanguageRow {
  code: string;
  name: string;
  total: number;
  translated: number;
  reviewed: number;
  waiting: number;
}

export const languagesPage = (frame: Frame, rows: LanguageRow[]) =>
  page(
    frame,
    'Translate into your language',
    `<p>Each language starts as a draft by AI. People who speak it read the drafts and correct them. You do not need to know how to program.</p>
${rows.length ? '' : note('The texts have not been brought here yet. Come back in a little while.')}
<table class="wide"><thead><tr><th>Language</th><th>Translated</th><th>Reviewed by people</th><th>Suggestions waiting</th></tr></thead><tbody>
${rows.map((r) => `<tr><td>${link(at('work', { language: r.code }), r.name, ` lang="${esc(r.code)}"`)}</td><td data-of="Translated">${bar(r.translated, r.total, `${r.name}: translated`)}</td><td data-of="Reviewed by people">${bar(r.reviewed, r.total, `${r.name}: reviewed by people`)}</td><td data-of="Suggestions waiting">${r.waiting}</td></tr>`).join('\n')}
</tbody></table>`,
  );

export interface PartRow {
  file: string;
  section: string;
  name: string;
  total: number;
  reviewed: number;
}

const search = (language: string, q: string): string =>
  `<form class="bar" method="get" action="${at('work')}" role="search"><input type="hidden" name="language" value="${esc(language)}"><div><label for="q">Find a text, in English or in the translation</label><input id="q" type="search" name="q" value="${esc(q)}" maxlength="100" required></div><button class="quiet" type="submit">Find</button></form>`;

/** A language: its parts, and how much of each people have reviewed. */
export const partsPage = (frame: Frame, language: { code: string; name: string }, parts: PartRow[], reviewer: boolean, waiting: number) => {
  const of = (title: string, rows: PartRow[]) =>
    rows.length
      ? `<h2>${esc(title)}</h2><table><thead><tr><th>Part</th><th>Texts</th><th>Reviewed by people</th></tr></thead><tbody>${rows
          .map((p) => `<tr><td>${link(at('work', { language: language.code, file: p.file, section: p.section }), p.name)}</td><td>${p.total}</td><td>${bar(p.reviewed, p.total, `${p.name}: reviewed by people`)}</td></tr>`)
          .join('')}</tbody></table>`
      : '';
  const all = parts.reduce((n, p) => n + p.total, 0);
  const done = parts.reduce((n, p) => n + p.reviewed, 0);
  const start = parts.find((p) => p.file === 'core' && p.reviewed < p.total) ?? parts.find((p) => p.reviewed < p.total);
  return page(
    frame,
    language.name,
    `<p>${done} of ${all} texts reviewed by people. ${start ? `${link(at('work', { language: language.code, file: start.file, section: start.section }), `Start with “${start.name}”`)}, or choose a part you know.` : 'Everything is reviewed. Thank you.'}</p>
${reviewer ? `<p>${link(at('review', { language: language.code }), `Suggestions waiting for a reviewer: ${waiting}`)}</p>` : ''}
${search(language.code, '')}
${of('What visitors of a site read', parts.filter((p) => p.file === 'core' && p.section.startsWith('site.')))}
${of('The admin', parts.filter((p) => p.file === 'core' && !p.section.startsWith('site.')))}
${of('Extensions', parts.filter((p) => p.file !== 'core'))}`,
  );
};

export interface Shown {
  /** `[file, section, id]`, as the form sends it back. */
  ref: string;
  unit: Unit;
  file: string;
  /** What the fields hold. */
  values: Values;
  /** The mark of what was drawn, to tell what was changed. */
  mark: string;
  state: 'reviewed' | 'changed' | 'yours' | 'draft' | 'empty';
  problem?: string;
  ticked?: boolean;
  terms: { term: string; says: string }[];
}

const STATES: Record<Shown['state'], [string, string]> = {
  reviewed: ['good', 'Reviewed by people'],
  changed: ['warn', 'The English changed since this was reviewed: read it again'],
  yours: ['warn', 'Your suggestion, waiting for a reviewer'],
  draft: ['dim', 'A draft by AI, not read by anyone yet'],
  empty: ['dim', 'Not translated yet'],
};

/** When a form is used, for a language with more than one and many. */
const formName = (language: string, form: string): string => {
  if (form === 'zero') return 'none';
  const rules = new Intl.PluralRules(language);
  const some = Array.from({ length: 201 }, (_, n) => n).filter((n) => rules.select(n) === form).slice(0, 4);
  return some.length ? `for ${some.join(', ')}${some.length === 4 ? '…' : ''}` : 'for large round numbers and parts';
};

const english = (unit: Unit): string => {
  const forms = Object.entries(unit.english);
  return forms.map(([form, text]) => `<p class="english">${forms.length > 1 ? `<span class="dim">${esc(form)}: </span>` : ''}${esc(text)}</p>`).join('');
};

const fields = (language: string, n: string, unit: Unit, values: Values, locked: boolean): string =>
  unit.forms
    .map((form) => {
      const id = `t${n}${form ? `_${form}` : ''}`;
      const rows = Math.min(8, Math.max(1, Math.ceil(englishFor(unit, form).length / 75)));
      return `<label for="${id}">Translation${form ? `, ${esc(formName(language, form))}` : ''}</label><textarea id="${id}" name="${id}" lang="${esc(language)}" dir="auto" rows="${rows}"${locked ? ' readonly' : ''}>\n${esc(values[form] ?? '')}</textarea>`;
    })
    .join('');

const terms = (list: Shown['terms'], language: string): string => (list.length ? `<p class="terms">Words to use: ${list.map((t) => `${esc(t.term)} → <span lang="${esc(language)}">${esc(t.says)}</span>`).join(' · ')}</p>` : '');

export interface WorkView {
  language: { code: string; name: string };
  title: string;
  /** What the page was asked for: kept as the form is sent. */
  query: Record<string, string>;
  items: Shown[];
  /** How many there are beside those drawn. */
  more: number;
  next: string;
  reviewer: boolean;
  told?: string;
  failed?: boolean;
}

/** The texts of a part, or those a search found, with a field for each. */
export const workPage = (frame: Frame, v: WorkView) => {
  const q = v.query.q ?? '';
  const locked = !frame.signedIn;
  const keep = (over: Record<string, string>) => at('work', { ...v.query, page: '', ...over });
  return page(
    frame,
    v.title,
    `<p>${link(at('work', { language: v.language.code }), `All of ${v.language.name}`)}</p>
${v.told ? note(v.told, v.failed) : ''}
${locked ? `<p class="note">${link('/_/account', 'Sign in or make an account')} to translate. Reading needs no account.</p>` : ''}
${q ? search(v.language.code, q) : `<p>${v.query.show === 'all' ? `Every text · ${link(keep({ show: '' }), 'Only what is left to read')}` : `Only what is left to read · ${link(keep({ show: 'all' }), 'Every text')}`}</p>`}
${v.items.length ? '' : note(q ? 'No text says that.' : 'Nothing is left to read here. Choose another part.')}
${
  v.items.length
    ? `<form method="post" action="${esc(at('work', v.query))}" accept-charset="utf-8">
${v.items
  .map((s, i) => {
    const [tone, words] = STATES[s.state];
    const n = String(i);
    return `<section class="item${s.problem ? ' wrong' : ''}" id="m${n}" aria-label="${esc(englishFor(s.unit, 'other') || Object.values(s.unit.english)[0])}">
${s.file === 'core' ? `<p class="key">${esc(s.unit.id)}</p>` : `<p class="key">${esc(s.file)}</p>`}
${english(s.unit)}
<input type="hidden" name="m${n}" value="${esc(s.ref)}"><input type="hidden" name="h${n}" value="${esc(s.mark)}">
${s.problem ? `<p class="bad" role="alert"><strong>Not saved.</strong> ${esc(s.problem)}</p>` : ''}
${fields(v.language.code, n, s.unit, s.values, locked)}
${terms(s.terms, v.language.code)}
<p class="state ${tone}">${esc(words)}</p>
${!locked && s.state !== 'reviewed' && s.state !== 'empty' && (s.state !== 'yours' || v.reviewer) ? `<label class="ok"><input type="checkbox" name="ok${n}" value="yes"${s.ticked ? ' checked' : ''}> I read it, and it is right</label>` : ''}
</section>`;
  })
  .join('\n')}
${locked ? '' : `<div class="save"><button type="submit">${v.reviewer ? 'Save as reviewed' : 'Send to a reviewer'}</button><span class="dim">Sends what you changed and what you ticked. Keep every <code>{place}</code> as it is.</span></div>`}
</form>`
    : ''
}
${v.next ? `<p>${link(v.next, `Next texts (${v.more} more)`)}</p>` : ''}`,
  );
};

export interface Waiting {
  id: string;
  unit: Unit;
  file: string;
  /** What sites say now; null when nothing does. */
  now: Values | null;
  /** Whether people reviewed it, or it is a draft. */
  read: boolean;
  values: Values;
  by: string;
  stale: boolean;
  problem?: string;
}

/** What volunteers suggested, for a reviewer to take or leave. */
export const reviewPage = (frame: Frame, language: { code: string; name: string }, items: Waiting[], count: number, told: string, failed = false) =>
  page(
    frame,
    `${language.name}: suggestions`,
    `<p>${link(at('work', { language: language.code }), `All of ${language.name}`)}</p>
${told ? note(told, failed) : ''}
<p>${count ? `${count} waiting, the oldest first. You may change the words before you approve them.` : 'No suggestion is waiting.'}</p>
${items
  .map(
    (s) => `<form class="item${s.problem ? ' wrong' : ''}" method="post" action="${esc(at('review', { language: language.code }))}" accept-charset="utf-8">
<p class="key">${esc(s.file === 'core' ? s.unit.id : s.file)}</p>
${english(s.unit)}
${s.stale ? '<p class="warn">The English changed since this was suggested.</p>' : ''}
<p class="dim">${s.now ? `${s.read ? 'Now, reviewed' : 'Now, a draft by AI'}: <span lang="${esc(language.code)}">${esc(Object.values(s.now).join(' / '))}</span>` : 'Not translated now.'}</p>
<input type="hidden" name="id" value="${esc(s.id)}">
${s.problem ? `<p class="bad" role="alert"><strong>Not saved.</strong> ${esc(s.problem)}</p>` : ''}
${fields(language.code, s.id, s.unit, s.values, false)}
<p class="dim">Suggested by ${esc(s.by || 'someone')}</p>
<div class="bar"><button type="submit" name="do" value="approve">Approve</button><button class="quiet" type="submit" name="do" value="reject">Reject</button></div>
</form>`,
  )
  .join('\n')}`,
  );
