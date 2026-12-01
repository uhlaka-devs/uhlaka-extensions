/** A page and its blocks, and Claude's answer, as the tests use them. */
export const hero = {
  id: 'b1',
  type: 'hero',
  content: { eyebrow: '', title: 'Oak tables', subtitle: 'Made to measure.', image: { src: '/media/t.jpg', alt: 'A table' }, action: { label: 'Ask', href: 'https://x.example/ask' } },
};
export const text = {
  id: 'b2',
  type: 'text',
  content: { body: [{ type: 'heading', level: 2, children: [{ text: 'Wood', marks: ['bold'] }] }, { type: 'list', ordered: false, items: [[{ text: 'Oak' }], [{ text: 'Ash', href: '/ash' }]] }] },
};
export const faq = { id: 'b3', type: 'faq', content: { items: [{ question: 'How long?', answer: 'Six weeks.' }], title: '/not-words' } };
export const page = { slug: 'ro/about', title: 'About', description: '', inMenu: true, blocks: [hero, text] };

export const claude = (texts: unknown, over: Record<string, unknown> = {}) => ({
  id: 'msg_1',
  type: 'message',
  role: 'assistant',
  model: 'claude-opus-5-5',
  content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: typeof texts === 'string' ? texts : JSON.stringify({ texts }) }],
  stop_reason: 'end_turn',
  usage: { input_tokens: 120, output_tokens: 30 },
  ...over,
});
export const site = { name: 'Oak & Co', language: 'en', languages: ['ro'] };
export const ANTHROPIC = [{ name: 'Claude', kind: 'anthropic', api_key: 'sk-ant' }];
