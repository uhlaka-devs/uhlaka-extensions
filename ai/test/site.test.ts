/**
 * A site from its description (ADR 0157): what the model is told and may
 * choose, and what comes back to the program, which checks it again.
 */
import { describe, expect, test } from 'bun:test';
import type { ExtensionHost } from '@uhlaka/sdk';
import { actions } from '../index.ts';
import type { DraftInput } from '../site.ts';
import { ANTHROPIC, claude } from './answers.ts';

const input: DraftInput = {
  description: 'We are a family bakery in Cluj. A birthday cake is 250 lei.',
  name: 'Ana\'s "bakery"',
  language: 'ro',
  parts: [
    { id: 'hero', says: 'The top of a page.', items: '' },
    { id: 'prices', says: 'A price list.', items: 'title: what is sold; text: its price' },
  ],
  styles: [{ id: 'Studio', says: 'elegant' }],
  palettes: [{ id: 'honey', says: 'golden brown' }],
  pictures: [{ id: 'restaurant-table', shows: 'A laid table' }],
  icons: ['clock'],
  limits: { pages: 6, sections: 10, items: 12 },
};
const draft = { style: 'Studio', palette: 'honey', pages: [{ slug: '', title: 'Acasă', sections: [] }] };

function run(rows: Record<string, unknown>[], answer: unknown, status = 200) {
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const usage: Record<string, unknown>[] = [];
  const host = {
    collections: { list: async () => rows, insert: async (_c: string, row: Record<string, unknown>) => (usage.push(row), row) },
    fetch: async (url: string, init?: { body?: string }) => {
      sent.push({ url, body: JSON.parse(init?.body ?? '{}') });
      return { status, headers: { 'content-type': 'application/json' }, body: JSON.stringify(answer) };
    },
  } as unknown as ExtensionHost;
  return { host, sent, usage };
}

/** Every object of a schema names all its fields and allows no other, as both services ask. */
function strict(schema: unknown): boolean {
  if (typeof schema !== 'object' || schema === null) return true;
  const s = schema as { type?: string; properties?: Record<string, unknown>; required?: string[]; additionalProperties?: boolean; items?: unknown };
  if (s.type === 'object') return s.additionalProperties === false && JSON.stringify(Object.keys(s.properties ?? {})) === JSON.stringify(s.required) && Object.values(s.properties ?? {}).every(strict);
  return s.type === 'array' ? strict(s.items) : true;
}

describe('a site from its description', () => {
  test('is chosen from the lists the program gives, in the site\'s language, and given back whole', async () => {
    const { host, sent, usage } = run(ANTHROPIC, claude(JSON.stringify(draft)));
    expect(await actions.site(input, host)).toEqual({ site: draft });
    const body = sent[0]?.body as { max_tokens: number; system: string; messages: { content: string }[]; output_config: { format: { schema: Record<string, never> } } };
    expect(body.max_tokens).toBe(32_000);
    expect(body.system).toContain('in Romanian');
    for (const said of ['prices: A price list. Items: title: what is sold', 'Studio: elegant', 'honey: golden brown', 'restaurant-table: A laid table', 'At most 6 pages']) expect(body.system).toContain(said);
    expect(body.messages[0]?.content).toContain('250 lei');
    expect(body.messages[0]?.content).not.toContain('You wrote this site before');
    const schema = body.output_config.format.schema as unknown as { properties: { style: unknown; pages: { items: { properties: { sections: { items: { properties: Record<string, unknown> } } } } } } };
    expect(strict(schema)).toBe(true);
    expect(schema.properties.style).toEqual({ type: 'string', enum: ['', 'Studio'] });
    const section = schema.properties.pages.items.properties.sections.items.properties;
    expect(section.part).toEqual({ type: 'string', enum: ['hero', 'prices'] });
    expect(section.picture).toEqual({ type: 'string', enum: ['', 'restaurant-table'] });
    expect(usage).toEqual([{ action: 'site', provider: 'Claude', model: 'claude-opus-5-5', input_tokens: 120, output_tokens: 30 }]);
  });

  test('asked to be different, starts from the one before, with every change asked', async () => {
    const { host, sent } = run(ANTHROPIC, claude(JSON.stringify(draft)));
    await actions.site({ ...input, before: { palette: 'forest' }, changes: ['warmer', 'a shorter home page'] }, host);
    const prompt = (sent[0]?.body.messages as { content: string }[])[0]?.content ?? '';
    expect(prompt).toContain('{"palette":"forest"}');
    expect(prompt).toContain('1. warmer\n2. a shorter home page');
  });

  test('is written with OpenAI in the same shape', async () => {
    const { host, sent } = run([{ name: 'O', kind: 'openai', model: 'some-model', api_key: 'k' }], { model: 'some-model', choices: [{ message: { content: JSON.stringify(draft) } }], usage: { prompt_tokens: 5, completion_tokens: 6 } });
    expect(await actions.site(input, host)).toEqual({ site: draft });
    expect(sent[0]?.body.response_format).toMatchObject({ type: 'json_schema', json_schema: { name: 'site', strict: true } });
  });

  test('says plainly what went wrong', async () => {
    await expect(actions.site(input, run([], {}).host)).rejects.toThrow('Add a provider first');
    await expect(actions.site(input, run(ANTHROPIC, claude('{"style"')).host)).rejects.toThrow('did not answer in the form');
    await expect(actions.site(input, run(ANTHROPIC, claude('', { stop_reason: 'schema_enforcement_failed' })).host)).rejects.toThrow('did not answer in the form');
    await expect(actions.site(input, run(ANTHROPIC, claude('', { stop_reason: 'refusal' })).host)).rejects.toThrow('would not write this');
  });
});
