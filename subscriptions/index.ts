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
 * - A plan may renew by the week, and give days free first (ADR 0149 d4):
 *   the shop sells it at nothing for those days, and the first renewal
 *   comes when they end.
 * - A member changes plan from the other plan's page (the block "Change to
 *   this plan"): to a dearer one at once, what is left of the period paid
 *   counted (`host.orders.changePlan`); to a cheaper one when the period
 *   paid ends, by renewing into it (`host.orders.again` with the other plan).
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
    next: 'Changes to {plan} on {date}',
    changeNoneTitle: 'Nothing to change',
    changeNone: 'You have no subscription to another plan to change from.',
    changeSameTitle: 'This is your plan',
    changeSame: 'You already have this plan.',
    changePayTitle: 'Pay for your new plan',
    changePay: 'Your new plan, {plan}, costs {left} less for what is left of the one you paid. It starts once the order is paid.',
    changePayButton: 'Pay the order',
    changedTitle: 'Your plan is changed',
    changed: 'Your plan is now {plan}.',
    laterTitle: 'Your plan changes when this one ends',
    later: 'From {date} your plan will be {plan}, at its price then.',
    cannotTitle: 'The plan cannot be changed',
    cannot: 'This plan cannot be bought now. Try again later, or write to us.',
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
    next: 'Trece la {plan} pe {date}',
    changeNoneTitle: 'Nimic de schimbat',
    changeNone: 'Nu ai un abonament la alt plan de la care să treci.',
    changeSameTitle: 'Acesta e planul tău',
    changeSame: 'Ai deja acest plan.',
    changePayTitle: 'Plătește noul plan',
    changePay: 'Noul tău plan, {plan}, costă cu {left} mai puțin pentru ce a rămas din cel plătit. Începe când comanda e plătită.',
    changePayButton: 'Plătește comanda',
    changedTitle: 'Planul tău s-a schimbat',
    changed: 'Planul tău este acum {plan}.',
    laterTitle: 'Planul se schimbă când se încheie acesta',
    later: 'De pe {date} planul tău va fi {plan}, la prețul de atunci.',
    cannotTitle: 'Planul nu se poate schimba',
    cannot: 'Acest plan nu se poate cumpăra acum. Încearcă mai târziu sau scrie-ne.',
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

/** How a line of an order renews (ADR 0149 d4): every so many months, or weeks. */
const unitOf = (value: unknown): 'months' | 'weeks' => (value === 'weeks' ? 'weeks' : 'months');
/** One period after a time: so many months, or weeks. */
export const after = (at: number, count: number, unit: 'months' | 'weeks'): number => (unit === 'weeks' ? at + count * 7 * DAY : addMonths(at, count));
/** About how many days a period lasts, to weigh two plans' prices for a day. */
const daysOf = (count: number, unit: 'months' | 'weeks'): number => (unit === 'weeks' ? count * 7 : count * 30.44);
/** Whether a plan's entry counts weeks: the second of its two options in "Counted in". */
const weeksIn = (plan: Entry | undefined): boolean => /^(weeks|săptămâni)$/i.test(String(plan?.fields.unit ?? '').trim());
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
const stateText = (row: Row, words: Words, language: unknown, plans: Entry[] = []): string => {
  const state = (['active', 'renewing', 'stopped', 'ended'] as const).find((s) => s === row.state) ?? 'ended';
  const date = state === 'ended' ? (row.ended ?? row.until) : row.until;
  // A cheaper plan chosen (ADR 0149 d4): said instead of when it renews.
  const next = state === 'active' && typeof row.next === 'string' && row.next ? plans.find((p) => `${p.type}/${p.slug}` === row.next) : undefined;
  if (next) return say(words.next, { plan: next.title, date: dayOf(date, language) });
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
      // A change of plan (ADR 0149 d4): the subscription it replaces ends now, without its "ended" message; the new one starts now.
      const changes = typeof order.changes === 'string' && order.changes ? order.changes : '';
      if (changes) {
        const { rows: replaced } = await host.collections.find('subscriptions', { where: { order: changes, state: { ne: 'ended' } }, limit: 10 });
        for (const row of replaced) if (row.plan !== plan.slug) await end(host, row, at, plans, false);
      }
      // A renewal extends the subscription it renews, into another plan when one was chosen; any other order, the buyer's own to this plan.
      const renews = typeof order.renews === 'string' && order.renews ? order.renews : '';
      const had = (renews ? ((await one(host, { order: renews, plan: plan.slug })) ?? (await one(host, { order: renews, next: line.product }))) : null) ?? (await one(host, { key: keyOf(visitor, email, plan.slug) }));
      const until = timeOf(had?.until);
      const from = had && had.state !== 'ended' && until > at ? until : at;
      const months = Number(line.renews);
      const unit = unitOf(line.renewsIn);
      // Days free first (ADR 0149 d4): this period lasts them, and the first renewal comes after.
      const trial = Number(line.trial) > 0 ? Math.floor(Number(line.trial)) : 0;
      const next = trial ? from + trial * DAY : after(from, months, unit);
      const given = await levelOf(host, plan);
      const fields = { state: 'active' as State, until: stamp(next), order: orderId, renewal: '', months, unit, level: given, product: String(line.product), ended: '', next: '' };
      let key = keyOf(visitor, email, plan.slug);
      if (had && had.plan !== plan.slug) {
        // Renewed into the plan chosen: the subscription is that plan's now.
        if (await one(host, { key })) key = `${key}:${orderId}`;
        const was = String(had.key);
        await host.collections.update('subscriptions', String(had.id), { key, plan: plan.slug });
        const periods = await host.collections.find('periods', { where: { subscription: was }, limit: 500 });
        for (const p of periods.rows) await host.collections.update('periods', String(p.id), { subscription: key });
        had.key = key;
        had.plan = plan.slug;
      }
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
        // A cheaper plan chosen (ADR 0149 d4) takes the place of this one now, by renewing into it.
        const made = row.next ? await host.orders.again(String(row.order), String(row.product), String(row.next)) : await host.orders.again(String(row.order), String(row.product));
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

  /**
   * "Change to this plan", posted from a plan's page (ADR 0149 d4): the
   * member's subscription to another plan becomes this one. A plan that
   * costs more for a day starts now, at its price less what is left of the
   * period paid (an order taken as a renewal is, or sent to pay); one that
   * costs less starts when the period paid ends.
   */
  async change(input: Posted, host: Host) {
    const words = wordsFor(input.query?.l);
    const plans = await host.entries('plan');
    const plan = entryAt(input.page, plans);
    if (!plan) return page(words.nowhere, words.nowhere, words.backButton, '/');
    if (!input.visitor?.id) return page(words.signInTitle, words.signIn, words.signInButton, '/_/account');
    const { rows } = await host.collections.find('subscriptions', { where: { visitor: input.visitor.id, state: 'active' }, order: '-until', limit: 20 });
    if (rows.some((r) => r.plan === plan.slug)) return page(words.changeSameTitle, words.changeSame, words.backButton, plan.address);
    const row = rows[0];
    const was = plans.find((p) => p.slug === row?.plan);
    if (!row || !was) return page(words.changeNoneTitle, words.changeNone, words.backButton, plan.address);
    const product = `${plan.type}/${plan.slug}`;
    const daily = (p: Entry): number => (typeof p.price === 'number' ? p.price : 0) / daysOf(Math.max(1, Number(p.fields.months) || 1), weeksIn(p) ? 'weeks' : 'months');
    if (daily(plan) <= daily(was)) {
      await host.collections.update('subscriptions', String(row.id), { next: product });
      return page(words.laterTitle, say(words.later, { date: dayOf(row.until, input.query?.l), plan: plan.title }), words.backButton, plan.address);
    }
    const [period] = (await host.collections.find('periods', { where: { order: String(row.order) }, order: '-until', limit: 1 })).rows;
    const from = typeof period?.from === 'string' ? period.from : String(row.started ?? '');
    try {
      const made = await host.orders.changePlan(String(row.order), String(row.product), product, { from: `${from.slice(0, 16)}:00Z`, until: `${String(row.until).slice(0, 16)}:00Z` });
      if (made.state === 'paid') return page(words.changedTitle, say(words.changed, { plan: plan.title }), words.backButton, plan.address);
      const line = (Array.isArray(made.lines) ? (made.lines as Row[]) : [])[0];
      const left = typeof plan.price === 'number' && typeof line?.price === 'number' ? Math.max(0, plan.price - line.price) : 0;
      const money = new Intl.NumberFormat(wordsFor(input.query?.l) === WORDS.ro ? 'ro-RO' : 'en-GB', { style: 'currency', currency: String(made.currency ?? plan.currency ?? 'RON') }).format(left / 100);
      return page(words.changePayTitle, say(words.changePay, { plan: plan.title, left: money }), words.changePayButton, made.link);
    } catch {
      return page(words.cannotTitle, words.cannot, words.backButton, plan.address);
    }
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
    return { rows: [{ title: plan.title, state: stateText(row, words, input.language, await host.entries('plan')), progress: null, href: '' }] };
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
      return { title: plan?.title ?? String(row.plan), state: stateText(row, words, input.language, plans), progress: null, href: plan?.address ?? '' };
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
