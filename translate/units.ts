/**
 * What a message is, and when a translation of it may be kept (ADR 0137 d2,
 * ADR 0164): the same rules as the program's own tool and the AI's drafts, so
 * nothing a volunteer writes here breaks a site that speaks their language.
 */

/** The CLDR forms a number may ask for, in order. */
export const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'] as const;
const SUFFIX = new RegExp(`^(.+)_(${FORMS.join('|')})$`);

/** Words by form; a message that does not depend on a number has the one form ''. */
export type Values = Record<string, string>;
/** Words by key, as a file of the repository holds them. */
export type Words = Record<string, string>;

/** One thing to translate: a message, with every form of it its language needs. */
export interface Unit {
  id: string;
  english: Values;
  forms: string[];
}

/** The file of the program's own words; every other file is an extension's, keyed by its English. */
export const CORE = 'core';

/** A file written nested (`{ "admin": { … } }`), read as flat keys. */
export function flat(value: unknown, prefix = ''): Words {
  const out: Words = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [key, inner] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (typeof inner === 'string') out[path] = inner;
    else Object.assign(out, flat(inner, path));
  }
  return out;
}

/** The part of the program a key belongs to: `admin.shop`. An extension's words are one part. */
export const sectionOf = (file: string, key: string): string => (file === CORE ? key.split('.').slice(0, 2).join('.').replace(SUFFIX, '$1') : '');

/** The forms a number needs in a language. */
export function formsOf(language: string): string[] {
  const needs = new Intl.PluralRules(language).resolvedOptions().pluralCategories as string[];
  return FORMS.filter((f) => needs.includes(f));
}

/** The messages of a file's English, in its order; a message that depends on a number is one. */
export function unitsOf(file: string, english: Words, language: string): Unit[] {
  const out: Unit[] = [];
  const plurals = new Map<string, Unit>();
  for (const [key, text] of Object.entries(english)) {
    const match = file === CORE ? SUFFIX.exec(key) : null;
    const base = match?.[1] ?? '';
    if (match && english[`${base}_other`] !== undefined) {
      let unit = plurals.get(base);
      if (!unit) {
        unit = { id: base, english: {}, forms: formsOf(language) };
        plurals.set(base, unit);
        out.push(unit);
      }
      unit.english[match[2] as string] = text;
      // A form of its own for none ("No orders"), which English has and the language's rules do not ask for.
      if (match[2] === 'zero' && !unit.forms.includes('zero')) unit.forms = ['zero', ...unit.forms];
    } else if (text.trim()) out.push({ id: key, english: { '': text }, forms: [''] });
  }
  return out;
}

export const keyOf = (id: string, form: string): string => (form ? `${id}_${form}` : id);

/** A unit's words in a language's file; null while a form is missing. */
export function valuesIn(unit: Unit, words: Words): Values | null {
  const out: Values = {};
  for (const form of unit.forms) {
    const text = words[keyOf(unit.id, form)];
    if (!text?.trim()) return null;
    out[form] = text;
  }
  return out;
}

/** The English a form is translated from. */
export const englishFor = (unit: Unit, form: string): string => unit.english[form] ?? unit.english.other ?? '';

const places = (text: string): string[] => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] as string))].sort();
/** Web addresses, but not the made-up ones a language writes its own way (`https://shop.example.com`, `https://magazin.exemplu.ro`). */
const addresses = (text: string): string[] => (text.match(/(?:https?:)?\/\/[a-z0-9][^\s"'<>)]*/gi) ?? []).filter((a) => !/^(?:https?:)?\/\/([a-z0-9-]+\.)*(example|exemple|exemplo|exemplu|ejemplo|esempio|beispiel)\.[a-z]+/i.test(a));
/** Marks of HTML; not `<file>`, which stands for a name and is translated. */
const tags = (text: string): string[] => (text.match(/<\/?(?:a|b|br|code|em|i|iframe|img|input|kbd|link|meta|object|p|script|small|span|strong|style|sub|sup|svg|u)\b[^>]*>/gi) ?? []).map((t) => t.toLowerCase()).sort();

/** The words as they are kept: line ends as the program writes them, and the spaces the English begins and ends with. */
export function tidy(unit: Unit, values: Values): Values {
  return Object.fromEntries(
    unit.forms.map((form) => {
      const english = englishFor(unit, form);
      const text = (values[form] ?? '').replace(/\r\n?/g, '\n').trim();
      return [form, text && `${/^\s*/.exec(english)?.[0] ?? ''}${text}${/\s*$/.exec(english)?.[0] ?? ''}`];
    }),
  );
}

/** Why a translation cannot be kept, in words its writer reads; '' when it can. */
export function problemOf(unit: Unit, values: Values): string {
  for (const form of unit.forms) {
    const text = values[form] ?? '';
    const said = form ? `The form “${form}”` : 'It';
    const english = englishFor(unit, form);
    if (!text.trim()) return `${said} is empty.`;
    if (text.length > english.length * 4 + 200) return `${said} is much longer than the English.`;
    const [want, has] = [places(english), places(text)];
    const extra = has.find((p) => !want.includes(p) && !(form && places(unit.english.other ?? '').includes(p)));
    if (extra) return `${said} has {${extra}}, which the English does not have.`;
    // A form may say the number in words ("one article"); every other place is needed.
    const lost = want.find((p) => !has.includes(p) && !(p === 'count' && form && form !== 'other'));
    if (lost) return `${said} must keep {${lost}} exactly as it is.`;
    if (addresses(text).some((a) => !english.includes(a))) return `${said} has a web address the English does not have.`;
    if (tags(text).join() !== tags(english).join()) return `${said} must keep the English's tags, such as <b>, exactly as they are.`;
  }
  return '';
}

/** Whether two translations say the same. */
export const same = (a: Values | null, b: Values | null): boolean => {
  if (!a || !b) return a === b;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].every((k) => (a[k] ?? '').trim() === (b[k] ?? '').trim());
};

/** A short mark of a text (FNV-1a, twice): whether a field was changed since it was drawn, and a name for a row. */
export function mark(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 13;
  }
  return (a >>> 0).toString(36).padStart(7, '0') + (b >>> 0).toString(36).padStart(7, '0');
}
export const markOf = (values: Values | null): string => mark(JSON.stringify(Object.entries(values ?? {}).map(([k, v]) => [k, v.trim()])));

/** A CSV file with a header, as the glossary is written: quotes doubled inside quotes. */
export function readCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      rows.push([...row, cell.replace(/\r$/, '')]);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  const [head = [], ...rest] = rows;
  return rest.filter((r) => r.some(Boolean)).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
