/**
 * The Stripe extension (ADR 0076 d5): a Checkout Session for the order, the
 * webhook checked by its signature, a payment checked later where no webhook
 * comes, money given back to the card when the program asks (all of it or a
 * part), and a refund from the order.
 */
import { describe, expect, test } from 'bun:test';
import type { ExtensionHost } from '@uhlaka/sdk';
import { actions, form, signed } from '../index.ts';

const SECRET = 'whsec_test';

/** A host with the extension's rows in memory, and Stripe answering as the test says. */
function fakeHost(stripe: (method: string, url: string, body: string) => { status?: number; body: unknown }) {
  const rows: Record<string, Record<string, unknown>[]> = { settings: [{ id: 's', secret_key: 'sk_test_1', webhook_secret: SECRET }], payments: [] };
  const sent: { method: string; url: string; body: string; headers: Record<string, string> }[] = [];
  const later: { action: string; input: unknown; minutes: number }[] = [];
  const orders: string[] = [];
  let n = 0;
  const host = {
    collections: {
      list: async (c: string) => rows[c] ?? [],
      insert: async (c: string, row: Record<string, unknown>) => {
        const made = { state: 'open', intent: '', ...row, id: `r${++n}` };
        rows[c]?.push(made);
        return made;
      },
      update: async (c: string, id: string, row: Record<string, unknown>) => Object.assign(rows[c]?.find((r) => r.id === id) ?? {}, row),
      find: async (c: string, q: { where?: Record<string, unknown> }) => {
        const found = (rows[c] ?? []).filter((r) => Object.entries(q.where ?? {}).every(([k, v]) => r[k] === v)).reverse();
        return { rows: found.slice(0, 1), count: found.length };
      },
    },
    fetch: async (url: string, init?: { method?: string; body?: string; headers?: Record<string, string> }) => {
      sent.push({ method: init?.method ?? 'GET', url, body: init?.body ?? '', headers: init?.headers ?? {} });
      const a = stripe(init?.method ?? 'GET', url, init?.body ?? '');
      return { status: a.status ?? 200, headers: {}, body: JSON.stringify(a.body) };
    },
    later: async (action: string, input: unknown, minutes: number) => (later.push({ action, input, minutes }), 'q1'),
    orders: {
      paid: async (id: string) => (orders.push(`paid ${id}`), {}),
      refunded: async (id: string) => (orders.push(`refunded ${id}`), {}),
    },
  } as unknown as ExtensionHost;
  return { host, rows, sent, later, orders };
}

async function signature(body: string, at = Math.floor(Date.now() / 1000), secret = SECRET): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${at}.${body}`)));
  return `t=${at},v1=${[...mac].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

const order = { id: 'ord_1', number: 7, total: 12500, state: 'waiting', currency: 'RON', email: 'ana@example.com', language: 'ro' };

describe('the Stripe extension', () => {
  test('a form in Stripe\'s nested names', () => {
    expect(form({ a: 1, b: { c: 'x y', d: { 0: { e: 2 } } }, f: undefined })).toEqual(['a=1', 'b%5Bc%5D=x%20y', 'b%5Bd%5D%5B0%5D%5Be%5D=2']);
  });

  test('pays: a session for the total, the buyer sent to Stripe, a check queued', async () => {
    const { host, rows, sent, later } = fakeHost(() => ({ body: { id: 'cs_1', url: 'https://checkout.stripe.com/c/pay/cs_1' } }));
    const answer = await actions.pay({ method: 'card', order, back: 'https://example.com/_/order/s3cret?said=paying' }, host);
    expect(answer).toEqual({ redirect: 'https://checkout.stripe.com/c/pay/cs_1' });
    const body = new URLSearchParams(sent[0]!.body);
    expect(sent[0]!.url).toBe('https://api.stripe.com/v1/checkout/sessions');
    expect(sent[0]!.headers.authorization).toBe('Bearer sk_test_1');
    expect(Object.fromEntries(body)).toMatchObject({
      mode: 'payment',
      success_url: 'https://example.com/_/order/s3cret?said=paying',
      'line_items[0][price_data][currency]': 'ron',
      'line_items[0][price_data][unit_amount]': '12500',
      'metadata[order]': 'ord_1',
      locale: 'ro',
      customer_email: 'ana@example.com',
    });
    expect(rows.payments).toMatchObject([{ session: 'cs_1', order: 'ord_1', amount: 12500, state: 'open' }]);
    expect(later).toEqual([{ action: 'check', input: { session: 'cs_1' }, minutes: 15 }]);
  });

  test('an order with a line that renews keeps the card for a customer; one without does not', async () => {
    const { host, sent } = fakeHost(() => ({ body: { id: 'cs_2', url: 'https://checkout.stripe.com/c/pay/cs_2' } }));
    await actions.pay({ method: 'card', order: { ...order, lines: [{ renews: 1 }, {}] }, back: 'https://example.com/_/order/s' }, host);
    await actions.pay({ method: 'card', order: { ...order, lines: [{}] }, back: 'https://example.com/_/order/s' }, host);
    const [kept, once] = sent.map((s) => Object.fromEntries(new URLSearchParams(s.body)));
    expect(kept).toMatchObject({ customer_creation: 'always', 'payment_intent_data[setup_future_usage]': 'off_session' });
    expect(once).not.toHaveProperty('customer_creation');
    expect(once).not.toHaveProperty('payment_intent_data[setup_future_usage]');
  });

  test('a renewal is taken by the card kept, without the buyer; a card that asks them, or none kept, is not', async () => {
    let refuse = false;
    const { host, rows, sent } = fakeHost((method, url) => {
      if (method === 'GET') return { body: url.endsWith('/pi_none') ? { id: 'pi_none', customer: null, payment_method: 'pm_1' } : { id: 'pi_1', customer: 'cus_1', payment_method: 'pm_1' } };
      return refuse ? { status: 402, body: { error: { message: 'authentication_required' } } } : { body: { id: 'pi_2', status: 'succeeded' } };
    });
    rows.payments!.push({ id: 'p1', session: 'cs_1', order: 'ord_1', state: 'paid', intent: 'pi_1' }, { id: 'p2', session: 'cs_9', order: 'ord_9', state: 'paid', intent: 'pi_none' });
    const renewal = { ...order, id: 'ord_2', number: 8, total: 3500 };
    expect(await actions.again({ method: 'card', order: renewal, earlier: 'ord_1' }, host)).toEqual({ paid: true });
    const charge = sent.find((s) => s.method === 'POST')!;
    expect(charge.url).toBe('https://api.stripe.com/v1/payment_intents');
    expect(charge.headers['idempotency-key']).toBe('again-ord_2');
    expect(Object.fromEntries(new URLSearchParams(charge.body))).toMatchObject({ amount: '3500', currency: 'ron', customer: 'cus_1', payment_method: 'pm_1', off_session: 'true', confirm: 'true', 'metadata[renews]': 'ord_1' });
    expect(rows.payments!.at(-1)).toMatchObject({ order: 'ord_2', intent: 'pi_2', state: 'paid', amount: 3500 });
    refuse = true;
    expect(await actions.again({ method: 'card', order: { ...renewal, id: 'ord_3' }, earlier: 'ord_1' }, host)).toEqual({ paid: false });
    expect(await actions.again({ method: 'card', order: { ...renewal, id: 'ord_4' }, earlier: 'ord_9' }, host)).toEqual({ paid: false });
    expect(await actions.again({ method: 'card', order: { ...renewal, id: 'ord_5' }, earlier: 'ord_404' }, host)).toEqual({ paid: false });
  });

  test('without a key it says where to add one', async () => {
    const { host, rows } = fakeHost(() => ({ body: {} }));
    rows.settings = [];
    await expect(actions.pay({ method: 'card', order, back: 'https://example.com/x' }, host)).rejects.toThrow('Stripe has no secret key yet');
  });

  test('a webhook: only one Stripe signed, recently; a session paid marks the order paid, once', async () => {
    const { host, rows, orders } = fakeHost(() => ({ body: {} }));
    rows.payments!.push({ id: 'p1', session: 'cs_1', order: 'ord_1', number: 7, amount: 12500, currency: 'RON', intent: '', state: 'open' });
    const body = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_1', payment_status: 'paid', payment_intent: 'pi_1' } } });
    expect(await actions.webhook({ body, headers: { 'stripe-signature': await signature(body, Math.floor(Date.now() / 1000), 'whsec_other') } }, host)).toEqual({ status: 400, body: 'not signed by Stripe' });
    expect(await actions.webhook({ body, headers: { 'stripe-signature': await signature(body, Math.floor(Date.now() / 1000) - 600) } }, host)).toMatchObject({ status: 400 });
    expect(await actions.webhook({ body: body.replace('paid"', 'paid" '), headers: { 'stripe-signature': await signature(body) } }, host)).toMatchObject({ status: 400 });
    expect(orders).toEqual([]);
    expect(await actions.webhook({ body, headers: { 'stripe-signature': await signature(body) } }, host)).toEqual({ status: 200, body: 'ok' });
    expect(rows.payments![0]).toMatchObject({ state: 'paid', intent: 'pi_1' });
    expect(orders).toEqual(['paid ord_1']);
    // A session of another site on the same account is heard and left.
    const other = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_9', payment_status: 'paid' } } });
    expect(await actions.webhook({ body: other, headers: { 'stripe-signature': await signature(other) } }, host)).toEqual({ status: 200, body: 'ok' });
    // A refund made on Stripe's dashboard.
    const refunded = JSON.stringify({ type: 'charge.refunded', data: { object: { payment_intent: 'pi_1', refunded: true } } });
    await actions.webhook({ body: refunded, headers: { 'stripe-signature': await signature(refunded) } }, host);
    expect(orders).toEqual(['paid ord_1', 'refunded ord_1']);
    expect(await signed('nonsense', body, SECRET)).toBe(false);
  });

  test('a check: an open session fails so it is tried again; a paid one marks the order', async () => {
    let status = 'unpaid';
    const { host, rows, orders } = fakeHost(() => ({ body: { id: 'cs_1', status: 'open', payment_status: status, payment_intent: 'pi_1' } }));
    rows.payments!.push({ id: 'p1', session: 'cs_1', order: 'ord_1', number: 7, amount: 12500, currency: 'RON', intent: '', state: 'open' });
    await expect(actions.check({ input: { session: 'cs_1' } }, host)).rejects.toThrow('order 7 is not paid yet');
    status = 'paid';
    await actions.check({ input: { session: 'cs_1' } }, host);
    expect(orders).toEqual(['paid ord_1']);
    // Paid already: nothing more is asked.
    await actions.check({ input: { session: 'cs_1' } }, host);
    expect(orders).toEqual(['paid ord_1']);
    expect(await actions.checkOrder({ order }, host)).toBe('Stripe: paid.');
  });

  test('a refund from the order: the whole payment back, once, and the order refunded', async () => {
    const { host, rows, sent, orders } = fakeHost(() => ({ body: { id: 're_1' } }));
    await expect(actions.refund({ order }, host)).rejects.toThrow('This order has no card payment to refund.');
    rows.payments!.push({ id: 'p1', session: 'cs_1', order: 'ord_1', number: 7, amount: 12500, currency: 'RON', intent: 'pi_1', state: 'paid' });
    expect(await actions.refund({ order }, host)).toBe('Refunded.');
    expect(sent[0]).toMatchObject({ url: 'https://api.stripe.com/v1/refunds', headers: { 'idempotency-key': 'refund-pi_1' } });
    expect(new URLSearchParams(sent[0]!.body).get('payment_intent')).toBe('pi_1');
    // No amount: Stripe gives back what is left.
    expect(new URLSearchParams(sent[0]!.body).has('amount')).toBe(false);
    expect(rows.payments![0]).toMatchObject({ state: 'refunded', refunded: 12500 });
    expect(orders).toEqual(['refunded ord_1']);
    await expect(actions.refund({ order }, host)).rejects.toThrow('no card payment to refund');
  });

  test('checkout.refund: a part to the card, then the rest; the payment refunded once all of it is back', async () => {
    let next = 0;
    const { host, rows, sent, orders } = fakeHost((_m, _u, body) => ({ body: { id: `re_${++next}`, status: next === 1 ? 'succeeded' : 'pending', amount: Number(new URLSearchParams(body).get('amount')) } }));
    rows.payments!.push({ id: 'p1', session: 'cs_1', order: 'ord_1', number: 7, amount: 12500, currency: 'RON', intent: 'pi_1', state: 'paid' });
    const part = await actions.giveBack({ method: 'card', order, refund: { id: '1', amount: 2500, currency: 'RON', reason: 'one piece broken' } }, host);
    expect(part).toEqual({ refunded: true, reference: 're_1' });
    expect(sent[0]).toMatchObject({ method: 'POST', url: 'https://api.stripe.com/v1/refunds', headers: { 'idempotency-key': 'refund-ord_1-1-2500' } });
    expect(Object.fromEntries(new URLSearchParams(sent[0]!.body))).toMatchObject({ payment_intent: 'pi_1', amount: '2500', reason: 'requested_by_customer', 'metadata[order]': 'ord_1', 'metadata[refund]': '1', 'metadata[why]': 'one piece broken' });
    expect(rows.payments![0]).toMatchObject({ state: 'paid', refunded: 2500, refunds: 're_1' });
    // More than is left is not asked of Stripe.
    expect(await actions.giveBack({ method: 'card', order, refund: { id: '2', amount: 10001, currency: 'RON' } }, host)).toEqual({ error: 'only 10000 of the card payment is left to give back' });
    expect(sent).toHaveLength(1);
    // The rest, still on its way at Stripe: given back, and the payment refunded. The order is the program's to mark.
    expect(await actions.giveBack({ method: 'card', order, refund: { id: '2', amount: 10000, currency: 'ron' } }, host)).toEqual({ refunded: true, reference: 're_2' });
    expect(new URLSearchParams(sent[1]!.body).has('metadata[why]')).toBe(false);
    expect(rows.payments![0]).toMatchObject({ state: 'refunded', refunded: 12500, refunds: 're_1,re_2' });
    expect(orders).toEqual([]);
    // Nothing paid by card is left to give back.
    expect(await actions.giveBack({ method: 'card', order, refund: { id: '3', amount: 100, currency: 'RON' } }, host)).toEqual({ error: 'this order has no card payment that Stripe can give back' });
  });

  test('checkout.refund: an answer lost and asked again is the same refund at Stripe, counted once', async () => {
    const { host, rows, sent } = fakeHost(() => ({ body: { id: 're_1', status: 'succeeded', amount: 2500 } }));
    rows.payments!.push({ id: 'p1', session: 'cs_1', order: 'ord_1', number: 7, amount: 12500, currency: 'RON', intent: 'pi_1', state: 'paid' });
    const asked = { method: 'card', order, refund: { id: '1', amount: 2500, currency: 'RON' } };
    expect(await actions.giveBack(asked, host)).toEqual({ refunded: true, reference: 're_1' });
    expect(await actions.giveBack(asked, host)).toEqual({ refunded: true, reference: 're_1' });
    expect(sent.map((s) => s.headers['idempotency-key'])).toEqual(['refund-ord_1-1-2500', 'refund-ord_1-1-2500']);
    expect(rows.payments![0]).toMatchObject({ refunded: 2500, refunds: 're_1' });
  });

  test('checkout.refund: the newest card payment of an order is the one given back (a renewal is its own)', async () => {
    const { host, rows, sent } = fakeHost(() => ({ body: { id: 're_1', status: 'succeeded', amount: 3500 } }));
    rows.payments!.push({ id: 'p1', session: 'cs_1', order: 'ord_1', amount: 12500, currency: 'RON', intent: 'pi_1', state: 'paid' }, { id: 'p2', session: 'pi_2', order: 'ord_1', amount: 3500, currency: 'RON', intent: 'pi_2', state: 'paid' });
    expect(await actions.giveBack({ method: 'card', order, refund: { id: '1', amount: 3500, currency: 'RON' } }, host)).toEqual({ refunded: true, reference: 're_1' });
    expect(new URLSearchParams(sent[0]!.body).get('payment_intent')).toBe('pi_2');
  });

  test('checkout.refund: what Stripe refuses, or a refund that failed, is said and nothing is kept', async () => {
    let answer: { status?: number; body: unknown } = { status: 400, body: { error: { message: 'Charge ch_1 has been charged back.' } } };
    const { host, rows } = fakeHost(() => answer);
    rows.payments!.push({ id: 'p1', session: 'cs_1', order: 'ord_1', number: 7, amount: 12500, currency: 'RON', intent: 'pi_1', state: 'paid' });
    const asked = (amount: number, currency = 'RON') => ({ method: 'card', order, refund: { id: '1', amount, currency } });
    expect(await actions.giveBack(asked(2500), host)).toEqual({ error: 'Stripe answered 400: Charge ch_1 has been charged back.' });
    answer = { body: { id: 're_1', status: 'failed', failure_reason: 'expired_or_canceled_card', amount: 2500 } };
    expect(await actions.giveBack(asked(2500), host)).toEqual({ error: 'Stripe did not give the money back (expired_or_canceled_card)' });
    answer = { body: { id: 're_2', status: 'canceled', amount: 2500 } };
    expect(await actions.giveBack(asked(2500), host)).toEqual({ error: 'Stripe did not give the money back' });
    answer = { body: {} };
    expect(await actions.giveBack(asked(2500), host)).toEqual({ error: 'Stripe did not give the money back' });
    expect(rows.payments![0]).toMatchObject({ state: 'paid' });
    expect(rows.payments![0]!.refunded).toBeUndefined();
    // Asked wrongly: not sent to Stripe at all.
    expect(await actions.giveBack(asked(0), host)).toEqual({ error: 'there is no sum to give back' });
    expect(await actions.giveBack(asked(12.5), host)).toEqual({ error: 'there is no sum to give back' });
    expect(await actions.giveBack(asked(2500, 'EUR'), host)).toEqual({ error: 'the card was charged in RON, not EUR' });
    // Without a key, said as an answer too.
    rows.settings = [];
    await expect(actions.giveBack(asked(2500), host)).rejects.toThrow('Stripe has no secret key yet');
  });

  test('the webhook keeps Stripe\'s count of what was given back; a part leaves the order as it is', async () => {
    const { host, rows, orders } = fakeHost(() => ({ body: {} }));
    rows.payments!.push({ id: 'p1', session: 'cs_1', order: 'ord_1', number: 7, amount: 12500, currency: 'RON', intent: 'pi_1', state: 'paid', refunded: 2500 });
    const hear = async (object: Record<string, unknown>) => {
      const body = JSON.stringify({ type: 'charge.refunded', data: { object } });
      return actions.webhook({ body, headers: { 'stripe-signature': await signature(body) } }, host);
    };
    // Heard late, for less than is kept already: left.
    await hear({ payment_intent: 'pi_1', refunded: false, amount_refunded: 1000 });
    expect(rows.payments![0]).toMatchObject({ refunded: 2500, state: 'paid' });
    await hear({ payment_intent: 'pi_1', refunded: false, amount_refunded: 4000 });
    expect(rows.payments![0]).toMatchObject({ refunded: 4000, state: 'paid' });
    expect(orders).toEqual([]);
    await hear({ payment_intent: 'pi_1', refunded: true, amount_refunded: 12500 });
    expect(rows.payments![0]).toMatchObject({ refunded: 12500, state: 'refunded' });
    expect(orders).toEqual(['refunded ord_1']);
    // Heard again: the order is not asked twice.
    await hear({ payment_intent: 'pi_1', refunded: true, amount_refunded: 12500 });
    expect(orders).toEqual(['refunded ord_1']);
  });

  test('what Stripe refuses is said', async () => {
    const { host } = fakeHost(() => ({ status: 401, body: { error: { message: 'Invalid API Key provided' } } }));
    await expect(actions.pay({ method: 'card', order, back: 'https://example.com/x' }, host)).rejects.toThrow('Stripe answered 401: Invalid API Key provided');
  });
});
