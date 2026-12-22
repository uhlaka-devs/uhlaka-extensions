/**
 * One request to the model the owner chose, through the program (ADR 0027):
 * the extension has no network of its own, so every call goes by `host.fetch`,
 * to a host it declared. The answer is a list of texts, one for each place it
 * was asked to write, in the same order (`complete`), or JSON in a shape the
 * action names (`completeAs`).
 */
import Anthropic from '@anthropic-ai/sdk';

type Host = import('@uhlaka/sdk').ExtensionHost;

export interface Provider {
  name: string;
  kind: 'anthropic' | 'openai';
  model: string;
  api_key: string;
}

export interface Ask {
  system: string;
  prompt: string;
  /** How hard the model thinks, where it can be told: translating asks for more than a description. */
  effort: 'low' | 'medium';
  /** Pictures the model looks at, in order, before it reads the prompt (ADR 0059 d3). */
  images?: { type: string; data: string }[];
}

export interface Answer {
  texts: string[];
  model: string;
  input: number;
  output: number;
}

/** What a service said: the JSON the model wrote, not yet looked at. */
interface Said extends Omit<Answer, 'texts'> {
  value: unknown;
}

/** The shape of an answer, and how long it may be. */
export interface Shape {
  name: string;
  schema: Record<string, unknown>;
  maxTokens: number;
}

export const DEFAULT_MODEL = { anthropic: 'claude-opus-5-5' } as const;

/** The shape of a list of texts, the same for every service. */
const TEXTS: Shape = {
  name: 'texts',
  schema: {
    type: 'object',
    properties: { texts: { type: 'array', items: { type: 'string' } } },
    required: ['texts'],
    additionalProperties: false,
  },
  maxTokens: 16_000,
};

const MISSHAPEN = 'The model did not answer in the form it was asked for. Try again.';

/** The provider the owner marked, or the first one. */
export function chosen(rows: Record<string, unknown>[]): Provider {
  const row = rows.find((r) => r.default === true) ?? rows[0];
  if (!row) throw new Error('Add a provider first: Extensions, AI writing, AI providers.');
  // Ollama ran on the owner's machine or network, which an extension may no longer reach (ADR 0027, amended 2026-12-01).
  if (row.kind === 'ollama') throw new Error(`"${String(row.name ?? 'ollama')}" is an Ollama model, which an extension can no longer reach: it calls only public services. Choose Claude or OpenAI in AI providers.`);
  const kind = row.kind === 'openai' ? 'openai' : 'anthropic';
  const model = String(row.model ?? '').trim() || (kind === 'anthropic' ? DEFAULT_MODEL.anthropic : '');
  if (!model) throw new Error(`Write the name of the model "${String(row.name)}" uses.`);
  const api_key = String(row.api_key ?? '');
  if (!api_key) throw new Error(`"${String(row.name)}" has no API key.`);
  return { name: String(row.name ?? kind), kind, model, api_key };
}

/** The JSON the model wrote, or why there is none. */
function parsedJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(MISSHAPEN);
  }
}

/** A call the service refused, in its own words when it gave them. */
function refused(service: string, status: number, body: string): Error {
  let said = '';
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } | string };
    said = typeof parsed.error === 'string' ? parsed.error : (parsed.error?.message ?? '');
  } catch {
    said = body.slice(0, 200);
  }
  return new Error(`${service} answered ${status}${said ? `: ${said}` : ''}`);
}

/** `fetch` for the SDK, made of `host.fetch`. */
export function hostFetch(host: Host): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const body = typeof init?.body === 'string' ? init.body : undefined;
    const answer = await host.fetch(String(url instanceof Request ? url.url : url), { method: init?.method ?? 'GET', headers, ...(body === undefined ? {} : { body }) });
    return new Response(answer.body, { status: answer.status, headers: answer.headers });
  }) as typeof fetch;
}

async function anthropic(provider: Provider, ask: Ask, shape: Shape, host: Host): Promise<Said> {
  const client = new Anthropic({ apiKey: provider.api_key, fetch: hostFetch(host), maxRetries: 2, timeout: 280_000 });
  const response = await client.beta.messages.create({
    model: provider.model,
    max_tokens: shape.maxTokens,
    // When the model declines, the request is run again on the fallback model Anthropic picks, in the same call.
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: ask.system,
    messages: [
      {
        role: 'user',
        content: ask.images?.length
          ? [
              ...ask.images.map((image) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: image.type as 'image/png', data: image.data } })),
              { type: 'text' as const, text: ask.prompt },
            ]
          : ask.prompt,
      },
    ],
    output_config: { effort: ask.effort, format: { type: 'json_schema', schema: shape.schema } },
  });
  if (response.stop_reason === 'refusal') throw new Error('The model would not write this.');
  if (response.stop_reason === 'max_tokens') throw new Error('The answer was too long for one request. Try a shorter part.');
  // What newer models say when what they wrote never fit the shape: nothing in it can be used.
  if ((response.stop_reason as string) === 'schema_enforcement_failed') throw new Error(MISSHAPEN);
  const text = response.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  return { value: parsedJson(text), model: response.model, input: response.usage.input_tokens, output: response.usage.output_tokens };
}

async function openai(provider: Provider, ask: Ask, shape: Shape, host: Host): Promise<Said> {
  const answer = await host.fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${provider.api_key}` },
    body: JSON.stringify({
      model: provider.model,
      messages: [
        { role: 'system', content: ask.system },
        {
          role: 'user',
          content: ask.images?.length
            ? [...ask.images.map((image) => ({ type: 'image_url', image_url: { url: `data:${image.type};base64,${image.data}` } })), { type: 'text', text: ask.prompt }]
            : ask.prompt,
        },
      ],
      response_format: { type: 'json_schema', json_schema: { name: shape.name, strict: true, schema: shape.schema } },
    }),
  });
  if (answer.status !== 200) throw refused('OpenAI', answer.status, answer.body);
  const parsed = JSON.parse(answer.body) as { model?: string; choices?: { message?: { content?: string | null; refusal?: string | null } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
  const message = parsed.choices?.[0]?.message;
  if (message?.refusal) throw new Error('The model would not write this.');
  return { value: parsedJson(message?.content ?? ''), model: parsed.model ?? provider.model, input: parsed.usage?.prompt_tokens ?? 0, output: parsed.usage?.completion_tokens ?? 0 };
}

/** Asks the provider for JSON in the shape an action names. What is in it is the action's to check. */
export async function completeAs(provider: Provider, ask: Ask, shape: Shape, host: Host): Promise<Said> {
  return (provider.kind === 'openai' ? openai : anthropic)(provider, ask, shape, host);
}

/** Asks the provider, and checks that it wrote one text for each place. */
export async function complete(provider: Provider, ask: Ask, count: number, host: Host): Promise<Answer> {
  const { value, ...said } = await completeAs(provider, ask, TEXTS, host);
  const texts = (value as { texts?: unknown } | null)?.texts;
  if (!Array.isArray(texts) || !texts.every((t): t is string => typeof t === 'string')) throw new Error(MISSHAPEN);
  if (texts.length !== count) throw new Error(`The model wrote ${texts.length} texts for ${count} places. Try again.`);
  return { ...said, texts };
}
