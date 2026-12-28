/**
 * The Stripe extension with the program (ADR 0076 d5): its manifest read as
 * the program reads it, and its package installed and run in its own
 * process. Its own code is tested beside it, in `stripe/test/`.
 */
import { describe, expect, test } from 'bun:test';
import { EXTENSION_FORMAT, extensionAsks, parseExtension } from '../uhlaka/src/core/index.ts';
import manifest from '../stripe/manifest.json';

const SECRET = 'whsec_test';
const order = { id: 'ord_1', number: 7, total: 12500, state: 'waiting', currency: 'RON', email: 'ana@example.com', language: 'ro' };

describe('the Stripe extension, as the program reads it', () => {
  test('is a package of the fourth format, and says what it asks for', () => {
    const { pkg, problems } = parseExtension({ format: EXTENSION_FORMAT, manifest, code: 'export const actions = {};' });
    expect(problems).toEqual([]);
    expect(extensionAsks(pkg!.manifest)).toMatchObject({ payments: ['Card'], egress: ['api.stripe.com', 'checkout.stripe.com'], routes: ['/_/x/stripe/webhook'], later: ['Check a payment'], shop: true });
  });
});

describe('the Stripe extension, packed and installed', () => {
  test('runs in its own process: pays through the program\'s fetch, and a webhook not signed is refused', async () => {
    const { mkdtemp, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { packExtension } = await import('../uhlaka/tools/pack-extension.ts');
    const { extensionHost } = await import('../uhlaka/src/site/extensions.ts');
    const { Store } = await import('../uhlaka/src/site/store.ts');
    const dir = await mkdtemp(join(tmpdir(), 'uhlaka-stripe-'));
    try {
      const { file } = await packExtension('stripe', dir);
      const text = await Bun.file(file).text();
      expect(JSON.parse(text).format).toBe(EXTENSION_FORMAT);
      const store = await Store.open(join(dir, 'site.db'));
      const called: string[] = [];
      const host = extensionHost(store, {
        log: () => {},
        fetch: async (url) => (called.push(url), new Response(JSON.stringify(url.endsWith('/refunds') ? { id: 're_1', status: 'succeeded', amount: 2500 } : { id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' }))),
      });
      await host.install(text, (await host.offer(text)).sha256);
      await store.saveExtensionRow('stripe', 'settings', { secret_key: 'sk_test_1', webhook_secret: SECRET });
      expect(await host.checkout.payments('ro')).toEqual([{ id: 'stripe:card', label: 'Card', hint: '' }]);
      const to = await host.checkout.pay('stripe:card', { order: { ...order, buyer: {} as never, lines: [], shipping: {} as never, totals: {} as never }, back: 'https://example.com/_/order/s' });
      expect(to).toBe('https://checkout.stripe.com/c/pay/cs_1');
      expect(called).toEqual(['https://api.stripe.com/v1/checkout/sessions']);
      expect(await store.laterCount('stripe')).toBe(1);
      // Money given back to the card (ADR 0135 d1): the program asks Stripe's answer to checkout.refund.
      const rows = await store.extensionRows('stripe', 'payments');
      await store.saveExtensionRow('stripe', 'payments', { ...rows[0], state: 'paid', intent: 'pi_1' }, String(rows[0]!.id));
      expect(await host.refunding.can('stripe:card')).toBe(true);
      const reference = await host.refunding.refund('stripe:card', { order: { ...order, buyer: {} as never, lines: [], shipping: {} as never, totals: {} as never }, refund: { id: '1', amount: 2500, currency: 'RON', reason: '' } });
      expect(reference).toBe('re_1');
      expect(await store.extensionRows('stripe', 'payments')).toMatchObject([{ refunded: 2500, refunds: 're_1', state: 'paid' }]);
      expect(called.at(-1)).toBe('https://api.stripe.com/v1/refunds');
      const refused = await host.route('stripe', 'webhook', new Request('https://example.com/_/x/stripe/webhook', { method: 'POST', body: '{}' }));
      expect(refused.status).toBe(400);
      host.close();
      await store.close();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
