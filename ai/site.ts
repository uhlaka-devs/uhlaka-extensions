/**
 * A site from its description (ADR 0157): what the model is asked, and the
 * shape it answers in. The program sends the lists to choose from with the
 * question, so a part, a style or a picture it gains needs no change here.
 * The program also checks every choice and every fact again: what is said
 * here makes a good answer likely, not a safe one certain.
 */
import type { Ask, Shape } from './providers.ts';
import { languageName } from './words.ts';

/** What the program sends with `site.draft`. */
export interface DraftInput {
  description: string;
  name: string;
  language: string;
  /** The site written before, and what the owner asked to be different since, the last one last. */
  before?: unknown;
  changes?: string[];
  parts: { id: string; says: string; items: string }[];
  styles: { id: string; says: string }[];
  palettes: { id: string; says: string }[];
  pictures: { id: string; shows: string }[];
  icons: string[];
  limits: { pages: number; sections: number; items: number };
}

const text = { type: 'string' } as const;
const oneOf = (ids: string[], none = false) => ({ type: 'string', enum: none ? ['', ...ids] : ids });
const object = (properties: Record<string, unknown>) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const listOf = (items: unknown) => ({ type: 'array', items });

/** Every field is asked for, as both services want it; an empty text is how one says nothing. */
export function siteShape(input: DraftInput): Shape {
  const item = object({ title: text, text, icon: oneOf(input.icons, true) });
  const section = object({ part: oneOf(input.parts.map((p) => p.id)), title: text, text, button: text, to: text, picture: oneOf(input.pictures.map((p) => p.id), true), items: listOf(item) });
  const page = object({ slug: text, title: text, description: text, menu: { type: 'boolean' }, sections: listOf(section) });
  return {
    name: 'site',
    schema: object({
      style: oneOf(input.styles.map((s) => s.id), true),
      palette: oneOf(input.palettes.map((p) => p.id), true),
      footer: text,
      button: text,
      to: text,
      phone: text,
      email: text,
      street: text,
      city: text,
      pages: listOf(page),
    }),
    // A long site is some ten thousand tokens; the rest is room to think.
    maxTokens: 32_000,
  };
}

const lines = (rows: string[]): string => rows.map((r) => `- ${r}`).join('\n');

export function siteAsk(input: DraftInput): Ask {
  const { limits } = input;
  const system = `You write the first version of a small website for its owner, who has described the business in their own words. The owner sees every page before taking it, then edits it. Write all the words in ${languageName(input.language)}, whatever language the description is in; page addresses (slug, to) are short, lowercase, without accents, in that language too.

Pages
- At most ${limits.pages} pages, at most ${limits.sections} parts on a page, at most ${limits.items} items in a part. As few pages as the description needs: a small business is well served by three or four.
- The first page is the home page, and its slug is the empty text. Every other page has its own slug.
- "title" of a page is its name in the menu, one to three words. "description" is what search engines show: one sentence, at most 155 characters.
- "menu" is true for the pages a visitor looks for.
- "to" is the slug of one of your pages, or the empty text for the home page. Every button leads somewhere useful, usually the page with the contact part.
- "button" and "to" at the top level are the button in the header: the one thing the owner most wants a visitor to do.
- "footer" is one short line about the business.

Parts, by "part"
${lines(input.parts.map((p) => `${p.id}: ${p.says}${p.items ? ` Items: ${p.items}.` : ' No items.'}`))}
Choose the parts the description has something to say for, vary them from page to page, and do not say the same thing twice.

Styles, by "style"
${lines(input.styles.map((s) => `${s.id}: ${s.says}`))}

Colours, by "palette"
${lines(input.palettes.map((p) => `${p.id}: ${p.says}`))}

Pictures, by "picture", for the hero and about parts
${lines(input.pictures.map((p) => `${p.id}: ${p.shows}`))}
Choose a picture only when it could truly be this business; otherwise leave it empty, and the owner adds their own.

Words
- Plain words a visitor understands: no Markdown, no HTML, no emoji. In a longer text, an empty line between paragraphs.
- Concrete and about this business. A headline says what it offers or for whom, not "Welcome", and not a slogan any business could use.
- Write as the business speaking to its visitor.

What only the owner knows
- Prices, opening hours, names of people, phone, email, street and city: only as the description says them. When it does not say them, leave the field empty, and keep the part (prices, hours, team) without items when the site needs it: the owner fills it in.
- No other number, year, award, certificate, guarantee, delivery term or client the description does not say. Describe instead.
- What clients say is never written by you.`;

  const changes = (input.changes ?? []).filter((c) => c.trim());
  const again =
    input.before && changes.length
      ? `\n\nYou wrote this site before:\n${JSON.stringify(input.before)}\n\nWhat the owner asked to be different, the last one now:\n${changes.map((c, i) => `${i + 1}. ${c}`).join('\n')}\n\nAnswer with the whole site again. Change what the last request asks, keep what the earlier ones asked, and leave everything else word for word.`
      : '';
  return {
    system,
    prompt: `The business is called ${JSON.stringify(input.name)}. Its owner's description:\n"""\n${input.description}\n"""${again}`,
    effort: 'medium',
  };
}
