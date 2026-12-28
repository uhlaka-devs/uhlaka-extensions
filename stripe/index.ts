/**
 * Card payments through Stripe Checkout (ADR 0076 d3, d5), an extension in
 * the fourth format. At checkout it makes a Checkout Session for the order's
 * total and sends the buyer to Stripe's page; Stripe tells this extension's
 * route when the payment is made, and the order is marked paid. A check
 * queued once, tried again with a growing wait, marks it paid too where the
 * webhook was never set up. Money the owner gives back on the order, all of
 * it or a part, goes back to the card (`checkout.refund`, ADR 0135 d1); the
 * older action on the order gives back whatever is left at once.
 *
 * An order with a line that renews (ADR 0112) keeps the card at Stripe, for
 * a customer Stripe makes; its renewals are then taken by the same card
 * without the buyer (`checkout.again`), and a card Stripe will not charge
 * so (one that asks the buyer to confirm) leaves the renewal for the buyer
 * to pay from the order's page.
 *
 * Every call to Stripe goes through `host.fetch`, to the hosts the manifest
 * declares; the keys are the owner's, kept as secrets.
 */
type Host = import('@uhlaka/sdk').ExtensionHost;

const API = 'https://api.stripe.com/v1';
/** How far a webhook's time may be from now, as Stripe's own libraries allow. */
export const TOLERANCE_SECONDS = 300;
/** The first check of a payment, when the buyer has had time to pay. */
const FIRST_CHECK_MINUTES = 15;

interface Settings {
  secret_key: string;
  webhook_secret: string;
}

interface Payment {
  id: string;
  session: string;
  order: string;
  number: number;
  amount: number;
  currency: string;
  intent: string;
  /** What was given back so far, in the smallest unit, and Stripe's refunds that made it, by a comma. */
  refunded?: number;
  refunds?: string;
  state: 'open' | 'paid' | 'expired' | 'refunded';
}

interface LentOrder {
  id: string;
  number: number;
  total?: number;
  state: string;
  currency: string;
  email: string;
  language: string;
  totals?: { total: number };
  /** `renews`: every how many months the line is bought again (ADR 0112). */
  lines?: { renews?: number }[];
}

async function settings(host: Host): Promise<Settings> {
  const [row] = (await host.collections.list('settings')) as unknown as Settings[];
  if (!row?.secret_key) throw new Error('Stripe has no secret key yet: add it in Extensions → Stripe');
  return row;
}

/** Stripe's API takes forms, with nested names: `line_items[0][price_data][currency]`. */
export function form(values: Record<string, unknown>, prefix = ''): string[] {
  const out: string[] = [];
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (typeof value === 'object') out.push(...form(value as Record<string, unknown>, name));
    else out.push(`${encodeURIComponent(name)}=${encodeURIComponent(String(value))}`);
  }
  return out;
}

async function stripe(host: Host, key: string, method: 'GET' | 'POST', path: string, body?: Record<string, unknown>, idempotency?: string): Promise<Record<string, unknown>> {
  const answer = await host.fetch(`${API}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${key}`,
      ...(body ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
      ...(idempotency ? { 'idempotency-key': idempotency } : {}),
      'stripe-version': '2024-06-20',
    },
    body: body ? form(body).join('&') : undefined,
  });
  let parsed: Record<string, unknown> = {};
  try {
    parsed = JSON.parse(answer.body) as Record<string, unknown>;
  } catch {
    // Not JSON: said below by the status.
  }
  if (answer.status >= 400) {
    const error = (parsed.error ?? {}) as { message?: string };
    throw new Error(`Stripe answered ${answer.status}: ${error.message ?? answer.body.slice(0, 200)}`);
  }
  return parsed;
}

/** The languages Stripe Checkout speaks, of those a site may be in; the rest is left to the buyer's browser. */
const LOCALES = ['bg', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'fi', 'fr', 'hr', 'hu', 'it', 'lt', 'lv', 'nl', 'pl', 'pt', 'ro', 'sk', 'sl', 'sv'];

/**
 * Checks Stripe's signature on a webhook: HMAC-SHA256 of `<t>.<body>` with
 * the signing secret, one of the `v1` values in the header, and a time no
 * further than TOLERANCE_SECONDS from now.
 */
export async function signed(header: string, body: string, secret: string, now = Date.now()): Promise<boolean> {
  const parts = header.split(',').map((p) => p.trim().split('='));
  const t = parts.find(([k]) => k === 't')?.[1] ?? '';
  const given = parts.filter(([k]) => k === 'v1').map(([, v]) => v ?? '');
  if (!/^\d+$/.test(t) || !given.length || Math.abs(now / 1000 - Number(t)) > TOLERANCE_SECONDS) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${t}.${body}`)));
  const hex = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('');
  // Compared in a time that does not depend on where they differ.
  return given.some((v) => v.length === hex.length && [...v].reduce((d, c, i) => d | (c.charCodeAt(0) ^ hex.charCodeAt(i)), 0) === 0);
}

/**
 * A refund Stripe made, kept on its payment once: a refund heard twice (an
 * answer lost and asked again, which Stripe answers with the same refund)
 * is not counted twice. All of it given back, the payment is refunded.
 */
async function given(host: Host, payment: Payment, refund: Record<string, unknown>): Promise<void> {
  const id = String(refund.id ?? '');
  const kept = (payment.refunds ?? '').split(',').filter(Boolean);
  if (!id || kept.includes(id)) return;
  const refunded = Math.min(payment.amount, (payment.refunded ?? 0) + (Number(refund.amount) || 0));
  await host.collections.update('payments', payment.id, { refunded, refunds: [...kept, id].join(','), ...(refunded >= payment.amount ? { state: 'refunded' } : {}) });
}

async function paymentOf(host: Host, where: Record<string, unknown>): Promise<Payment | null> {
  const { rows } = await host.collections.find('payments', { where, order: '-id', limit: 1 });
  return (rows[0] as unknown as Payment | undefined) ?? null;
}

/** A session Stripe says is paid: the payment is kept as paid, and so is the order. */
async function settle(host: Host, payment: Payment, session: Record<string, unknown>): Promise<'paid' | 'open' | 'expired'> {
  const intent = typeof session.payment_intent === 'string' ? session.payment_intent : payment.intent;
  if (session.payment_status === 'paid' || session.payment_status === 'no_payment_required') {
    if (payment.state !== 'paid' && payment.state !== 'refunded') await host.collections.update('payments', payment.id, { state: 'paid', intent });
    await host.orders.paid(payment.order);
    return 'paid';
  }
  if (session.status === 'expired') {
    if (payment.state === 'open') await host.collections.update('payments', payment.id, { state: 'expired' });
    return 'expired';
  }
  return 'open';
}

export const actions = {
  /** `checkout.payment`: a Checkout Session for the order's total, and where the buyer pays it. */
  async pay(input: { method: string; order: LentOrder & { total: number }; back: string }, host: Host): Promise<{ redirect: string }> {
    const { secret_key } = await settings(host);
    const order = input.order;
    const language = order.language.split('-')[0] ?? '';
    // A line that renews: the card is kept, for a customer of the account, to take the renewals by itself.
    const keep = (order.lines ?? []).some((l) => typeof l.renews === 'number' && l.renews > 0);
    const session = await stripe(
      host,
      secret_key,
      'POST',
      '/checkout/sessions',
      {
        mode: 'payment',
        success_url: input.back,
        cancel_url: input.back,
        client_reference_id: order.id,
        customer_email: order.email || undefined,
        locale: LOCALES.includes(language) ? language : 'auto',
        metadata: { order: order.id, number: order.number },
        payment_intent_data: { metadata: { order: order.id, number: order.number }, ...(keep ? { setup_future_usage: 'off_session' } : {}) },
        ...(keep ? { customer_creation: 'always' } : {}),
        line_items: { 0: { quantity: 1, price_data: { currency: order.currency.toLowerCase(), unit_amount: order.total, product_data: { name: `#${order.number}` } } } },
      },
    );
    const id = String(session.id ?? '');
    const url = String(session.url ?? '');
    if (!id || !url) throw new Error('Stripe did not give a session');
    await host.collections.insert('payments', { session: id, order: order.id, number: order.number, amount: order.total, currency: order.currency, state: 'open' });
    // In case the webhook is not set up, or does not come: the payment is asked about later.
    await host.later('check', { session: id }, FIRST_CHECK_MINUTES);
    return { redirect: url };
  },

  /**
   * `checkout.again` (ADR 0112 d3): a renewal taken by the card that paid the
   * earlier order, without the buyer. Any refusal, a card that asks the buyer
   * to confirm included, answers not paid, and the buyer is sent the order.
   */
  async again(input: { method: string; order: LentOrder & { total: number }; earlier: string }, host: Host): Promise<{ paid: boolean }> {
    const earlier = await paymentOf(host, { order: input.earlier, state: 'paid' });
    if (!earlier?.intent) return { paid: false };
    const { secret_key } = await settings(host);
    const intent = await stripe(host, secret_key, 'GET', `/payment_intents/${encodeURIComponent(earlier.intent)}`);
    const customer = typeof intent.customer === 'string' ? intent.customer : '';
    const method = typeof intent.payment_method === 'string' ? intent.payment_method : '';
    if (!customer || !method) return { paid: false };
    const order = input.order;
    let made: Record<string, unknown>;
    try {
      made = await stripe(
        host,
        secret_key,
        'POST',
        '/payment_intents',
        { amount: order.total, currency: order.currency.toLowerCase(), customer, payment_method: method, off_session: true, confirm: true, metadata: { order: order.id, number: order.number, renews: input.earlier } },
        `again-${order.id}`,
      );
    } catch {
      return { paid: false };
    }
    const id = String(made.id ?? '');
    if (made.status !== 'succeeded' || !id) return { paid: false };
    await host.collections.insert('payments', { session: id, order: order.id, number: order.number, amount: order.total, currency: order.currency, intent: id, state: 'paid' });
    return { paid: true };
  },

  /** Stripe's webhook: a session paid, or a payment refunded on Stripe's dashboard. */
  async webhook(input: { body: string; headers: Record<string, string> }, host: Host): Promise<{ status: number; body: string }> {
    const { webhook_secret } = await settings(host);
    if (!webhook_secret) return { status: 503, body: 'the webhook signing secret is not set' };
    if (!(await signed(input.headers['stripe-signature'] ?? '', input.body, webhook_secret))) return { status: 400, body: 'not signed by Stripe' };
    const event = JSON.parse(input.body) as { type?: string; data?: { object?: Record<string, unknown> } };
    const object = event.data?.object ?? {};
    if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded' || event.type === 'checkout.session.expired') {
      const payment = await paymentOf(host, { session: String(object.id ?? '') });
      // A session this site did not make (another site on the same account): heard, and left.
      if (payment) await settle(host, payment, object);
      return { status: 200, body: 'ok' };
    }
    if (event.type === 'charge.refunded') {
      const payment = await paymentOf(host, { intent: String(object.payment_intent ?? '') });
      // Stripe's own count of what was given back, however it was given: here or on its dashboard.
      if (payment && typeof object.amount_refunded === 'number' && object.amount_refunded > (payment.refunded ?? 0)) {
        await host.collections.update('payments', payment.id, { refunded: Math.min(payment.amount, object.amount_refunded) });
      }
      // All of it given back: the order is refunded, which an order the owner refunded here already is.
      if (payment && object.refunded === true && payment.state !== 'refunded') {
        await host.collections.update('payments', payment.id, { state: 'refunded' });
        await host.orders.refunded(payment.order);
      }
    }
    return { status: 200, body: 'ok' };
  },

  /** Queued once for each session: still open, it is asked again, waiting longer each time. */
  async check(input: { input: { session: string } }, host: Host): Promise<void> {
    const payment = await paymentOf(host, { session: input.input.session });
    if (!payment || payment.state !== 'open') return;
    const { secret_key } = await settings(host);
    const session = await stripe(host, secret_key, 'GET', `/checkout/sessions/${encodeURIComponent(payment.session)}`);
    if ((await settle(host, payment, session)) === 'open') throw new Error(`order ${payment.number} is not paid yet`);
  },

  /** On an order: asks Stripe now, for the owner who does not want to wait. */
  async checkOrder(input: { order: LentOrder }, host: Host): Promise<string> {
    const payment = await paymentOf(host, { order: input.order.id });
    if (!payment) return 'This order was not paid by card.';
    if (payment.state === 'paid' || payment.state === 'refunded') return `Stripe: ${payment.state}.`;
    const { secret_key } = await settings(host);
    const said = await settle(host, payment, await stripe(host, secret_key, 'GET', `/checkout/sessions/${encodeURIComponent(payment.session)}`));
    return `Stripe: ${said}.`;
  },

  /**
   * On an order: gives back to the card whatever of the payment is left, and
   * marks the order refunded. Giving money back from the order's own page
   * (`giveBack`) keeps the refund on the order, with its credit note.
   */
  async refund(input: { order: LentOrder }, host: Host): Promise<string> {
    const payment = await paymentOf(host, { order: input.order.id, state: 'paid' });
    if (!payment?.intent) throw new Error('This order has no card payment to refund.');
    const { secret_key } = await settings(host);
    // No amount: Stripe gives back what is left of the payment.
    await stripe(host, secret_key, 'POST', '/refunds', { payment_intent: payment.intent, metadata: { order: payment.order } }, `refund-${payment.intent}`);
    await host.collections.update('payments', payment.id, { state: 'refunded', refunded: payment.amount });
    await host.orders.refunded(payment.order);
    return 'Refunded.';
  },

  /**
   * `checkout.refund` (ADR 0135 d1): the owner gives back money on an order
   * this extension's card paid, all of it or a part, and chose to give it to
   * the card. The program keeps the refund on the order only when this
   * answers `{ refunded: true }`; anything Stripe refuses is said to the
   * owner, and nothing is kept on either side.
   *
   * The idempotency key is the order's refund and its sum: asked again after
   * an answer that was lost, Stripe answers with the refund it made, and the
   * money is not given twice; a refund the owner changes is a new one.
   */
  async giveBack(
    input: { method: string; order: LentOrder; refund: { id: string; amount: number; currency: string; reason?: string } },
    host: Host,
  ): Promise<{ refunded: true; reference: string } | { error: string }> {
    const { order, refund } = input;
    const amount = Number(refund?.amount);
    if (!Number.isInteger(amount) || amount <= 0) return { error: 'there is no sum to give back' };
    // A renewal is its own payment (ADR 0112): the newest paid one of the order is the one given back.
    const payment = await paymentOf(host, { order: order.id, state: 'paid' });
    if (!payment?.intent) return { error: 'this order has no card payment that Stripe can give back' };
    if (String(refund.currency ?? '').toLowerCase() !== String(payment.currency ?? '').toLowerCase()) return { error: `the card was charged in ${payment.currency}, not ${refund.currency}` };
    const left = payment.amount - (payment.refunded ?? 0);
    if (amount > left) return { error: `only ${left} of the card payment is left to give back` };
    const { secret_key } = await settings(host);
    let made: Record<string, unknown>;
    try {
      made = await stripe(
        host,
        secret_key,
        'POST',
        '/refunds',
        {
          payment_intent: payment.intent,
          amount,
          reason: 'requested_by_customer',
          metadata: { order: order.id, number: order.number, refund: refund.id, ...(refund.reason ? { why: refund.reason.slice(0, 500) } : {}) },
        },
        `refund-${order.id}-${refund.id}-${amount}`,
      );
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
    const id = String(made.id ?? '');
    // `pending` is a refund on its way, as most card refunds are at first; `failed` and `canceled` gave nothing.
    if (!id || made.status === 'failed' || made.status === 'canceled') return { error: `Stripe did not give the money back${made.failure_reason ? ` (${String(made.failure_reason)})` : ''}` };
    // The money moved: what is kept here only follows it, so a slip in keeping does not undo the answer.
    await given(host, payment, made).catch(() => {});
    return { refunded: true, reference: id };
  },
};
