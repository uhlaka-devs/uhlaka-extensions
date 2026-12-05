/**
 * Subscriptions (ADR 0112): plans that renew, as content of the site, sold by
 * the shop. A plan is an entry of a type the owner names when it is turned on
 * (`plan`, ADR 0089 d1), which also sells: it is bought through the one cart
 * and checkout (d3), one at a time. Its trait adds two fields: every how many
 * months it renews (the field the shop reads, ADR 0112 d1) and the member
 * level it gives.
 *
 * - An order paid for a plan starts a subscription, or extends the one the
 *   member has, and gives the plan's level by `members`. A buyer with no
 *   account yet is kept by their address, and given it when they make one.
 * - When a subscription is due, the hourly job asks the program for a renewal
 *   (`host.orders.again`): the way that paid takes it by itself when it can
 *   (a card kept by Stripe), else the buyer is sent the order to pay. Paid,
 *   it extends the subscription like any order; not paid within the days the
 *   owner gives, the level is taken and the subscription ends.
 * - A member stops renewing from the plan's page (the block "Stop renewing")
 *   and keeps the plan until the end of what they paid; the owner does the
 *   same from the order. A refund ends it at once.
 *
 * What it keeps is not content: who has which plan until when, and each
 * period paid, by its order.
 */
type Host = import('@uhlaka/sdk').ExtensionHost;
type Entry = import('@uhlaka/sdk').TraitEntry;

type Row = Record<string, unknown>;
type State = 'active' | 'renewing' | 'stopped' | 'ended';

const WORDS = {
  en: {
    active: 'Renews on {date}',
    renewing: 'Renewal waiting for payment, open until {date}',
    stopped: 'Will not renew; yours until {date}',
    ended: 'Ended on {date}',
    none: 'You have no subscription yet.',
    notThis: 'You have not taken this plan.',
    signInTitle: 'Sign in first',
    signIn: 'Sign in to the account you bought the plan with: your subscriptions are kept there.',
    signInButton: 'Sign in',
    nowhere: 'This page is not a plan.',
    backButton: 'Back to the plan',
    stoppedTitle: 'It will not renew',
    stoppedText: 'Your subscription will not renew. What it gives you stays yours until {date}.',
    nothingTitle: 'Nothing to stop',
    nothingText: 'You have no subscription to this plan that renews.',
    stoppedOrder: 'It will not renew; it ends on {date}.',
    noneOrder: 'This order has no subscription that renews.',
  },
  ro: {
    active: 'Se reînnoiește pe {date}',
    renewing: 'Reînnoirea așteaptă plata, deschis până pe {date}',
    stopped: 'Nu se mai reînnoiește; al tău până pe {date}',
    ended: 'Încheiat pe {date}',
    none: 'Nu ai încă niciun abonament.',
    notThis: 'Nu ai luat acest plan.',
    signInTitle: 'Intră mai întâi în cont',
    signIn: 'Intră în contul cu care ai cumpărat planul: abonamentele tale se păstrează acolo.',
    signInButton: 'Intră în cont',
    nowhere: 'Pagina aceasta nu este un plan.',
    backButton: 'Înapoi la plan',
    stoppedTitle: 'Nu se mai reînnoiește',
    stoppedText: 'Abonamentul tău nu se va mai reînnoi. Ce îți oferă rămâne al tău până pe {date}.',
    nothingTitle: 'Nimic de oprit',
    nothingText: 'Nu ai un abonament la acest plan care să se reînnoiască.',
    stoppedOrder: 'Nu se mai reînnoiește; se încheie pe {date}.',
    noneOrder: 'Comanda aceasta nu are un abonament care se reînnoiește.',
  },
} as const;
type Words = Record<keyof (typeof WORDS)['en'], string>;

export const wordsFor = (language: unknown): Words => {
  const code = typeof language === 'string' ? language.toLowerCase().split('-')[0] : '';
  return code === 'ro' ? WORDS.ro : WORDS.en;
};
const say = (word: string, values: Record<string, string | number>): string => word.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

/** A day and time as a collection keeps it: `2026-12-05T14:05`, in UTC. */
const stamp = (at: number): string => new Date(at).toISOString().slice(0, 16);
const timeOf = (value: unknown): number => (typeof value === 'string' && value ? Date.parse(`${value.slice(0, 16)}Z`) : Number.NaN);
/** A day as a member reads it: `5 December 2026`, in their language. */
const dayOf = (value: unknown, language: unknown): string => {
  const at = timeOf(value);
  if (Number.isNaN(at)) return '';
  return new Intl.DateTimeFormat(wordsFor(language) === WORDS.ro ? 'ro-RO' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(at);
};

/**
 * So many months after a time, on the same day of the month, or the last day
 * of a shorter month: 31 January and one month is 28 (or 29) February.
 */
export function addMonths(at: number, months: number): number {
  const d = new Date(at);
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.getTime();
}

const DAY = 86_400_000;
/** At most so many subscriptions are handled by one run of the hourly job; the rest by the next. */
const AT_ONCE = 50;

const bare = (address: string): string => address.replace(/\/+$/, '') || '/';
/** The plan a page is: by its address, else by its last part (a page in another language has another address). */
function entryAt(page: unknown, entries: Entry[]): Entry | undefined {
  if (typeof page !== 'string' || !page.startsWith('/')) return undefined;
  const at = bare(page);
  const last = at.split('/').pop() ?? '';
  return entries.find((e) => bare(e.address) === at) ?? entries.find((e) => e.slug === last);
}

const isOn = (value: unknown): boolean => value !== false;
async function settingsOf(host: Host): Promise<{ grace: number; mail_started: boolean; mail_ended: boolean }> {
  const [row] = await host.collections.list('settings');
  const grace = Number(row?.grace_days ?? 7);
  return { grace: Number.isFinite(grace) && grace >= 0 ? Math.min(Math.floor(grace), 60) : 7, mail_started: isOn(row?.mail_started), mail_ended: isOn(row?.mail_ended) };
}

/** A message to a member; one that cannot be sent (no mail set up yet) does not undo what was done. */
async function tell(host: Host, visitor: string, message: 'started' | 'ended', link: string): Promise<void> {
  if (!visitor) return;
  try {
    await host.mail.send(visitor, message, { link });
  } catch {
    // Not sent, and not tried again: the subscription stands.
  }
}

/**
 * The member level a plan gives, by the name or the id the owner wrote in
 * "Member level it gives": '' when it names none of the site's levels.
 */
async function levelOf(host: Host, plan: Entry | undefined): Promise<string> {
  const named = String(plan?.fields.level ?? '').trim().toLowerCase();
  if (!named) return '';
  const levels = await host.members.levels();
  return (levels.find((l) => l.id.toLowerCase() === named) ?? levels.find((l) => l.name.trim().toLowerCase() === named))?.id ?? '';
}

/** A level given or taken; a member who is gone, or a level the owner removed, leaves the subscription as it is. */
async function level(host: Host, how: 'give' | 'take', visitor: unknown, id: unknown): Promise<void> {
  if (typeof visitor !== 'string' || !visitor || typeof id !== 'string' || !id) return;
  try {
    await host.members[how](visitor, id);
  } catch {
    // Said by the program's log; nothing to undo here.
  }
}

/** Who a subscription is: the member, or the address they bought with while they have no account. */
const keyOf = (visitor: string, email: string, plan: string): string => `${visitor || `@${email}`}:${plan}`;

const one = async (host: Host, where: Row): Promise<Row | null> => (await host.collections.find('subscriptions', { where, limit: 1 })).rows[0] ?? null;

/** A subscription ended: its level taken, its member told. */
async function end(host: Host, row: Row, at: number, plans: Entry[], told: boolean): Promise<void> {
  await host.collections.update('subscriptions', String(row.id), { state: 'ended', ended: stamp(at), renewal: '' });
  await level(host, 'take', row.visitor, row.level);
  const plan = plans.find((p) => p.slug === row.plan);
  if (told) await tell(host, String(row.visitor ?? ''), 'ended', plan?.address ?? '/');
}

/** What a member reads of a subscription: when it renews, waits, or ends. */
const stateText = (row: Row, words: Words, language: unknown): string => {
  const state = (['active', 'renewing', 'stopped', 'ended'] as const).find((s) => s === row.state) ?? 'ended';
  const date = state === 'ended' ? (row.ended ?? row.until) : row.until;
  return say(words[state], { date: dayOf(date, language) });
};

interface Asked {
  visitor?: unknown;
  type?: unknown;
  entry?: unknown;
  language?: unknown;
}

interface Posted {
  visitor?: { id: string } | null;
  page?: unknown;
  query?: Record<string, string>;
}

/** What a page answers with: a title, a few words and one button, drawn by the site with its theme. */
const page = (title: string, text: string, button: string, href: string) => ({
  page: {
    title,
    blocks: [
      { type: 'text', content: { body: [{ type: 'paragraph', children: [{ text }] }] } },
      { type: 'buttons', content: { items: [{ action: { label: button, href } }] } },
    ],
  },
});

export const actions = {
  /**
   * An order paid: each of its lines that is a plan and renews starts the
   * buyer's subscription, or extends theirs from where it ends. A renewal
   * extends the subscription it was made for. Once for each order and plan.
   */
  async paid(input: { id?: unknown }, host: Host) {
    const order = await host.orders.get(String(input.id ?? ''));
    if (!order) return;
    const lines = (Array.isArray(order.lines) ? (order.lines as Row[]) : []).filter((l) => typeof l.renews === 'number' && l.renews > 0);
    if (!lines.length) return;
    const plans = await host.entries('plan');
    const email = String(order.email ?? '').toLowerCase();
    const member = email ? await host.members.find(email) : null;
    const settings = await settingsOf(host);
    const at = Date.now();
    for (const line of lines) {
      const plan = plans.find((p) => line.product === `${p.type}/${p.slug}`);
      if (!plan) continue;
      const orderId = String(order.id);
      const periodKey = `${orderId}:${line.product}`;
      if ((await host.collections.find('periods', { where: { key: periodKey }, limit: 1 })).count) continue;
      const visitor = member?.id ?? '';
      // A renewal extends the subscription it renews; any other order, the buyer's own to this plan.
      const had = (typeof order.renews === 'string' && order.renews ? await one(host, { order: order.renews, plan: plan.slug }) : null) ?? (await one(host, { key: keyOf(visitor, email, plan.slug) }));
      const until = timeOf(had?.until);
      const from = had && had.state !== 'ended' && until > at ? until : at;
      const months = Number(line.renews);
      const next = addMonths(from, months);
      const given = await levelOf(host, plan);
      const fields = { state: 'active' as State, until: stamp(next), order: orderId, renewal: '', months, level: given, product: String(line.product), ended: '' };
      let key = keyOf(visitor, email, plan.slug);
      if (had) {
        key = String(had.key);
        // A plan whose level changed: the old one taken, the new one given.
        if (had.level && had.level !== given) await level(host, 'take', had.visitor, had.level);
        await host.collections.update('subscriptions', String(had.id), { ...fields, ...(had.state === 'ended' ? { started: stamp(at) } : {}) });
      } else await host.collections.insert('subscriptions', { key, visitor, email, plan: plan.slug, started: stamp(at), ...fields });
      await host.collections.insert('periods', { key: periodKey, order: orderId, visitor: had ? String(had.visitor ?? '') : visitor, subscription: key, plan: plan.title, from: stamp(from), until: stamp(next) });
      const who = had ? String(had.visitor ?? '') : visitor;
      await level(host, 'give', who, given);
      if ((!had || had.state === 'ended') && settings.mail_started) await tell(host, who, 'started', plan.address);
    }
  },

  /** An order refunded: the subscription whose last period it paid ends at once. */
  async refunded(input: { id?: unknown }, host: Host) {
    const id = String(input.id ?? '');
    if (!id) return;
    const { rows } = await host.collections.find('subscriptions', { where: { order: id, state: { ne: 'ended' } }, limit: 50 });
    if (!rows.length) return;
    const plans = await host.entries('plan').catch(() => [] as Entry[]);
    const settings = await settingsOf(host);
    for (const row of rows) await end(host, row, Date.now(), plans, settings.mail_ended);
  },

  /**
   * Every hour: a subscription due is renewed (an order made, taken by the
   * card kept or sent to the buyer); one whose renewal is not paid within
   * the days given, or that will not renew and is over, ends.
   */
  async renew(input: { now?: unknown; at?: unknown }, host: Host) {
    // The clock says when it runs (`at`); a test, by `now`.
    const at = typeof input.now === 'number' ? input.now : typeof input.at === 'string' && !Number.isNaN(Date.parse(input.at)) ? Date.parse(input.at) : Date.now();
    const settings = await settingsOf(host);
    const plans = await host.entries('plan');
    const due = await host.collections.find('subscriptions', { where: { state: 'active', until: { lte: stamp(at) } }, order: 'until', limit: AT_ONCE });
    for (const row of due.rows) {
      try {
        const made = await host.orders.again(String(row.order), String(row.product));
        // Paid at once, the order's `order.paid` extends it; until then it waits as a renewal.
        const fresh = await host.collections.read('subscriptions', String(row.id));
        if (fresh?.state === 'active' && fresh.order === row.order) await host.collections.update('subscriptions', String(row.id), { state: 'renewing', renewal: String(made.id ?? '') });
      } catch {
        // The plan is no longer sold, or its last order is gone: nothing can renew it.
        await end(host, row, at, plans, settings.mail_ended);
      }
    }
    const late = await host.collections.find('subscriptions', { where: { state: 'renewing', until: { lte: stamp(at - settings.grace * DAY) } }, order: 'until', limit: AT_ONCE });
    for (const row of late.rows) await end(host, row, at, plans, settings.mail_ended);
    const over = await host.collections.find('subscriptions', { where: { state: 'stopped', until: { lte: stamp(at) } }, order: 'until', limit: AT_ONCE });
    for (const row of over.rows) await end(host, row, at, plans, settings.mail_ended);
  },

  /** A new account (its address confirmed): the plans bought with that address before it are its own now, with their levels. */
  async joined(input: { id?: unknown }, host: Host) {
    const member = await host.members.get(String(input.id ?? ''));
    if (!member) return;
    const email = member.email.toLowerCase();
    const { rows } = await host.collections.find('subscriptions', { where: { visitor: '', email }, limit: 100 });
    for (const row of rows) {
      const key = keyOf(member.id, email, String(row.plan));
      if (await one(host, { key })) continue;
      const was = String(row.key);
      await host.collections.update('subscriptions', String(row.id), { key, visitor: member.id });
      const periods = await host.collections.find('periods', { where: { subscription: was }, limit: 500 });
      for (const p of periods.rows) await host.collections.update('periods', String(p.id), { subscription: key, visitor: member.id });
      if (row.state !== 'ended') await level(host, 'give', member.id, row.level);
    }
  },

  /** A visitor who removed their account (ADR 0064 d6): nothing of theirs is kept. */
  async forget(input: { id?: unknown }, host: Host) {
    const visitor = String(input.id ?? '');
    if (!visitor) return;
    for (const collection of ['subscriptions', 'periods']) {
      for (;;) {
        const { rows } = await host.collections.find(collection, { where: { visitor }, limit: 500 });
        if (!rows.length) break;
        for (const row of rows) await host.collections.delete(collection, String(row.id));
      }
    }
  },

  /** "Stop renewing", posted from a plan's page: the member's subscription to it will not renew, and stays theirs until it ends. */
  async stop(input: Posted, host: Host) {
    const words = wordsFor(input.query?.l);
    const plan = entryAt(input.page, await host.entries('plan'));
    if (!plan) return page(words.nowhere, words.nowhere, words.backButton, '/');
    if (!input.visitor?.id) return page(words.signInTitle, words.signIn, words.signInButton, '/_/account');
    const row = await one(host, { visitor: input.visitor.id, plan: plan.slug, state: { in: ['active', 'renewing'] } });
    if (!row) return page(words.nothingTitle, words.nothingText, words.backButton, plan.address);
    await host.collections.update('subscriptions', String(row.id), { state: 'stopped' });
    return page(words.stoppedTitle, say(words.stoppedText, { date: dayOf(row.until, input.query?.l) }), words.backButton, plan.address);
  },

  /** On an order, for the owner: the subscription it paid for will not renew. */
  async stopOrder(input: { order?: { id?: unknown; language?: unknown } }, host: Host) {
    const id = String(input.order?.id ?? '');
    const words = wordsFor('en');
    const { rows } = await host.collections.find('subscriptions', { where: { order: id, state: { in: ['active', 'renewing'] } }, limit: 50 });
    if (!id || !rows.length) return words.noneOrder;
    for (const row of rows) await host.collections.update('subscriptions', String(row.id), { state: 'stopped' });
    return say(words.stoppedOrder, { date: dayOf(rows[0]!.until, 'en') });
  },

  /** The part "Your subscription" on a plan's page: whether the member has it, and until when. */
  async status(input: Asked, host: Host) {
    const words = wordsFor(input.language);
    const visitor = typeof input.visitor === 'string' ? input.visitor : '';
    const plan = (await host.entries('plan')).find((p) => p.type === input.type && p.slug === input.entry);
    if (!visitor || !plan) return { rows: [] };
    const row = await one(host, { visitor, plan: plan.slug });
    if (!row) return { rows: [], empty: words.notThis };
    return { rows: [{ title: plan.title, state: stateText(row, words, input.language), progress: null, href: '' }] };
  },

  /** Subscriptions in My account (`account.section`, ADR 0089 d6) and the block "Subscriptions of this visitor". */
  async mine(input: Asked, host: Host) {
    const words = wordsFor(input.language);
    const visitor = typeof input.visitor === 'string' ? input.visitor : '';
    if (!visitor) return { rows: [], empty: words.none };
    const { rows } = await host.collections.find('subscriptions', { where: { visitor }, order: '-until', limit: 50 });
    const plans = await host.entries('plan');
    const out = rows.map((row) => {
      const plan = plans.find((p) => p.slug === row.plan);
      return { title: plan?.title ?? String(row.plan), state: stateText(row, words, input.language), progress: null, href: plan?.address ?? '' };
    });
    return { rows: out, empty: words.none };
  },

  /** The column Subscribers of the plans' list: those whose subscription has not ended. */
  async subscribers(input: { entries?: unknown }, host: Host) {
    const values: Record<string, number> = {};
    for (const plan of Array.isArray(input.entries) ? input.entries.filter((e): e is string => typeof e === 'string') : []) {
      values[plan] = (await host.collections.find('subscriptions', { where: { plan, state: { ne: 'ended' } }, limit: 1 })).count;
    }
    return { values };
  },

  /** What it keeps of a visitor, for "download my data" (ADR 0064 d6). */
  async data(input: Asked, host: Host) {
    const visitor = typeof input.visitor === 'string' ? input.visitor : '';
    if (!visitor) return {};
    const strip = (rows: Row[]) => rows.map(({ id: _id, key: _key, visitor: _visitor, ...rest }) => rest);
    const [subscriptions, periods] = await Promise.all(['subscriptions', 'periods'].map((c) => host.collections.find(c, { where: { visitor }, limit: 500 })));
    return { subscriptions: strip(subscriptions!.rows), periodsPaid: strip(periods!.rows) };
  },

  /** The tab Subscriptions of Statistics: how many are active, and those started and ended in the time asked, by plan. */
  async report(input: { range?: unknown; now?: unknown }, host: Host) {
    const at = typeof input.now === 'number' ? input.now : Date.now();
    const days = input.range === 'today' ? 0 : Number(input.range) || 30;
    const since = days === 0 ? new Date(at).toISOString().slice(0, 10) : stamp(at - days * DAY);
    const [plans, open, started, ended] = await Promise.all([
      host.entries('plan'),
      host.collections.find('subscriptions', { where: { state: { ne: 'ended' } }, limit: 500 }),
      host.collections.find('subscriptions', { where: { started: { gte: since } }, limit: 500 }),
      host.collections.find('subscriptions', { where: { state: 'ended', ended: { gte: since } }, limit: 500 }),
    ]);
    const title = (slug: unknown): string => plans.find((p) => p.slug === slug)?.title ?? String(slug);
    const count = (rows: Row[]) => {
      const by = new Map<string, number>();
      for (const row of rows) by.set(title(row.plan), (by.get(title(row.plan)) ?? 0) + 1);
      return [...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 20).map(([label, value]) => ({ label, value }));
    };
    return {
      totals: [
        { label: 'Active', value: open.count },
        { label: 'Started in this time', value: started.count },
        { label: 'Ended in this time', value: ended.count },
      ],
      chart: null,
      lists: [
        { title: 'Active by plan', rows: count(open.rows) },
        { title: 'Started by plan', rows: count(started.rows) },
        { title: 'Ended by plan', rows: count(ended.rows) },
      ],
    };
  },
};
