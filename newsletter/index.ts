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
/** "Confirm" is sent again to an address that signs up again only after so long. */
const AGAIN = 10 * MINUTE;
/** The words the visitor agreed to, kept with their sign-up. */
const CONSENT = "Send me this site's newsletter by e-mail. I can leave at any time, with the link in each message.";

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
    const row: Row = kept
      ? await host.collections.update('subscribers', String(kept.id), { state: 'waiting', name: name || String(kept.name ?? ''), language, consent, joined: stamp(now), asked: now, left: '', secret: kept.state === 'left' ? secretOf() : kept.secret, visitor: input.visitor?.id ?? kept.visitor ?? '' })
      : await host.collections.insert('subscribers', { email, name, state: 'waiting', language, visitor: input.visitor?.id ?? '', consent, joined: stamp(now), confirmed: '', left: '', asked: now, secret: secretOf() });
    await askToConfirm(host, row);
    return answer;
  },

  /** The page "Confirm" links to (GET), with one button that confirms (POST): a link opened changes nothing. */
  async confirm(input: Posted, host: Host) {
    const words = wordsFor(input.query?.l);
    const row = await named(host, input);
    if (!row || row.state === 'left') return { page: { title: words.goneTitle, blocks: [text(words.goneText), button(words.backButton, '/')] } };
    const email = String(row.email);
    if (row.state === 'confirmed') return { page: { title: words.confirmedTitle, blocks: [text(say(words.confirmedText, { email })), button(words.backButton, '/')] } };
    if (input.method === 'POST') {
      await host.collections.update('subscribers', String(row.id), { state: 'confirmed', confirmed: stamp(nowOf(input)) });
      return { page: { title: words.confirmedTitle, blocks: [text(say(words.confirmedText, { email })), button(words.backButton, '/')] } };
    }
    return { page: { title: words.confirmTitle, blocks: [text(say(words.confirmText, { email }))], posts: [{ label: words.confirmButton, values: { s: String(row.id), k: String(row.secret) } }] } };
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
    if (input.method === 'POST') {
      // Only the address and the day are kept, so the owner sees who left; the address may no longer be written to.
      await host.collections.update('subscribers', String(row.id), { state: 'left', name: '', visitor: '', consent: '', left: stamp(nowOf(input)), secret: secretOf() });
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
    try {
      await host.collections.insert('issues', { key, slug, title: issue.title, state: 'sending', cursor: '', sent: 0, failed: 0, started: stamp(nowOf(input)), finished: '' });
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
    const [issue] = (await host.collections.find('issues', { where: { state: 'sending' }, order: 'started', limit: 1 })).rows;
    if (!issue) return;
    const entry: Entry | undefined = (await host.entries('issue')).find((e) => `${e.type}/${e.slug}` === issue.key);
    // Taken off the site while it was sent: the rest are not sent.
    if (!entry) return void (await host.collections.update('issues', String(issue.id), { state: 'stopped', finished: stamp(nowOf(input)) }));
    const { rows } = await host.collections.find('subscribers', { where: { state: 'confirmed', ...(issue.cursor ? { id: { gt: issue.cursor } } : {}) }, order: 'id', limit: BATCH });
    let sent = Number(issue.sent) || 0;
    let failed = Number(issue.failed) || 0;
    for (const row of rows) {
      try {
        await host.mail.send(String(row.email), 'issue', { entry: String(issue.key), link: entry.address, name: String(row.name ?? ''), unsubscribe: pageOf('leave', row) });
        sent++;
      } catch {
        failed++;
      }
    }
    const done = rows.length < BATCH;
    await host.collections.update('issues', String(issue.id), { cursor: rows.length ? String(rows.at(-1)!.id) : issue.cursor, sent, failed, ...(done ? { state: 'sent', finished: stamp(nowOf(input)) } : {}) });
  },

  /** Every hour: a sign-up not confirmed within the days set is forgotten, with its address. */
  async tick(input: { now?: unknown; at?: unknown }, host: Host) {
    const [settings] = await host.collections.list('settings');
    const days = Math.min(Math.max(Math.floor(Number(settings?.waiting_days) || 7), 1), 90);
    const { rows } = await host.collections.find('subscribers', { where: { state: 'waiting', asked: { lt: nowOf(input) - days * DAY } }, limit: 200 });
    for (const row of rows) {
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
    return {
      rows: rows.map((row) => {
        const email = String(row.email);
        const state = row.state === 'confirmed' ? say(words.stateConfirmed, { email }) : row.state === 'waiting' ? say(words.stateWaiting, { email }) : words.stateLeft;
        return { title: email, state, progress: null, href: row.state === 'confirmed' ? pageOf('leave', row) : '' };
      }),
      empty: words.none,
    };
  },

  /** What it keeps of a visitor, for "download my data" (ADR 0064 d6). */
  async data(input: Asked, host: Host) {
    const rows = await mineOf(host, input.visitor);
    if (!rows.length) return {};
    return { newsletter: rows.map((r) => ({ email: r.email, name: r.name, state: r.state, language: r.language, consent: r.consent, signedUp: r.joined, confirmed: r.confirmed, left: r.left })) };
  },

  /** The column Sent of the issues' list. */
  async sent(input: { entries?: unknown }, host: Host) {
    const values: Record<string, string> = {};
    for (const slug of Array.isArray(input.entries) ? input.entries.filter((e): e is string => typeof e === 'string') : []) {
      const [issue] = (await host.collections.find('issues', { where: { slug }, limit: 1 })).rows;
      if (issue) values[slug] = issue.state === 'sending' ? `… ${Number(issue.sent) || 0}` : `${Number(issue.sent) || 0}`;
    }
    return { values };
  },

  /** The tab Newsletter of Statistics: subscribers, those who joined and left in the time asked, and the issues sent. */
  async report(input: { range?: unknown; now?: unknown }, host: Host) {
    const now = typeof input.now === 'number' ? input.now : Date.now();
    const days = input.range === 'today' ? 0 : Number(input.range) || 30;
    const since = days === 0 ? new Date(now).toISOString().slice(0, 10) : stamp(now - days * DAY);
    const [confirmed, waiting, joined, left, issues] = await Promise.all([
      host.collections.find('subscribers', { where: { state: 'confirmed' }, limit: 0 }),
      host.collections.find('subscribers', { where: { state: 'waiting' }, limit: 0 }),
      host.collections.find('subscribers', { where: { state: 'confirmed', confirmed: { gte: since } }, limit: 0 }),
      host.collections.find('subscribers', { where: { state: 'left', left: { gte: since } }, limit: 0 }),
      host.collections.find('issues', { order: '-started', limit: 20 }),
    ]);
    return {
      totals: [
        { label: 'Subscribed', value: confirmed.count },
        { label: 'Waiting to confirm', value: waiting.count },
        { label: 'Joined in this time', value: joined.count },
        { label: 'Left in this time', value: left.count },
      ],
      chart: null,
      lists: [{ title: 'Sent to', rows: issues.rows.map((r) => ({ label: String(r.title), value: Number(r.sent) || 0 })) }],
    };
  },
};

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
