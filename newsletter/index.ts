/**
 * Newsletter (ADR 0115): a list of subscribers the site keeps itself, and
 * issues that are entries of a type the owner names when it is turned on
 * (`issue`, ADR 0089 d1), so each issue is also a page of the site.
 *
 * - The block "Sign up" takes an address, a name if they like, and their
 *   consent. The address waits, and is sent "Confirm" (ADR 0114 d3) with a
 *   link to a page whose button confirms it (ADR 0114 d4): a mail scanner
 *   that opens the link confirms nothing. Whatever the address's state, the
 *   visitor sees the same answer, so nobody learns who is subscribed.
 * - An issue published for the first time (`entry.published`) is sent unless
 *   its "Publish it on the site only" is ticked: a row in `issues`, unique by
 *   the entry, so publishing it again sends nothing. The job sends it to the
 *   confirmed subscribers, a batch a minute, in the order they are kept; the
 *   program fills the message with the issue's title and words (ADR 0115 d2).
 * - Every issue carries where its reader leaves (ADR 0115 d3): a page with
 *   one button, which mail programs also post to by themselves (RFC 8058).
 *   Leaving keeps only the address and the day, so the owner sees who left;
 *   the address is no longer one the extension may write to.
 *
 * Since 1.1.0 (ADR 0148):
 *
 * - Each issue also goes **in HTML**, drawn by the program in the site's look
 *   (`html: true`), beside its text; mail programs that show only text show
 *   that.
 * - The owner may name **lists** in Settings → Newsletter. A subscriber
 *   confirms every list or one, and changes them on the page each issue links
 *   to; an issue names the list it goes to, or goes to everyone.
 * - An issue may say **when it is sent** ("Send at"), in the settings' time
 *   zone: published before then, it waits; the time may change until then.
 *
 * Since 1.2.0 (ADR 0159), the owner may bring a list of people from another
 * service. The program keeps each address so that it may be written to once:
 * a job sends each "Keep receiving", whose page has the button that confirms,
 * and those who do not press it in {@link ASKED_DAYS} days are forgotten.
 * Nobody who left is ever brought back.
 */
type Host = import('@uhlaka/sdk').ExtensionHost;
type Entry = import('@uhlaka/sdk').TraitEntry;
type Row = Record<string, unknown>;

const WORDS = {
  en: {
    checkTitle: 'Check your inbox',
    checkText: 'If {email} is not subscribed yet, we sent it a message: press the button on the page it links to, and you are subscribed.',
    badTitle: 'Not signed up',
    badText: 'That does not look like an e-mail address. Go back and try again.',
    backButton: 'Back',
    confirmTitle: 'Confirm your subscription',
    confirmText: 'Press the button to receive the newsletter at {email}.',
    confirmButton: 'Confirm',
    confirmedTitle: 'You are subscribed',
    confirmedText: 'The next issue goes to {email}. Each one has a link to leave.',
    leaveTitle: 'Leave the newsletter',
    leaveText: 'Press the button and {email} receives no more issues.',
    leaveButton: 'Leave the newsletter',
    leftTitle: 'You left the newsletter',
    leftText: '{email} receives no more issues. You can sign up again at any time.',
    goneTitle: 'Not found',
    goneText: 'This link is no longer valid. Sign up again if you like.',
    stateWaiting: 'Waiting for you to confirm, at {email}',
    stateConfirmed: 'Subscribed, at {email}',
    stateLeft: 'You left it',
    none: 'You are not subscribed. Sign up with the block on any issue’s page.',
    confirmEvery: 'Confirm: every list',
    confirmOnly: 'Confirm: only {list}',
    listsText: 'You receive: {lists}.',
    listsNone: 'You receive no list now.',
    listsChoose: 'Choose what you receive; each button changes one list.',
    joinList: 'Also receive {list}',
    leaveList: 'Stop receiving {list}',
    leaveAll: 'Leave the newsletter, every list',
    changedTitle: 'Your newsletter',
    noList: 'no list named "{list}" in the settings',
    waitingUntil: 'waits until {at}',
  },
  ro: {
    checkTitle: 'Verifică-ți e-mailul',
    checkText: 'Dacă {email} nu e încă abonat, i-am trimis un mesaj: apasă butonul din pagina la care duce, și ești abonat.',
    badTitle: 'Nu te-ai abonat',
    badText: 'Nu pare o adresă de e-mail. Întoarce-te și încearcă din nou.',
    backButton: 'Înapoi',
    confirmTitle: 'Confirmă abonarea',
    confirmText: 'Apasă butonul ca să primești newsletterul la {email}.',
    confirmButton: 'Confirm',
    confirmedTitle: 'Ești abonat',
    confirmedText: 'Următorul număr ajunge la {email}. Fiecare are un link de dezabonare.',
    leaveTitle: 'Dezabonare',
    leaveText: 'Apasă butonul și {email} nu mai primește niciun număr.',
    leaveButton: 'Dezabonează-mă',
    leftTitle: 'Te-ai dezabonat',
    leftText: '{email} nu mai primește niciun număr. Te poți abona din nou oricând.',
    goneTitle: 'Nu există',
    goneText: 'Linkul acesta nu mai e valabil. Abonează-te din nou dacă vrei.',
    stateWaiting: 'Așteaptă să confirmi, la {email}',
    stateConfirmed: 'Abonat, la {email}',
    stateLeft: 'Te-ai dezabonat',
    none: 'Nu ești abonat. Abonează-te cu blocul de pe pagina oricărui număr.',
    confirmEvery: 'Confirm: toate listele',
    confirmOnly: 'Confirm: doar {list}',
    listsText: 'Primești: {lists}.',
    listsNone: 'Acum nu primești nicio listă.',
    listsChoose: 'Alege ce primești; fiecare buton schimbă o listă.',
    joinList: 'Primește și {list}',
    leaveList: 'Nu mai primi {list}',
    leaveAll: 'Dezabonează-te de la tot newsletterul',
    changedTitle: 'Newsletterul tău',
    noList: 'nicio listă numită „{list}” în setări',
    waitingUntil: 'așteaptă până la {at}',
  },
} as const;
type Words = Record<keyof (typeof WORDS)['en'], string>;

export const wordsFor = (language: unknown): Words => {
  const code = typeof language === 'string' ? language.toLowerCase().split('-')[0] : '';
  return code === 'ro' ? WORDS.ro : WORDS.en;
};
const say = (word: string, values: Record<string, string | number>): string => word.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

const MINUTE = 60_000;
const DAY = 86_400_000;
/** So many messages are queued by one run of the job, each minute; the site's mail queue sends them at its own pace. */
export const BATCH = 100;
/** Someone brought from another service is forgotten when they have not confirmed in so many days (ADR 0159 d3). */
export const ASKED_DAYS = 30;
/** "Confirm" is sent again to an address that signs up again only after so long. */
const AGAIN = 10 * MINUTE;
/** The words the visitor agreed to, kept with their sign-up. */
const CONSENT = "Send me this site's newsletter by e-mail. I can leave at any time, with the link in each message.";

/** A field's lines, each once: the lists the owner named, or those a subscriber receives. */
export const linesOf = (value: unknown): string[] =>
  typeof value === 'string' ? [...new Set(value.split(/\r?\n/).map((l) => l.trim().slice(0, 80)).filter(Boolean))].slice(0, 20) : [];

/** The lists a subscriber receives, of the site's: all of them while they chose none (one who signed up before lists, or chose every one). */
export const listsOf = (row: Row, all: string[]): string[] => {
  const own = linesOf(row.lists).filter((l) => all.includes(l));
  return own.length ? own : all;
};

/** Whether an issue for `list` ('' for everyone) goes to this subscriber. */
export const receives = (row: Row, list: string, all: string[]): boolean => !list || listsOf(row, all).includes(list);

interface Settings {
  days: number;
  lists: string[];
  zone: string;
}

const isZone = (zone: unknown): zone is string => {
  if (typeof zone !== 'string' || !zone) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

async function settingsOf(host: Host): Promise<Settings> {
  const [row] = await host.collections.list('settings');
  return {
    days: Math.min(Math.max(Math.floor(Number(row?.waiting_days) || 7), 1), 90),
    lists: linesOf(row?.lists),
    zone: isZone(row?.zone) ? (row!.zone as string) : 'Europe/Bucharest',
  };
}

/** How far a zone is ahead of UTC at a moment, in milliseconds. */
function offsetAt(at: number, zone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second)) - Math.floor(at / 1000) * 1000;
}

/**
 * The moment an issue's "Send at" names, in the settings' zone: `2026-12-24
 * 09:00` (or with a `T`, or a day alone, at 09:00). Null when it names none.
 */
export function sendAt(value: unknown, zone: string): number | null {
  const found = typeof value === 'string' ? /^\s*(\d{4})-(\d{2})-(\d{2})(?:[T\s]+([01]?\d|2[0-3])[:.]([0-5]\d))?\s*$/.exec(value) : null;
  if (!found) return null;
  const wall = Date.UTC(Number(found[1]), Number(found[2]) - 1, Number(found[3]), found[4] ? Number(found[4]) : 9, found[5] ? Number(found[5]) : 0);
  if (Number.isNaN(wall)) return null;
  let at = wall - offsetAt(wall, zone);
  at = wall - offsetAt(at, zone);
  return at;
}

const nowOf = (input: { now?: unknown; at?: unknown }): number =>
  typeof input.now === 'number' ? input.now : typeof input.at === 'string' && !Number.isNaN(Date.parse(input.at)) ? Date.parse(input.at) : Date.now();
const stamp = (at: number): string => new Date(at).toISOString().slice(0, 16);
const isEmail = (text: string): boolean => /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(text) && text.length <= 254;

const secretOf = (): string => {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** The pages "Confirm" and each issue link to: found by the row's id and its secret, never by either alone. */
const pageOf = (path: 'confirm' | 'leave', row: Row): string => {
  const language = typeof row.language === 'string' && row.language ? `&l=${encodeURIComponent(row.language)}` : '';
  return `/_/x/newsletter/${path}?s=${encodeURIComponent(String(row.id))}&k=${encodeURIComponent(String(row.secret))}${language}`;
};

const text = (body: string) => ({ type: 'text', content: { body: [{ type: 'paragraph', children: [{ text: body }] }] } });
const button = (label: string, href: string) => ({ type: 'buttons', content: { items: [{ action: { label, href } }] } });

/**
 * The member a sign-up may be kept for: the one signed in, when the address
 * typed is their account's own; '' otherwise. A sign-up kept for a member
 * shows in their My account with the link that manages it, so an address
 * someone else typed is never tied to them until it is confirmed from it.
 */
async function ownerOf(host: Host, visitor: string | undefined, email: string): Promise<string> {
  if (!visitor) return '';
  const member = await host.members.get(visitor).catch(() => null);
  return member && member.email.trim().toLowerCase() === email ? member.id : '';
}

async function subscriberBy(host: Host, email: string): Promise<Row | null> {
  return (await host.collections.find('subscribers', { where: { email }, limit: 1 })).rows[0] ?? null;
}

/** The row a link names, by its id and its secret. A post's values come first: the button carries them. */
async function named(host: Host, input: Posted): Promise<Row | null> {
  const posted = input.method === 'POST' ? new URLSearchParams(input.body ?? '') : null;
  const id = posted?.get('s') || input.query?.s || '';
  const secret = posted?.get('k') || input.query?.k || '';
  const row = id ? await host.collections.read('subscribers', id) : null;
  return row && secret && row.secret === secret ? row : null;
}

/** "Confirm"; one that cannot be sent (no mail set up, too many this hour) leaves the sign-up waiting. */
async function askToConfirm(host: Host, row: Row): Promise<void> {
  try {
    await host.mail.send(String(row.email), 'confirm', { link: pageOf('confirm', row), name: String(row.name ?? '') });
  } catch {
    // Not sent: signing up again sends it again.
  }
}

interface Posted {
  method?: string;
  visitor?: { id: string } | null;
  page?: unknown;
  query?: Record<string, string>;
  body?: string;
  fields?: Record<string, unknown>;
  now?: number;
}

interface Asked {
  visitor?: unknown;
  language?: unknown;
}

export const actions = {
  /** The block "Sign up": the address waits for its confirmation, and is sent "Confirm". The answer is the same for every address. */
  async join(input: Posted, host: Host) {
    const language = input.query?.l ?? '';
    const words = wordsFor(language);
    const back = typeof input.page === 'string' && input.page.startsWith('/') ? input.page : '/';
    const f = input.fields ?? {};
    const email = String(f.email ?? '').trim().toLowerCase();
    if (!isEmail(email) || f.consent !== true) return { page: { title: words.badTitle, blocks: [text(words.badText), button(words.backButton, back)] } };
    const name = String(f.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const now = nowOf(input);
    const kept = await subscriberBy(host, email);
    const answer = { page: { title: words.checkTitle, blocks: [text(say(words.checkText, { email })), button(words.backButton, back)] } };
    if (kept?.state === 'confirmed') return answer;
    if (kept?.state === 'waiting' && Number(kept.asked) > now - AGAIN) return answer;
    const consent = `${CONSENT} (${stamp(now)} UTC, ${back})`;
    // The member signed in owns the sign-up only when it is their account's own address: anyone may type any address.
    const visitor = (await ownerOf(host, input.visitor?.id, email)) || (kept && kept.state !== 'left' ? String(kept.visitor ?? '') : '');
    const row: Row = kept
      ? await host.collections.update('subscribers', String(kept.id), { state: 'waiting', name: name || String(kept.name ?? ''), language, consent, source: '', joined: stamp(now), asked: now, left: '', secret: kept.state === 'left' ? secretOf() : kept.secret, visitor })
      : await host.collections.insert('subscribers', { email, name, state: 'waiting', language, visitor, consent, joined: stamp(now), confirmed: '', left: '', asked: now, secret: secretOf() });
    await askToConfirm(host, row);
    return answer;
  },

  /** The page "Confirm" links to (GET), with one button that confirms (POST): a link opened changes nothing. */
  async confirm(input: Posted, host: Host) {
    const words = wordsFor(input.query?.l);
    const row = await named(host, input);
    if (!row || row.state === 'left') return { page: { title: words.goneTitle, blocks: [text(words.goneText), button(words.backButton, '/')] } };
    const email = String(row.email);
    const { lists } = await settingsOf(host);
    if (row.state === 'confirmed') {
      // A button of the page that chooses lists, pressed on this address: it does what it does on "leave".
      if (input.method === 'POST' && new URLSearchParams(input.body ?? '').get('do')) return actions.leave(input, host);
      return manage(host, input, row, lists, [text(say(words.confirmedText, { email }))], words.confirmedTitle);
    }
    if (input.method === 'POST') {
      // Every list, or the one chosen (ADR 0148).
      const only = new URLSearchParams(input.body ?? '').get('only') ?? '';
      // Confirmed by a member signed in, from the link sent to the address: the address is theirs, and so is the sign-up.
      const kept = await host.collections.update('subscribers', String(row.id), {
        state: 'confirmed',
        confirmed: stamp(nowOf(input)),
        lists: lists.includes(only) ? only : '',
        // Someone brought from another service agrees now, by this button (ADR 0159 d3).
        ...(row.state === 'asked' ? { consent: `${CONSENT} (${stamp(nowOf(input))} UTC, by the button of the message "Keep receiving")` } : {}),
        ...(input.visitor?.id ? { visitor: input.visitor.id } : {}),
      });
      return manage(host, input, { ...row, ...kept }, lists, [text(say(words.confirmedText, { email }))], words.confirmedTitle);
    }
    const values = { s: String(row.id), k: String(row.secret) };
    const posts = lists.length ? [{ label: words.confirmEvery, values }, ...lists.slice(0, 20).map((list) => ({ label: say(words.confirmOnly, { list }), values: { ...values, only: list } }))] : [{ label: words.confirmButton, values }];
    return { page: { title: words.confirmTitle, blocks: [text(say(words.confirmText, { email }))], posts } };
  },

  /**
   * The page each issue links to (GET), with one button that leaves (POST).
   * A mail program's own "Unsubscribe" posts here too (RFC 8058), with the
   * id and secret in the address.
   */
  async leave(input: Posted, host: Host) {
    const words = wordsFor(input.query?.l);
    const row = await named(host, input);
    if (!row) return { page: { title: words.goneTitle, blocks: [text(words.goneText), button(words.backButton, '/')] } };
    const email = String(row.email);
    if (row.state === 'left') return { page: { title: words.leftTitle, blocks: [text(say(words.leftText, { email })), button(words.backButton, '/')] } };
    const { lists } = await settingsOf(host);
    // One list joined or left (ADR 0148); a post without `do`, as a mail program's one click is, leaves everything.
    const asked = input.method === 'POST' ? (new URLSearchParams(input.body ?? '').get('do') ?? '') : '';
    const [verb, ...rest] = asked.split(':');
    const list = rest.join(':');
    if (row.state === 'confirmed' && lists.includes(list) && (verb === 'join' || verb === 'leave')) {
      const now = listsOf(row, lists);
      const next = verb === 'join' ? [...new Set([...now, list])] : now.filter((l) => l !== list);
      if (next.length) {
        const kept = await host.collections.update('subscribers', String(row.id), { lists: next.length === lists.length ? '' : next.join('\n') });
        return manage(host, input, { ...row, ...kept }, lists, [], words.changedTitle);
      }
      // The last list left: they leave the newsletter.
    }
    if (input.method === 'GET' && row.state === 'confirmed' && lists.length) return manage(host, input, row, lists, [text(say(words.leaveText, { email }))], words.changedTitle);
    if (input.method === 'POST') {
      // Only the address and the day are kept, so the owner sees who left; the address may no longer be written to.
      await host.collections.update('subscribers', String(row.id), { state: 'left', name: '', visitor: '', consent: '', lists: '', source: '', left: stamp(nowOf(input)), secret: secretOf() });
      await host.mail.forget(email).catch(() => {});
      return { page: { title: words.leftTitle, blocks: [text(say(words.leftText, { email })), button(words.backButton, '/')] } };
    }
    return { page: { title: words.leaveTitle, blocks: [text(say(words.leaveText, { email }))], posts: [{ label: words.leaveButton, values: { s: String(row.id), k: String(row.secret) } }] } };
  },

  /** An entry published (`entry.published`): an issue published for the first time is queued to be sent, unless kept off the e-mail. */
  async published(input: { type?: unknown; slug?: unknown; title?: unknown; now?: number }, host: Host) {
    const type = String(input.type ?? '');
    const slug = String(input.slug ?? '');
    const issue = (await host.entries('issue')).find((e) => e.type === type && e.slug === slug);
    if (!issue || issue.fields.keep === true) return;
    const key = `${type}/${slug}`;
    if ((await host.collections.find('issues', { where: { key }, limit: 1 })).count) return;
    // A time chosen to send it, still to come: it waits for it (ADR 0148).
    const { zone } = await settingsOf(host);
    const due = sendAt(issue.fields.send_at, zone);
    const now = nowOf(input);
    try {
      await host.collections.insert('issues', { key, slug, title: issue.title, state: due && due > now ? 'waiting' : 'sending', list: typeof issue.fields.list === 'string' ? issue.fields.list.trim() : '', due: due ?? 0, note: '', cursor: '', sent: 0, failed: 0, started: due && due > now ? '' : stamp(now), finished: '' });
    } catch {
      // Published twice at once: queued by the other.
    }
  },

  /**
   * Each minute: the next batch of confirmed subscribers gets the issue being
   * sent, the oldest first, one issue at a time. A subscriber who confirms
   * while it is sent gets it too; one who leaves meanwhile does not.
   */
  async send(input: { now?: unknown; at?: unknown }, host: Host) {
    const now = nowOf(input);
    const settings = await settingsOf(host);
    const entries = await host.entries('issue');
    // Issues whose time came (ADR 0148): the time read again, as the owner may have changed it.
    for (const waiting of (await host.collections.find('issues', { where: { state: 'waiting' }, order: 'due', limit: 20 })).rows) {
      const entry = entries.find((e) => `${e.type}/${e.slug}` === waiting.key);
      if (!entry) {
        await host.collections.update('issues', String(waiting.id), { state: 'stopped', finished: stamp(now) });
        continue;
      }
      const due = sendAt(entry.fields.send_at, settings.zone) ?? 0;
      if (due > now) {
        if (due !== Number(waiting.due)) await host.collections.update('issues', String(waiting.id), { due });
        continue;
      }
      await host.collections.update('issues', String(waiting.id), { state: 'sending', started: stamp(now), list: typeof entry.fields.list === 'string' ? entry.fields.list.trim() : String(waiting.list ?? '') });
    }
    const [issue] = (await host.collections.find('issues', { where: { state: 'sending' }, order: 'started', limit: 1 })).rows;
    if (!issue) return;
    const entry: Entry | undefined = entries.find((e) => `${e.type}/${e.slug}` === issue.key);
    // Taken off the site while it was sent: the rest are not sent.
    if (!entry) return void (await host.collections.update('issues', String(issue.id), { state: 'stopped', finished: stamp(now) }));
    // A list the settings no longer name: sent to nobody, and the owner reads why.
    const list = typeof issue.list === 'string' ? issue.list : '';
    if (list && !settings.lists.includes(list)) return void (await host.collections.update('issues', String(issue.id), { state: 'stopped', note: say(wordsFor('en').noList, { list }), finished: stamp(now) }));
    const { rows } = await host.collections.find('subscribers', { where: { state: 'confirmed', ...(issue.cursor ? { id: { gt: issue.cursor } } : {}) }, order: 'id', limit: BATCH });
    let sent = Number(issue.sent) || 0;
    let failed = Number(issue.failed) || 0;
    for (const row of rows) {
      if (!receives(row, list, settings.lists)) continue;
      try {
        // In HTML too, drawn by the program in the site's look (ADR 0148 d5).
        await host.mail.send(String(row.email), 'issue', { entry: String(issue.key), link: entry.address, name: String(row.name ?? ''), unsubscribe: pageOf('leave', row), html: true });
        sent++;
      } catch {
        failed++;
      }
    }
    const done = rows.length < BATCH;
    await host.collections.update('issues', String(issue.id), { cursor: rows.length ? String(rows.at(-1)!.id) : issue.cursor, sent, failed, ...(done ? { state: 'sent', finished: stamp(now) } : {}) });
  },

  /**
   * People brought from another service (ADR 0159), at most 500 at a time:
   * those not known yet wait to be asked. Someone subscribed or waiting stays
   * as they are; one who left is not brought back, and their address is
   * forgotten again.
   */
  async bring(input: { people?: unknown; file?: unknown; at?: unknown; now?: unknown }, host: Host) {
    const site = await host.site();
    const spoken = [site.language, ...site.languages];
    const day = stamp(nowOf(input)).slice(0, 10);
    const file = String(input.file ?? '').trim().slice(0, 120);
    let added = 0;
    for (const person of (Array.isArray(input.people) ? input.people : []) as Record<string, unknown>[]) {
      const email = String(person?.email ?? '').trim().toLowerCase();
      if (!isEmail(email)) continue;
      const kept = await subscriberBy(host, email);
      if (kept) {
        if (kept.state === 'left') await host.mail.forget(email).catch(() => {});
        continue;
      }
      const language = spoken.find((l) => l === person.language || l === String(person.language ?? '').split('-')[0]) ?? site.language;
      const since = String(person.since ?? '').slice(0, 40);
      await host.collections.insert('subscribers', { email, name: String(person.name ?? '').slice(0, 80), state: 'brought', language, visitor: '', source: `${file || 'a list'}, ${day}${since ? ` (there since ${since})` : ''}`, consent: '', joined: stamp(nowOf(input)), confirmed: '', left: '', asked: 0, secret: secretOf() });
      added++;
    }
    return { added };
  },

  /** Each minute, once no issue is being sent: "Keep receiving" to the next people brought. The program lets each be written to once. */
  async ask(input: { now?: unknown; at?: unknown }, host: Host) {
    const { rows } = await host.collections.find('subscribers', { where: { state: 'brought' }, order: 'id', limit: BATCH });
    if (!rows.length || (await host.collections.find('issues', { where: { state: 'sending' }, limit: 0 })).count) return;
    for (const row of rows) {
      try {
        await host.mail.send(String(row.email), 'keep', { link: pageOf('confirm', row), name: String(row.name ?? ''), unsubscribe: pageOf('leave', row) });
      } catch (error) {
        // Already asked, by a run that was stopped before it could say so: they wait like the others. Anything else (no address of the site yet) is tried again.
        if (!(error instanceof Error && error.message.includes('written to once'))) return;
      }
      await host.collections.update('subscribers', String(row.id), { state: 'asked', asked: nowOf(input) });
    }
  },

  /** Every hour: a sign-up not confirmed within the days set is forgotten, with its address. */
  async tick(input: { now?: unknown; at?: unknown }, host: Host) {
    const { days } = await settingsOf(host);
    const { rows } = await host.collections.find('subscribers', { where: { state: 'waiting', asked: { lt: nowOf(input) - days * DAY } }, limit: 200 });
    // Those brought from another service have longer: they did not just ask for it (ADR 0159 d3).
    const asked = await host.collections.find('subscribers', { where: { state: 'asked', asked: { lt: nowOf(input) - ASKED_DAYS * DAY } }, limit: 200 });
    for (const row of [...rows, ...asked.rows]) {
      await host.collections.delete('subscribers', String(row.id));
      await host.mail.forget(String(row.email)).catch(() => {});
    }
  },

  /** A visitor who removed their account (ADR 0064 d6): what was signed up while signed in is forgotten. */
  async forget(input: { id?: unknown }, host: Host) {
    const visitor = String(input.id ?? '');
    if (!visitor) return;
    const { rows } = await host.collections.find('subscribers', { where: { visitor }, limit: 50 });
    for (const row of rows) {
      await host.collections.delete('subscribers', String(row.id));
      await host.mail.forget(String(row.email)).catch(() => {});
    }
  },

  /** Newsletter in My account (`account.section`): subscribed or not, at the member's address or one signed up with while signed in. */
  async mine(input: Asked, host: Host) {
    const words = wordsFor(input.language);
    const rows = await mineOf(host, input.visitor);
    const all = (await settingsOf(host)).lists;
    return {
      rows: rows.map((row) => {
        const email = String(row.email);
        const lists = all.length && row.state === 'confirmed' ? ` ${say(words.listsText, { lists: listsOf(row, all).join(', ') })}` : '';
        const state = (row.state === 'confirmed' ? say(words.stateConfirmed, { email }) : row.state === 'left' ? words.stateLeft : say(words.stateWaiting, { email })) + lists;
        return { title: email, state, progress: null, href: row.state === 'confirmed' ? pageOf('leave', row) : '' };
      }),
      empty: words.none,
    };
  },

  /** What it keeps of a visitor, for "download my data" (ADR 0064 d6). */
  async data(input: Asked, host: Host) {
    const rows = await mineOf(host, input.visitor);
    if (!rows.length) return {};
    const all = (await settingsOf(host)).lists;
    return { newsletter: rows.map((r) => ({ email: r.email, name: r.name, state: r.state, ...(all.length && r.state === 'confirmed' ? { lists: listsOf(r, all) } : {}), language: r.language, consent: r.consent, ...(r.source ? { broughtFrom: r.source } : {}), signedUp: r.joined, confirmed: r.confirmed, left: r.left })) };
  },

  /** The column Sent of the issues' list. */
  async sent(input: { entries?: unknown; language?: unknown }, host: Host) {
    const values: Record<string, string> = {};
    for (const slug of Array.isArray(input.entries) ? input.entries.filter((e): e is string => typeof e === 'string') : []) {
      const [issue] = (await host.collections.find('issues', { where: { slug }, limit: 1 })).rows;
      if (!issue) continue;
      const words = wordsFor(input.language);
      if (issue.state === 'waiting') values[slug] = say(words.waitingUntil, { at: stamp(Number(issue.due)).replace('T', ' ') + ' UTC' });
      else if (issue.state === 'stopped' && issue.note) values[slug] = String(issue.note);
      else values[slug] = issue.state === 'sending' ? `… ${Number(issue.sent) || 0}` : `${Number(issue.sent) || 0}`;
    }
    return { values };
  },

  /** The tab Newsletter of Statistics: subscribers, those who joined and left in the time asked, and the issues sent. */
  async report(input: { range?: unknown; now?: unknown }, host: Host) {
    const now = typeof input.now === 'number' ? input.now : Date.now();
    const days = input.range === 'today' ? 0 : Number(input.range) || 30;
    const since = days === 0 ? new Date(now).toISOString().slice(0, 10) : stamp(now - days * DAY);
    const [confirmed, waiting, brought, joined, left, issues] = await Promise.all([
      host.collections.find('subscribers', { where: { state: 'confirmed' }, limit: 0 }),
      host.collections.find('subscribers', { where: { state: 'waiting' }, limit: 0 }),
      host.collections.find('subscribers', { where: { state: { in: ['brought', 'asked'] } }, limit: 0 }),
      host.collections.find('subscribers', { where: { state: 'confirmed', confirmed: { gte: since } }, limit: 0 }),
      host.collections.find('subscribers', { where: { state: 'left', left: { gte: since } }, limit: 0 }),
      host.collections.find('issues', { order: '-started', limit: 20 }),
    ]);
    // Who receives each list (ADR 0148): read in pages, as a list may be long.
    const all = (await settingsOf(host)).lists;
    const subscribed: Row[] = [];
    for (let offset = 0; all.length && offset < confirmed.count; offset += 500) subscribed.push(...(await host.collections.find('subscribers', { where: { state: 'confirmed' }, order: 'id', limit: 500, offset })).rows);
    return {
      totals: [
        { label: 'Subscribed', value: confirmed.count },
        { label: 'Waiting to confirm', value: waiting.count },
        ...(brought.count ? [{ label: 'Brought from a list, not confirmed yet', value: brought.count }] : []),
        { label: 'Joined in this time', value: joined.count },
        { label: 'Left in this time', value: left.count },
      ],
      chart: null,
      lists: [
        { title: 'Sent to', rows: issues.rows.map((r) => ({ label: String(r.title), value: Number(r.sent) || 0 })) },
        ...(all.length ? [{ title: 'Subscribed, by list', rows: all.map((list) => ({ label: list, value: subscribed.filter((r) => receives(r, list, all)).length })) }] : []),
      ],
    };
  },
};

/**
 * The page where a subscriber chooses their lists (ADR 0148): what they
 * receive, a button to join or leave each list, and one that leaves
 * everything. Without lists, the confirmed page or the page that leaves.
 */
function manage(host: Host, input: Posted, row: Row, lists: string[], first: ReturnType<typeof text>[], title: string) {
  void host;
  const words = wordsFor(input.query?.l);
  if (!lists.length) return { page: { title, blocks: [...first, button(words.backButton, '/')], ...(title === wordsFor(input.query?.l).changedTitle ? { posts: [{ label: words.leaveButton, values: { s: String(row.id), k: String(row.secret) } }] } : {}) } };
  const mine = listsOf(row, lists);
  const values = { s: String(row.id), k: String(row.secret) };
  return {
    page: {
      title,
      blocks: [...first, text(mine.length ? say(words.listsText, { lists: mine.join(', ') }) : words.listsNone), text(words.listsChoose)],
      posts: [
        ...lists.slice(0, 20).map((list) => (mine.includes(list) ? { label: say(words.leaveList, { list }), values: { ...values, do: `leave:${list}` } } : { label: say(words.joinList, { list }), values: { ...values, do: `join:${list}` } })),
        { label: words.leaveAll, values: { ...values, do: 'all' } },
      ],
    },
  };
}

/** A member's rows: signed up while signed in, or at the address of their account. */
async function mineOf(host: Host, visitor: unknown): Promise<Row[]> {
  const id = typeof visitor === 'string' ? visitor : '';
  if (!id) return [];
  const rows = (await host.collections.find('subscribers', { where: { visitor: id }, limit: 10 })).rows;
  const member = await host.members.get(id).catch(() => null);
  const own = member?.email ? await subscriberBy(host, member.email.toLowerCase()) : null;
  if (own && !rows.some((r) => r.id === own.id)) rows.push(own);
  return rows;
}
