/**
 * Bookings (ADR 0114): appointments, free or paid. A service is an entry of
 * a type the owner names when it is turned on (`service`, ADR 0089 d1),
 * which sells: with no price it is free, with one it is paid through the
 * shop. Its trait gives the minutes it lasts, the places at once, the weekly
 * hours, every how many minutes a time starts, how many days ahead it may be
 * booked and how many hours of notice it needs.
 *
 * - The block "Book" on a service's page takes a day and a time. A time that
 *   is free is booked; no time, or one that is not free, is answered with the
 *   free times of that day (or of the next day that has some), each a button
 *   that books it (ADR 0114 d4).
 * - A place is a row whose key is `<service>:<start>:<n>`, unique: the seats
 *   of a time are numbered, and a booking takes the first free one, so two
 *   people never take the last place. A booking cancelled gives its key back.
 * - Free, it is confirmed at once and "Booked" is sent to the address typed
 *   (ADR 0114 d3). Paid, it is held and an order is made for it
 *   (`host.orders.make`, d2); paid, it is confirmed; not paid in time, the
 *   job releases it; refunded, it is cancelled.
 * - "Booked" links to the booking's page, which says when it is and offers to
 *   cancel it with a button that posts, never by opening a link.
 *
 * Times are kept twice: `start` and `end` as the owner reads them, in the
 * time zone of the settings (the calendar draws them so), and `at`, the
 * moment in UTC, for the clock.
 */
type Host = import('@uhlaka/sdk').ExtensionHost;
type Entry = import('@uhlaka/sdk').TraitEntry;
type Row = Record<string, unknown>;

const WORDS = {
  en: {
    nowhere: 'This page is not a service that takes bookings.',
    noHours: 'This service has no hours set yet, so it cannot be booked.',
    backButton: 'Back to the service',
    freeTitle: 'Free times on {day}',
    freeText: 'Choose a time; it is booked for {name} at once.',
    freePaidText: 'Choose a time; it is held for {name}, and you pay for it next.',
    noneText: 'There is no free time on {day}.',
    nextText: 'There is no free time on {day}. The next day with free times is {next}.',
    noneAtAll: 'There is no free time in the next {days} days. Try again later, or ask us.',
    takenText: '{time} on {day} is not free.',
    bookedTitle: 'Booked',
    bookedText: '{service}, {when}. We sent the details to {email}.',
    pageTitle: 'Your booking',
    pageText: '{service}, {when}, for {name}.',
    stateHeld: 'It waits for its payment.',
    stateConfirmed: 'It is confirmed.',
    stateCancelled: 'It is cancelled.',
    cancelButton: 'Cancel the booking',
    cancelLate: 'It can no longer be cancelled here: write to us.',
    cancelledTitle: 'Cancelled',
    cancelledText: 'Your booking of {service}, {when}, is cancelled.',
    goneTitle: 'Not found',
    goneText: 'There is no such booking.',
    paidLate: 'Paid after it was released, and its time was taken: book another time with the buyer, or refund the order.',
    none: 'You have no bookings yet.',
  },
  ro: {
    nowhere: 'Pagina aceasta nu este un serviciu care primește programări.',
    noHours: 'Serviciul acesta nu are încă un program, așa că nu se poate programa.',
    backButton: 'Înapoi la serviciu',
    freeTitle: 'Ore libere pe {day}',
    freeText: 'Alege o oră; se programează imediat pe numele {name}.',
    freePaidText: 'Alege o oră; e ținută pentru {name}, iar apoi o plătești.',
    noneText: 'Nu este nicio oră liberă pe {day}.',
    nextText: 'Nu este nicio oră liberă pe {day}. Următoarea zi cu ore libere este {next}.',
    noneAtAll: 'Nu este nicio oră liberă în următoarele {days} zile. Încearcă mai târziu sau scrie-ne.',
    takenText: '{time} pe {day} nu este liberă.',
    bookedTitle: 'Programare confirmată',
    bookedText: '{service}, {when}. Am trimis detaliile la {email}.',
    pageTitle: 'Programarea ta',
    pageText: '{service}, {when}, pe numele {name}.',
    stateHeld: 'Așteaptă plata.',
    stateConfirmed: 'Este confirmată.',
    stateCancelled: 'Este anulată.',
    cancelButton: 'Anulează programarea',
    cancelLate: 'Nu se mai poate anula de aici: scrie-ne.',
    cancelledTitle: 'Anulată',
    cancelledText: 'Programarea ta la {service}, {when}, este anulată.',
    goneTitle: 'Nu există',
    goneText: 'Nu există o astfel de programare.',
    paidLate: 'Plătită după ce a fost eliberată, iar ora ei a fost luată: stabiliți altă oră cu cumpărătorul sau rambursați comanda.',
    none: 'Nu ai încă nicio programare.',
  },
} as const;
type Words = Record<keyof (typeof WORDS)['en'], string>;

export const wordsFor = (language: unknown): Words => {
  const code = typeof language === 'string' ? language.toLowerCase().split('-')[0] : '';
  return code === 'ro' ? WORDS.ro : WORDS.en;
};
const say = (word: string, values: Record<string, string | number>): string => word.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));
const localeOf = (language: unknown): string => (wordsFor(language) === WORDS.ro ? 'ro-RO' : 'en-GB');

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;
/** At most so many rows are handled by one run of the job; the rest by the next. */
const AT_ONCE = 100;

// Weekly hours.

const DAYS: Record<string, number> = {
  mon: 0, monday: 0, lu: 0, lun: 0, luni: 0,
  tue: 1, tuesday: 1, ma: 1, mar: 1, marti: 1, marți: 1,
  wed: 2, wednesday: 2, mi: 2, mie: 2, miercuri: 2,
  thu: 3, thursday: 3, jo: 3, joi: 3,
  fri: 4, friday: 4, vi: 4, vin: 4, vineri: 4,
  sat: 5, saturday: 5, sa: 5, sâ: 5, sam: 5, sâm: 5, sambata: 5, sâmbătă: 5,
  sun: 6, sunday: 6, du: 6, dum: 6, duminica: 6, duminică: 6,
};

/** Spans of minutes in a day, by the day of the week (0 is Monday). */
export type Week = [number, number][][];

const minutesOf = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/**
 * The weekly hours as the owner writes them: `Mon-Fri 09:00-17:00; Sat
 * 10:00-13:00`, in English or Romanian day names, several spans a day with
 * commas (`Mon 09:00-12:00, 14:00-18:00`). What it cannot read is said.
 */
export function parseHours(text: unknown): { week: Week; problems: string[] } {
  const week: Week = Array.from({ length: 7 }, () => []);
  const problems: string[] = [];
  for (const raw of String(text ?? '').split(/[;\n]+/)) {
    const part = raw.trim();
    if (!part) continue;
    const at = part.search(/\d/);
    const daysText = (at < 0 ? part : part.slice(0, at)).trim().toLowerCase();
    const spansText = at < 0 ? '' : part.slice(at);
    const days = new Set<number>();
    for (const one of daysText.split(/[,\s]+/).filter(Boolean)) {
      const [from, to] = one.split(/[-–]/).map((d) => DAYS[d.replace(/\.$/, '')]);
      if (from === undefined || (one.includes('-') || one.includes('–') ? to === undefined : false)) {
        problems.push(`"${one}" is not a day`);
        continue;
      }
      const last = to ?? from;
      for (let d = from; ; d = (d + 1) % 7) {
        days.add(d);
        if (d === last) break;
      }
    }
    const spans: [number, number][] = [];
    for (const span of spansText.split(',').map((s) => s.trim()).filter(Boolean)) {
      const found = /^([01]?\d|2[0-3]):([0-5]\d)\s*[-–]\s*([01]?\d|2[0-4]):([0-5]\d)$/.exec(span);
      const from = found ? minutesOf(`${found[1]}:${found[2]}`) : NaN;
      const to = found ? minutesOf(`${found[3]}:${found[4]}`) : NaN;
      if (!found || !(to > from) || to > 24 * 60) problems.push(`"${span}" is not hours such as 09:00-17:00`);
      else spans.push([from, to]);
    }
    if (!days.size || !spans.length) {
      if (!problems.length) problems.push(`"${part}" names no day or no hours`);
      continue;
    }
    for (const d of days) week[d]!.push(...spans);
  }
  for (const day of week) day.sort((a, b) => a[0] - b[0]);
  return { week, problems };
}

// Time zones.

/** How far a zone is ahead of UTC at a moment, in milliseconds. */
function offsetAt(at: number, zone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day), Number(parts.hour), Number(parts.minute), Number(parts.second)) - Math.floor(at / 1000) * 1000;
}

/** The moment a day and time of a zone is: `2026-12-12`, 600 minutes, `Europe/Bucharest`. */
export function momentOf(day: string, minutes: number, zone: string): number {
  const [y, m, d] = day.split('-').map(Number);
  const wall = Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) + minutes * MINUTE;
  let at = wall - offsetAt(wall, zone);
  // Once more, for a day the clocks change.
  at = wall - offsetAt(at, zone);
  return at;
}

/** A moment as the zone reads it: `2026-12-12T10:00`. */
export function wallOf(at: number, zone: string): string {
  return new Date(at + offsetAt(at, zone)).toISOString().slice(0, 16);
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

const dayAfter = (day: string, n = 1): string => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** 0 is Monday. */
const weekdayOf = (day: string): number => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
const hhmm = (minutes: number): string => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** A day as a visitor reads it: `Saturday 12 December`. */
const dayText = (day: string, language: unknown): string =>
  new Intl.DateTimeFormat(localeOf(language), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(Date.parse(`${day}T00:00:00Z`));
/** A booking's time as a visitor reads it: `Saturday 12 December, 10:00`. */
const whenText = (start: unknown, language: unknown): string => {
  const s = String(start ?? '');
  return s.length >= 16 ? `${dayText(s.slice(0, 10), language)}, ${s.slice(11, 16)}` : s;
};

// Settings and services.

interface Settings {
  zone: string;
  closed: Set<string>;
  hold: number;
  cancel: boolean;
  cancelHours: number;
  remind: boolean;
  remindHours: number;
}

const bounded = (value: unknown, fallback: number, min: number, max: number): number => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) ? Math.min(Math.max(Math.floor(n), min), max) : fallback;
};

async function settingsOf(host: Host): Promise<Settings> {
  const [row] = await host.collections.list('settings');
  return {
    zone: isZone(row?.zone) ? (row!.zone as string) : 'Europe/Bucharest',
    closed: new Set(String(row?.closed ?? '').match(/\d{4}-\d{2}-\d{2}/g) ?? []),
    hold: bounded(row?.hold_minutes, 30, 5, 24 * 60),
    cancel: row?.cancel !== false,
    cancelHours: bounded(row?.cancel_hours, 24, 0, 24 * 30),
    remind: row?.remind !== false,
    remindHours: bounded(row?.remind_hours, 24, 1, 24 * 7),
  };
}

/** What a service's trait says, each with its default. */
export interface Service {
  entry: Entry;
  minutes: number;
  places: number;
  every: number;
  ahead: number;
  notice: number;
  week: Week;
  /** Paid through the shop. */
  paid: boolean;
}

export function serviceOf(entry: Entry): Service {
  const f = entry.fields;
  const minutes = bounded(f.minutes, 60, 5, 24 * 60);
  return {
    entry,
    minutes,
    places: bounded(f.places, 1, 1, 500),
    every: bounded(f.every, minutes, 5, 24 * 60),
    ahead: bounded(f.ahead, 30, 1, 366),
    notice: bounded(f.notice, 2, 0, 24 * 30),
    week: parseHours(f.hours).week,
    paid: typeof entry.price === 'number' && entry.price > 0,
  };
}

const bare = (address: string): string => address.replace(/\/+$/, '') || '/';
/** The service a page is: by its address, else by its last part (a page in another language has another address). */
function entryAt(page: unknown, entries: Entry[]): Entry | undefined {
  if (typeof page !== 'string' || !page.startsWith('/')) return undefined;
  const at = bare(page);
  const last = at.split('/').pop() ?? '';
  return entries.find((e) => bare(e.address) === at) ?? entries.find((e) => e.slug === last);
}

// Free times.

/** The places taken at each start of a service on a day (`10:00` → 2), by bookings not cancelled. */
async function takenOn(host: Host, service: Service, day: string): Promise<Map<string, number>> {
  const { rows } = await host.collections.find('bookings', { where: { service: service.entry.slug, start: { gte: `${day}T00:00`, lte: `${day}T23:59` }, state: { ne: 'cancelled' } }, limit: 500 });
  const taken = new Map<string, number>();
  for (const row of rows) {
    const time = String(row.start).slice(11, 16);
    taken.set(time, (taken.get(time) ?? 0) + 1);
  }
  return taken;
}

/** The times of a day that may still be booked, in order, by minutes from midnight. */
export async function freeTimes(host: Host, service: Service, settings: Settings, day: string, now: number): Promise<number[]> {
  if (settings.closed.has(day)) return [];
  const today = wallOf(now, settings.zone).slice(0, 10);
  if (day < today || day > dayAfter(today, service.ahead)) return [];
  const taken = await takenOn(host, service, day);
  const out: number[] = [];
  for (const [from, to] of service.week[weekdayOf(day)] ?? []) {
    for (let t = from; t + service.minutes <= to; t += service.every) {
      if (momentOf(day, t, settings.zone) < now + service.notice * HOUR) continue;
      if ((taken.get(hhmm(t)) ?? 0) >= service.places) continue;
      if (!out.includes(t)) out.push(t);
    }
  }
  return out.sort((a, b) => a - b);
}

/**
 * Takes the first free seat of a time: a row with the key `<service>:<start>:<n>`,
 * unique, so that two people booking at once never both take the last one.
 * Null when every seat is taken.
 */
async function takeSeat(host: Host, service: Service, start: string, row: Row): Promise<Row | null> {
  for (let n = 1; n <= service.places; n++) {
    const key = `${service.entry.slug}:${start}:${n}`;
    try {
      return await host.collections.insert('bookings', { ...row, key });
    } catch {
      // A booking the owner cancelled in the calendar still holds its key: given back, and tried again.
      const [held] = (await host.collections.find('bookings', { where: { key }, limit: 1 })).rows;
      if (held?.state !== 'cancelled') continue;
      await host.collections.update('bookings', String(held.id), freed(held));
      try {
        return await host.collections.insert('bookings', { ...row, key });
      } catch {
        // Taken meanwhile: the next seat.
      }
    }
  }
  return null;
}

/** A booking cancelled gives its seat back: its key no longer names it. */
const freed = (row: Row): Row => ({ state: 'cancelled', key: `${String(row.key)}:x:${String(row.id)}` });

const secretOf = (): string => {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** The booking's page: what "Booked" and the reminder link to. */
const pageOf = (row: Row, language?: string): string => `/_/x/bookings/cancel?b=${encodeURIComponent(String(row.id))}&s=${encodeURIComponent(String(row.secret))}${language ? `&l=${encodeURIComponent(language)}` : ''}`;

/** A message to whoever booked; one that cannot be sent (no mail set up yet) does not undo the booking. */
async function tell(host: Host, row: Row, message: 'booked' | 'cancelled' | 'reminder', link: string): Promise<void> {
  try {
    await host.mail.send(String(row.email), message, { link, name: String(row.name ?? '') });
  } catch {
    // Not sent, and not tried again: the booking stands.
  }
}

const text = (body: string) => ({ type: 'text', content: { body: [{ type: 'paragraph', children: [{ text: body }] }] } });
const button = (label: string, href: string) => ({ type: 'buttons', content: { items: [{ action: { label, href } }] } });

interface Posted {
  method?: string;
  visitor?: { id: string } | null;
  page?: unknown;
  query?: Record<string, string>;
  body?: string;
  fields?: Record<string, unknown>;
}

interface Asked {
  visitor?: unknown;
  language?: unknown;
}

export const actions = {
  /**
   * The block "Book", posted from a service's page: a time that is free is
   * booked (confirmed, or held and sent to pay); otherwise the free times of
   * the day, each a button that posts the block again with that time.
   */
  async book(input: Posted & { now?: number }, host: Host): Promise<unknown> {
    const language = input.query?.l;
    const words = wordsFor(language);
    const entry = entryAt(input.page, await host.entries('service'));
    if (!entry) return { page: { title: words.nowhere, blocks: [text(words.nowhere), button(words.backButton, '/')] } };
    const service = serviceOf(entry);
    if (!service.week.some((d) => d.length)) return { page: { title: entry.title, blocks: [text(words.noHours), button(words.backButton, entry.address)] } };
    const settings = await settingsOf(host);
    const now = typeof input.now === 'number' ? input.now : Date.now();
    const f = input.fields ?? {};
    const name = String(f.name ?? '').trim();
    const email = String(f.email ?? '').trim().toLowerCase();
    const phone = String(f.phone ?? '').trim();
    let day = typeof f.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f.date) ? f.date : wallOf(now, settings.zone).slice(0, 10);
    const time = typeof f.time === 'string' && /^\d{2}:\d{2}$/.test(f.time) ? f.time : '';
    let free = await freeTimes(host, service, settings, day, now);

    if (!time || !free.includes(minutesOf(time))) {
      // The free times of the day asked, or of the next day that has some.
      const notes: string[] = [];
      if (time) notes.push(say(words.takenText, { time, day: dayText(day, language) }));
      if (!free.length) {
        const asked = day;
        const today = wallOf(now, settings.zone).slice(0, 10);
        let next = '';
        for (let d = asked < today ? today : dayAfter(asked); d <= dayAfter(today, service.ahead); d = dayAfter(d)) {
          if ((await freeTimes(host, service, settings, d, now)).length) {
            next = d;
            break;
          }
        }
        if (!next) return { page: { title: entry.title, blocks: [...notes.map(text), text(say(words.noneAtAll, { days: service.ahead })), button(words.backButton, entry.address)] } };
        notes.push(say(words.nextText, { day: dayText(asked, language), next: dayText(next, language) }));
        day = next;
        free = await freeTimes(host, service, settings, day, now);
      }
      notes.push(say(service.paid ? words.freePaidText : words.freeText, { name }));
      const values = { block: 'book', back: entry.address, date: day, name, email, phone };
      return {
        page: {
          title: say(words.freeTitle, { day: dayText(day, language) }),
          blocks: notes.map(text),
          posts: free.slice(0, 24).map((t) => ({ label: hhmm(t), values: { ...values, time: hhmm(t) } })),
        },
      };
    }

    const minutes = minutesOf(time);
    const at = momentOf(day, minutes, settings.zone);
    const start = `${day}T${time}`;
    const end = wallOf(at + service.minutes * MINUTE, settings.zone);
    const row: Row = {
      label: `${entry.title} · ${name}`,
      start,
      end,
      at,
      service: entry.slug,
      title: entry.title,
      name,
      email,
      phone,
      visitor: input.visitor?.id ?? '',
      state: service.paid ? 'held' : 'confirmed',
      order: '',
      held: service.paid ? now + settings.hold * MINUTE : 0,
      secret: secretOf(),
      // Booked within the reminder's hours, it is told now and not reminded.
      reminded: at - now <= settings.remindHours * HOUR,
      note: '',
      made: wallOf(now, settings.zone),
    };
    const taken = await takeSeat(host, service, start, row);
    // Taken meanwhile: the free times that are left.
    if (!taken) return actions.book({ ...input, fields: { ...f, time: '' } }, host);
    const when = whenText(start, language);
    if (!service.paid) {
      await tell(host, taken, 'booked', pageOf(taken, language));
      return { page: { title: words.bookedTitle, blocks: [text(say(words.bookedText, { service: entry.title, when, email })), button(words.backButton, entry.address)] } };
    }
    // Paid: an order of the service, with its time under its name, waiting for the buyer to pay (ADR 0114 d2).
    const made = await host.orders.make({ product: `${entry.type}/${entry.slug}`, detail: when, name, email, phone, ...(input.visitor?.id ? { visitor: input.visitor.id } : {}), ...(language ? { language } : {}) });
    await host.collections.update('bookings', String(taken.id), { order: String(made.id) });
    let to = made.link;
    try {
      const u = new URL(made.link);
      to = `${u.pathname}${u.search}`;
    } catch {
      // Already an address of the site.
    }
    return { status: 303, headers: { location: to } };
  },

  /**
   * The booking's page (GET): when it is, and a button that cancels it while
   * it may be (POST). Found by its id and its secret, never by either alone.
   */
  async cancel(input: Posted & { now?: number }, host: Host) {
    const posted = input.method === 'POST' ? new URLSearchParams(input.body ?? '') : null;
    const id = posted?.get('b') ?? input.query?.b ?? '';
    const secret = posted?.get('s') ?? input.query?.s ?? '';
    const language = input.query?.l;
    const words = wordsFor(language);
    const row = id ? await host.collections.read('bookings', id) : null;
    if (!row || !secret || row.secret !== secret) return { page: { title: words.goneTitle, blocks: [text(words.goneText), button(words.backButton, '/')] } };
    const settings = await settingsOf(host);
    const now = typeof input.now === 'number' ? input.now : Date.now();
    const service = (await host.entries('service').catch(() => [] as Entry[])).find((e) => e.slug === row.service);
    const back = service?.address ?? '/';
    const when = whenText(row.start, language);
    // A visitor cancels a free booking themselves, up to the hours set; a paid one is the owner's, by a refund.
    const may = row.state === 'confirmed' && !row.order && settings.cancel && Number(row.at) - now >= settings.cancelHours * HOUR;
    if (posted && may) {
      await host.collections.update('bookings', String(row.id), freed(row));
      await tell(host, row, 'cancelled', back);
      return { page: { title: words.cancelledTitle, blocks: [text(say(words.cancelledText, { service: String(row.title), when })), button(words.backButton, back)] } };
    }
    const state = row.state === 'held' ? words.stateHeld : row.state === 'cancelled' ? words.stateCancelled : words.stateConfirmed;
    const blocks: Row[] = [text(say(words.pageText, { service: String(row.title), when, name: String(row.name) })), text(state)];
    if (row.state === 'confirmed' && !may) blocks.push(text(words.cancelLate));
    blocks.push(button(words.backButton, back));
    return { page: { title: words.pageTitle, blocks, ...(may ? { posts: [{ label: words.cancelButton, values: { b: String(row.id), s: secret } }] } : {}) } };
  },

  /**
   * An order paid: the booking it holds is confirmed. One released before
   * it was paid takes its time again when it is still free; otherwise the
   * owner reads why on the order.
   */
  async paid(input: { id?: unknown }, host: Host) {
    const id = String(input.id ?? '');
    if (!id) return;
    const { rows } = await host.collections.find('bookings', { where: { order: id }, limit: 10 });
    for (const row of rows) {
      if (row.state === 'confirmed') continue;
      if (row.state === 'held') {
        await host.collections.update('bookings', String(row.id), { state: 'confirmed', held: 0 });
        await tell(host, row, 'booked', pageOf(row));
        continue;
      }
      const entry = (await host.entries('service')).find((e) => e.slug === row.service);
      const { id: _id, key: _key, ...kept } = row;
      const seat = entry ? await takeSeat(host, serviceOf(entry), String(row.start), { ...kept, state: 'confirmed', held: 0, note: '' }) : null;
      if (!seat) {
        await host.collections.update('bookings', String(row.id), { note: wordsFor('en').paidLate });
        continue;
      }
      // The new row holds the seat; the released one is left out of the way.
      await host.collections.delete('bookings', String(row.id));
      await tell(host, seat, 'booked', pageOf(seat));
    }
  },

  /** An order refunded: its booking is cancelled, its seat given back. */
  async refunded(input: { id?: unknown }, host: Host) {
    const id = String(input.id ?? '');
    if (!id) return;
    const { rows } = await host.collections.find('bookings', { where: { order: id, state: { ne: 'cancelled' } }, limit: 10 });
    const services = await host.entries('service').catch(() => [] as Entry[]);
    for (const row of rows) {
      await host.collections.update('bookings', String(row.id), freed(row));
      await tell(host, row, 'cancelled', services.find((e) => e.slug === row.service)?.address ?? '/');
    }
  },

  /** Every five minutes: a booking held longer than its payment may wait is released; a reminder before one that is soon. */
  async tick(input: { now?: unknown; at?: unknown }, host: Host) {
    const now = typeof input.now === 'number' ? input.now : typeof input.at === 'string' && !Number.isNaN(Date.parse(input.at)) ? Date.parse(input.at) : Date.now();
    const settings = await settingsOf(host);
    const late = await host.collections.find('bookings', { where: { state: 'held', held: { lte: now } }, order: 'held', limit: AT_ONCE });
    for (const row of late.rows) await host.collections.update('bookings', String(row.id), freed(row));
    if (!settings.remind) return;
    const soon = await host.collections.find('bookings', { where: { state: 'confirmed', reminded: false, at: { gt: now, lte: now + settings.remindHours * HOUR } }, order: 'at', limit: AT_ONCE });
    for (const row of soon.rows) {
      await host.collections.update('bookings', String(row.id), { reminded: true });
      await tell(host, row, 'reminder', pageOf(row));
    }
  },

  /** A visitor who removed their account (ADR 0064 d6): nothing of theirs is kept, nor their address. */
  async forget(input: { id?: unknown }, host: Host) {
    const visitor = String(input.id ?? '');
    if (!visitor) return;
    const addresses = new Set<string>();
    for (;;) {
      const { rows } = await host.collections.find('bookings', { where: { visitor }, limit: 500 });
      if (!rows.length) break;
      for (const row of rows) {
        addresses.add(String(row.email));
        await host.collections.delete('bookings', String(row.id));
      }
    }
    for (const address of addresses) if (address.includes('@')) await host.mail.forget(address).catch(() => {});
  },

  /** Bookings in My account (`account.section`, ADR 0089 d6) and the block "Bookings of this visitor": those to come first. */
  async mine(input: Asked, host: Host) {
    const words = wordsFor(input.language);
    const visitor = typeof input.visitor === 'string' ? input.visitor : '';
    if (!visitor) return { rows: [], empty: words.none };
    const { rows } = await host.collections.find('bookings', { where: { visitor }, order: '-at', limit: 50 });
    const services = await host.entries('service');
    const state = (row: Row) => (row.state === 'held' ? words.stateHeld : row.state === 'cancelled' ? words.stateCancelled : words.stateConfirmed);
    return {
      rows: rows.map((row) => ({ title: `${String(row.title)}, ${whenText(row.start, input.language)}`, state: state(row), progress: null, href: services.find((e) => e.slug === row.service)?.address ?? '' })),
      empty: words.none,
    };
  },

  /** The column Booked of the services' list: bookings to come, not cancelled. */
  async booked(input: { entries?: unknown; now?: unknown }, host: Host) {
    const now = typeof input.now === 'number' ? input.now : Date.now();
    const values: Record<string, number> = {};
    for (const service of Array.isArray(input.entries) ? input.entries.filter((e): e is string => typeof e === 'string') : []) {
      values[service] = (await host.collections.find('bookings', { where: { service, state: { ne: 'cancelled' }, at: { gte: now } }, limit: 1 })).count;
    }
    return { values };
  },

  /** What it keeps of a visitor, for "download my data" (ADR 0064 d6). */
  async data(input: Asked, host: Host) {
    const visitor = typeof input.visitor === 'string' ? input.visitor : '';
    if (!visitor) return {};
    const { rows } = await host.collections.find('bookings', { where: { visitor }, limit: 500 });
    return { bookings: rows.map((r) => ({ service: r.title, starts: r.start, ends: r.end, name: r.name, email: r.email, phone: r.phone, state: r.state, order: r.order })) };
  },

  /** The tab Bookings of Statistics: those to come, and those made and cancelled in the time asked, by service. */
  async report(input: { range?: unknown; now?: unknown }, host: Host) {
    const now = typeof input.now === 'number' ? input.now : Date.now();
    const days = input.range === 'today' ? 0 : Number(input.range) || 30;
    const since = days === 0 ? new Date(now).toISOString().slice(0, 10) : new Date(now - days * DAY).toISOString().slice(0, 16);
    const [coming, made, cancelled] = await Promise.all([
      host.collections.find('bookings', { where: { state: { ne: 'cancelled' }, at: { gte: now } }, limit: 500 }),
      host.collections.find('bookings', { where: { made: { gte: since } }, limit: 500 }),
      host.collections.find('bookings', { where: { state: 'cancelled', made: { gte: since } }, limit: 500 }),
    ]);
    const count = (rows: Row[]) => {
      const by = new Map<string, number>();
      for (const row of rows) by.set(String(row.title), (by.get(String(row.title)) ?? 0) + 1);
      return [...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 20).map(([label, value]) => ({ label, value }));
    };
    return {
      totals: [
        { label: 'Coming', value: coming.count },
        { label: 'Booked in this time', value: made.count },
        { label: 'Cancelled in this time', value: cancelled.count },
      ],
      chart: null,
      lists: [
        { title: 'Coming by service', rows: count(coming.rows) },
        { title: 'Booked by service', rows: count(made.rows) },
      ],
    };
  },
};
