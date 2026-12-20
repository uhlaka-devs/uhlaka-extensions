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
 *
 * Since 1.1.0 (ADR 0148):
 *
 * - A service may be **booked by the night** (a room): the block asks for the
 *   day of arriving and of leaving, each night is a row of `nights` whose key
 *   `<service>:<who>:<night>:<n>` is unique, all taken or none, and the order
 *   counts the nights (`host.orders.make({ quantity })`).
 * - A service may name **people or rooms**, one a line: each is its own
 *   calendar, the visitor may choose one (the block's choice drawn from the
 *   service, ADR 0148 d4), and otherwise the first free one is taken. The
 *   calendar in the Shop shows one person's bookings, or everyone's.
 * - A **coupon** typed in the block (where the service takes them) is given to
 *   the order, which checks it.
 * - The owner's **calendar feed** (iCal): an address with a secret, written in
 *   Settings → Bookings by the clock, which a calendar app reads.
 * - A visitor **cancels a paid booking** on its page within the owner's hours,
 *   when the owner allows it and the way that paid gives money back by
 *   itself: the whole order is given back (`host.orders.refund`).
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
    stayTitle: 'Your stay',
    stayDays: 'Choose the day you arrive and the day you leave; you leave at least a day after you arrive.',
    stayLong: 'A stay is at most {nights} nights here.',
    stayFar: 'A stay can be booked up to {days} days ahead.',
    staySoon: 'That day can no longer be booked.',
    stayClosed: 'We are closed on {day}.',
    stayTaken: 'There is no free place from {from} to {until}.',
    stayOthers: 'Free stays of {nights} nights start on these days:',
    stayNone: 'There is no free stay of {nights} nights in the next {days} days. Try fewer nights, or ask us.',
    stayWhen: 'arrive {from}, leave {until} ({nights} nights)',
    stayWhenOne: 'arrive {from}, leave {until} (1 night)',
    stayButton: '{from} to {until}',
    with: 'with {who}',
    couponBad: 'The coupon could not be used: {why}. Book again without it, or with another.',
    cancelPaidButton: 'Cancel it and get the money back',
    cancelledPaidText: 'Your booking of {service}, {when}, is cancelled. The money goes back the way you paid.',
    refundFailed: 'It could not be cancelled here, because the payment cannot be given back by itself: write to us.',
    textBooked: '{site}: {service}, {when}, is booked. {link}',
    textReminder: '{site}: a reminder of {service}, {when}. {link}',
    textCancelled: '{site}: {service}, {when}, is cancelled.',
    textOwner: '{site}: a new booking: {service}, {when}, {name}, {phone}.',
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
    stayTitle: 'Șederea ta',
    stayDays: 'Alege ziua sosirii și ziua plecării; pleci la cel puțin o zi după ce sosești.',
    stayLong: 'O ședere are aici cel mult {nights} nopți.',
    stayFar: 'O ședere se poate rezerva cu cel mult {days} zile înainte.',
    staySoon: 'Ziua aceasta nu mai poate fi rezervată.',
    stayClosed: 'Suntem închiși pe {day}.',
    stayTaken: 'Nu este niciun loc liber de pe {from} până pe {until}.',
    stayOthers: 'Șederi libere de {nights} nopți încep în aceste zile:',
    stayNone: 'Nu este nicio ședere liberă de {nights} nopți în următoarele {days} zile. Încearcă mai puține nopți sau scrie-ne.',
    stayWhen: 'sosire {from}, plecare {until} ({nights} nopți)',
    stayWhenOne: 'sosire {from}, plecare {until} (o noapte)',
    stayButton: '{from} – {until}',
    with: 'cu {who}',
    couponBad: 'Cuponul nu a putut fi folosit: {why}. Rezervă din nou fără el sau cu altul.',
    cancelPaidButton: 'Anulează și primește banii înapoi',
    cancelledPaidText: 'Programarea ta la {service}, {when}, este anulată. Banii se întorc pe calea pe care ai plătit.',
    refundFailed: 'Nu se poate anula de aici, pentru că plata nu se poate întoarce de la sine: scrie-ne.',
    textBooked: '{site}: {service}, {when}, este rezervat. {link}',
    textReminder: '{site}: îți amintim de {service}, {when}. {link}',
    textCancelled: '{site}: {service}, {when}, este anulat.',
    textOwner: '{site}: o rezervare nouă: {service}, {when}, {name}, {phone}.',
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
/** A booking's time as a visitor reads it: `Saturday 12 December, 10:00`, or a stay's days, and with whom. */
const whenText = (start: unknown, language: unknown, row?: Row): string => {
  const s = String(start ?? '');
  const nights = Number(row?.nights) || 0;
  const words = wordsFor(language);
  const who = row && typeof row.who === 'string' && row.who ? ` (${say(words.with, { who: row.who })})` : '';
  if (nights > 0) return `${stayText(s.slice(0, 10), String(row?.end ?? '').slice(0, 10), nights, language)}${who}`;
  return s.length >= 16 ? `${dayText(s.slice(0, 10), language)}, ${s.slice(11, 16)}${who}` : s;
};
/** A stay as a visitor reads it: `arrive Saturday 19 December, leave Tuesday 22 December (3 nights)`. */
const stayText = (from: string, until: string, nights: number, language: unknown): string =>
  say(nights === 1 ? wordsFor(language).stayWhenOne : wordsFor(language).stayWhen, { from: dayText(from, language), until: dayText(until, language), nights });

// Settings and services.

interface Settings {
  zone: string;
  closed: Set<string>;
  hold: number;
  cancel: boolean;
  cancelHours: number;
  /** A visitor may cancel a paid booking, given back by the way that paid (ADR 0148 d3). */
  cancelPaid: boolean;
  remind: boolean;
  remindHours: number;
  /** Text messages (ADR 0153 d2), each off until the owner turns it on: to a visitor who ticked the box, and to the owner. */
  textBooked: boolean;
  textReminder: boolean;
  textCancelled: boolean;
  textOwner: boolean;
  /** The calendar feed's address, with its secret (ADR 0148); '' until the clock makes one. */
  feed: string;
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
    cancelPaid: row?.cancel_paid === true,
    remind: row?.remind !== false,
    remindHours: bounded(row?.remind_hours, 24, 1, 24 * 7),
    textBooked: row?.text_booked === true,
    textReminder: row?.text_reminder === true,
    textCancelled: row?.text_cancelled === true,
    textOwner: row?.text_owner === true,
    feed: typeof row?.feed === 'string' ? row.feed.trim() : '',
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
  /** Booked by the time (appointments) or by the night (a room, ADR 0148). */
  by: 'time' | 'night';
  /** People or rooms, each its own calendar; none, one calendar. */
  people: string[];
  /** A stay's hour of arriving and of leaving, in minutes from midnight. */
  arrive: number;
  leave: number;
  /** Visitors may type a coupon in the block. */
  coupons: boolean;
}

/** A field's lines, each once: the service's people or rooms. */
export const linesOf = (value: unknown): string[] =>
  typeof value === 'string' ? [...new Set(value.split(/\r?\n/).map((l) => l.trim().slice(0, 120)).filter(Boolean))].slice(0, 30) : [];

/** `14:00` as minutes from midnight, or the fallback. */
const hourOf = (value: unknown, fallback: number): number => {
  const found = typeof value === 'string' ? /^\s*([01]?\d|2[0-3])[:.]([0-5]\d)\s*$/.exec(value) : null;
  return found ? Number(found[1]) * 60 + Number(found[2]) : fallback;
};

export function serviceOf(entry: Entry): Service {
  const f = entry.fields;
  const minutes = bounded(f.minutes, 60, 5, 24 * 60);
  const by = f.by === 'night' ? 'night' : 'time';
  return {
    entry,
    minutes,
    places: bounded(f.places, 1, 1, 500),
    every: bounded(f.every, minutes, 5, 24 * 60),
    ahead: bounded(f.ahead, by === 'night' ? 365 : 30, 1, 366),
    notice: bounded(f.notice, by === 'night' ? 0 : 2, 0, 24 * 30),
    week: parseHours(f.hours).week,
    paid: typeof entry.price === 'number' && entry.price > 0,
    by,
    people: linesOf(f.who),
    arrive: hourOf(f.arrive, 14 * 60),
    leave: hourOf(f.leave, 11 * 60),
    coupons: f.coupons === true,
  };
}

/** The most nights one stay takes. */
export const NIGHTS_MAX = 60;

const bare = (address: string): string => address.replace(/\/+$/, '') || '/';
/** The service a page is: by its address, else by its last part (a page in another language has another address). */
function entryAt(page: unknown, entries: Entry[]): Entry | undefined {
  if (typeof page !== 'string' || !page.startsWith('/')) return undefined;
  const at = bare(page);
  const last = at.split('/').pop() ?? '';
  return entries.find((e) => bare(e.address) === at) ?? entries.find((e) => e.slug === last);
}

// Free times.

/** The places taken at each start of a service on a day (`Ana|10:00` → 2), by bookings not cancelled, for each person ('' for none). */
async function takenOn(host: Host, service: Service, day: string): Promise<Map<string, number>> {
  const { rows } = await host.collections.find('bookings', { where: { service: service.entry.slug, start: { gte: `${day}T00:00`, lte: `${day}T23:59` }, state: { ne: 'cancelled' } }, limit: 500 });
  const taken = new Map<string, number>();
  for (const row of rows) {
    const key = `${typeof row.who === 'string' ? row.who : ''}|${String(row.start).slice(11, 16)}`;
    taken.set(key, (taken.get(key) ?? 0) + 1);
  }
  return taken;
}

/** Whose calendars a booking may take: the one asked for, when it is one of the service's; else each in order; '' when the service names none. */
const calendarsFor = (service: Service, asked: string): string[] => (!service.people.length ? [''] : service.people.includes(asked) ? [asked] : service.people);

/**
 * The times of a day that may still be booked, in order, by minutes from
 * midnight: for one person, or for anyone of the service's when none is asked.
 */
export async function freeTimes(host: Host, service: Service, settings: Settings, day: string, now: number, who = ''): Promise<number[]> {
  if (settings.closed.has(day)) return [];
  const today = wallOf(now, settings.zone).slice(0, 10);
  if (day < today || day > dayAfter(today, service.ahead)) return [];
  const taken = await takenOn(host, service, day);
  const calendars = calendarsFor(service, who);
  const out: number[] = [];
  for (const [from, to] of service.week[weekdayOf(day)] ?? []) {
    for (let t = from; t + service.minutes <= to; t += service.every) {
      if (momentOf(day, t, settings.zone) < now + service.notice * HOUR) continue;
      if (!calendars.some((c) => (taken.get(`${c}|${hhmm(t)}`) ?? 0) < service.places)) continue;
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
async function takeSeat(host: Host, service: Service, start: string, row: Row, who = ''): Promise<Row | null> {
  for (let n = 1; n <= service.places; n++) {
    // A person's or a room's own seats (ADR 0148); a service with none keeps the keys of 1.0.0.
    const key = who ? `${service.entry.slug}:${who}:${start}:${n}` : `${service.entry.slug}:${start}:${n}`;
    try {
      return await host.collections.insert('bookings', { ...row, key });
    } catch {
      // A booking the owner cancelled in the calendar still holds its key: given back, and tried again.
      const [held] = (await host.collections.find('bookings', { where: { key }, limit: 1 })).rows;
      if (held?.state !== 'cancelled') continue;
      await release(host, held);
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
const freed = (row: Row): Row => ({ state: 'cancelled', key: String(row.key).endsWith(`:x:${String(row.id)}`) ? String(row.key) : `${String(row.key)}:x:${String(row.id)}` });

/** Cancels a booking and gives back what it held: its seat, and a stay's nights. */
async function release(host: Host, row: Row): Promise<void> {
  await host.collections.update('bookings', String(row.id), freed(row));
  if (Number(row.nights) > 0) await giveNightsBack(host, String(row.id));
}

// Stays by the night (ADR 0148).

/** The nights of a stay: each day from the one it arrives to the one before it leaves. */
const nightsOf = (from: string, until: string): string[] => {
  const out: string[] = [];
  for (let d = from; d < until && out.length <= NIGHTS_MAX; d = dayAfter(d)) out.push(d);
  return out;
};

async function giveNightsBack(host: Host, booking: string): Promise<void> {
  for (;;) {
    const { rows } = await host.collections.find('nights', { where: { booking }, limit: 200 });
    if (!rows.length) return;
    for (const r of rows) await host.collections.delete('nights', String(r.id));
  }
}

/** How many places each night of a room is taken, by night. */
async function nightsTaken(host: Host, service: Service, who: string, nights: string[]): Promise<Map<string, number>> {
  const taken = new Map<string, number>();
  if (!nights.length) return taken;
  const { rows, count } = await host.collections.find('nights', { where: { service: service.entry.slug, who, night: { gte: nights[0], lte: nights.at(-1) } }, limit: 500 });
  if (count <= rows.length) {
    for (const r of rows) taken.set(String(r.night), (taken.get(String(r.night)) ?? 0) + 1);
    return taken;
  }
  // More than one read holds: each night counted on its own.
  for (const night of nights) taken.set(night, (await host.collections.find('nights', { where: { service: service.entry.slug, who, night }, limit: 0 })).count);
  return taken;
}

/** Whether a stay is free in a room, by what is taken: every night has a place left, and no night is a day closed. */
async function stayFree(host: Host, service: Service, settings: Settings, who: string, nights: string[]): Promise<boolean> {
  if (nights.some((n) => settings.closed.has(n))) return false;
  const taken = await nightsTaken(host, service, who, nights);
  return nights.every((n) => (taken.get(n) ?? 0) < service.places);
}

/**
 * Takes every night of a stay for a booking, or none: each night's place is a
 * row whose key is unique, so two people never take the last room; one night
 * taken meanwhile gives back those already taken.
 */
async function takeNights(host: Host, service: Service, who: string, nights: string[], booking: string): Promise<boolean> {
  for (const night of nights) {
    let taken = false;
    for (let n = 1; n <= service.places && !taken; n++) {
      try {
        await host.collections.insert('nights', { key: `${service.entry.slug}:${who}:${night}:${n}`, booking, service: service.entry.slug, who, night });
        taken = true;
      } catch {
        // That place is taken: the next.
      }
    }
    if (!taken) {
      await giveNightsBack(host, booking);
      return false;
    }
  }
  return true;
}

const secretOf = (): string => {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

/** The booking's page: what "Booked" and the reminder link to. */
const pageOf = (row: Row, language?: string): string => `/_/x/bookings/cancel?b=${encodeURIComponent(String(row.id))}&s=${encodeURIComponent(String(row.secret))}${language ? `&l=${encodeURIComponent(language)}` : ''}`;

/**
 * A message to whoever booked; one that cannot be sent (no mail set up yet)
 * does not undo the booking. A text message too (ADR 0153 d2), when the
 * owner turned that one on and the visitor ticked the box for it; and to the
 * owner's own number when a booking is made, if they asked for that.
 */
async function tell(host: Host, row: Row, message: 'booked' | 'cancelled' | 'reminder', link: string): Promise<void> {
  const settings = await settingsOf(host);
  if (message !== 'reminder' || settings.remind) {
    try {
      await host.mail.send(String(row.email), message, { link, name: String(row.name ?? '') });
    } catch {
      // Not sent, and not tried again: the booking stands.
    }
  }
  const on = { booked: settings.textBooked, cancelled: settings.textCancelled, reminder: settings.textReminder }[message];
  if (!(on && row.texts === true && row.phone) && !(message === 'booked' && settings.textOwner)) return;
  const site = await host.site().catch(() => ({ name: '', url: '', language: 'en' }));
  const language = typeof row.language === 'string' && row.language ? row.language : site.language;
  const words = wordsFor(language);
  const values = { site: site.name, service: String(row.title ?? ''), when: whenText(row.start, language, row), link: link.startsWith('/') ? `${site.url}${link}` : link, name: String(row.name ?? ''), phone: String(row.phone ?? '') };
  const said = { booked: words.textBooked, cancelled: words.textCancelled, reminder: words.textReminder }[message];
  // A text not sent is in the site's log; the booking stands either way.
  if (on && row.texts === true && row.phone) await host.sms.send(String(row.phone), say(said, values), `booking.${message}`).catch(() => {});
  if (message === 'booked' && settings.textOwner) {
    const owner = wordsFor(site.language);
    await host.sms.send('owner', say(owner.textOwner, { ...values, when: whenText(row.start, site.language, row) }), 'booking.new').catch(() => {});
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

/** What an order of a booking is made with. */
interface ToOrder {
  when: string;
  quantity: number;
  coupon: string;
  name: string;
  email: string;
  phone: string;
  visitor?: string;
  language?: string;
}

/**
 * A paid booking held: an order of the service, with its time under its name
 * and the nights it counts, waiting for the buyer to pay (ADR 0114 d2, ADR
 * 0148 d1). A coupon the order refuses gives the place back at once, and the
 * visitor is told why.
 */
async function toOrder(host: Host, service: Service, taken: Row, o: ToOrder): Promise<unknown> {
  const entry = service.entry;
  const words = wordsFor(o.language);
  let made: Awaited<ReturnType<Host['orders']['make']>>;
  try {
    made = await host.orders.make({
      product: `${entry.type}/${entry.slug}`,
      detail: o.when.slice(0, 120),
      name: o.name,
      email: o.email,
      phone: o.phone,
      ...(o.quantity > 1 ? { quantity: o.quantity } : {}),
      ...(o.coupon ? { coupon: o.coupon } : {}),
      ...(o.visitor ? { visitor: o.visitor } : {}),
      ...(o.language ? { language: o.language } : {}),
    });
  } catch (error) {
    const said = error instanceof Error ? error.message : String(error);
    if (!said.startsWith('coupon:')) throw error;
    await release(host, taken);
    return { page: { title: entry.title, blocks: [text(say(words.couponBad, { why: said.slice(7).trim() })), button(words.backButton, entry.address)] } };
  }
  await host.collections.update('bookings', String(taken.id), { order: String(made.id) });
  let to = made.link;
  try {
    const u = new URL(made.link);
    to = `${u.pathname}${u.search}`;
  } catch {
    // Already an address of the site.
  }
  return { status: 303, headers: { location: to } };
}

/**
 * A stay by the night (ADR 0148): the day of arriving and of leaving, every
 * night taken in one of the rooms asked for, or none. Not free, the visitor
 * is offered the next days a stay of as many nights starts on, as buttons.
 */
async function stay(input: Posted & { now?: number }, host: Host, service: Service): Promise<unknown> {
  const entry = service.entry;
  const language = input.query?.l;
  const words = wordsFor(language);
  const settings = await settingsOf(host);
  const now = typeof input.now === 'number' ? input.now : Date.now();
  const f = input.fields ?? {};
  const name = String(f.name ?? '').trim();
  const email = String(f.email ?? '').trim().toLowerCase();
  const phone = String(f.phone ?? '').trim();
  // The box for text messages (ADR 0153 d2), ticked by the visitor: carried by the buttons that post again.
  const texts = f.texts === true || f.texts === 'yes';
  const asked = typeof f.who === 'string' && service.people.includes(f.who.trim()) ? f.who.trim() : '';
  const coupon = service.paid && service.coupons && typeof f.coupon === 'string' ? f.coupon.trim().slice(0, 40) : '';
  const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));
  const from = isDay(f.date) ? f.date : '';
  const until = isDay(f.until) ? f.until : '';
  const back = (blocks: Row[]) => ({ page: { title: words.stayTitle, blocks: [...blocks, button(words.backButton, entry.address)] } });
  if (!from || !until || until <= from) return back([text(words.stayDays)]);
  const nights = nightsOf(from, until);
  if (nights.length > NIGHTS_MAX) return back([text(say(words.stayLong, { nights: NIGHTS_MAX }))]);
  const today = wallOf(now, settings.zone).slice(0, 10);
  if (from > dayAfter(today, service.ahead)) return back([text(say(words.stayFar, { days: service.ahead }))]);
  const at = momentOf(from, service.arrive, settings.zone);
  if (from < today || at < now + service.notice * HOUR) return back([text(words.staySoon)]);
  const closed = nights.find((n) => settings.closed.has(n));

  // The first room asked for with every night free; taken meanwhile, the next.
  const endsAt = momentOf(until, service.leave, settings.zone);
  const row: Row = {
    label: `${entry.title} · ${name}`,
    start: `${from}T${hhmm(service.arrive)}`,
    end: `${until}T${hhmm(service.leave)}`,
    at,
    ends_at: endsAt,
    service: entry.slug,
    title: entry.title,
    who: '',
    nights: nights.length,
    name,
    email,
    phone,
    visitor: input.visitor?.id ?? '',
    texts,
    language: typeof language === 'string' ? language.slice(0, 20) : '',
    state: service.paid ? 'held' : 'confirmed',
    order: '',
    held: service.paid ? now + settings.hold * MINUTE : 0,
    secret: secretOf(),
    reminded: at - now <= settings.remindHours * HOUR,
    note: '',
    made: wallOf(now, settings.zone),
  };
  let taken: Row | null = null;
  if (!closed) {
    for (const who of calendarsFor(service, asked)) {
      if (!(await stayFree(host, service, settings, who, nights))) continue;
      const kept = await host.collections.insert('bookings', { ...row, who, label: who ? `${entry.title} · ${who} · ${name}` : row.label, key: `${entry.slug}:${who}:stay:${String(row.secret).slice(0, 12)}` });
      if (await takeNights(host, service, who, nights, String(kept.id))) {
        taken = kept;
        break;
      }
      await host.collections.delete('bookings', String(kept.id));
    }
  }
  if (!taken) {
    // The next days a stay of as many nights starts on, in any room asked for.
    const notes = [closed ? say(words.stayClosed, { day: dayText(closed, language) }) : say(words.stayTaken, { from: dayText(from, language), until: dayText(until, language) })];
    const starts: string[] = [];
    // At most two months of days looked at, so a full season answers quickly.
    const first = dayAfter(from < today ? today : from, from < today ? 0 : 1);
    const last = [dayAfter(today, service.ahead), dayAfter(first, 62)].sort()[0]!;
    for (let d = first; d <= last && starts.length < 12; d = dayAfter(d)) {
      const these = nightsOf(d, dayAfter(d, nights.length));
      for (const who of calendarsFor(service, asked)) {
        if (await stayFree(host, service, settings, who, these)) {
          starts.push(d);
          break;
        }
      }
    }
    if (!starts.length) return back([...notes.map(text), text(say(words.stayNone, { nights: nights.length, days: Math.min(service.ahead, 62) }))]);
    notes.push(say(words.stayOthers, { nights: nights.length }));
    const values = { block: 'book', back: entry.address, name, email, phone, ...(texts ? { texts: 'yes' } : {}), ...(asked ? { who: asked } : {}), ...(coupon ? { coupon } : {}) };
    return {
      page: {
        title: words.stayTitle,
        blocks: notes.map(text),
        posts: starts.map((d) => {
          const leave = dayAfter(d, nights.length);
          return { label: say(words.stayButton, { from: dayText(d, language), until: dayText(leave, language) }), values: { ...values, date: d, until: leave } };
        }),
      },
    };
  }
  const when = whenText(taken.start, language, taken);
  if (!service.paid) {
    await tell(host, taken, 'booked', pageOf(taken, language));
    return { page: { title: words.bookedTitle, blocks: [text(say(words.bookedText, { service: entry.title, when, email })), button(words.backButton, entry.address)] } };
  }
  return toOrder(host, service, taken, { when, quantity: nights.length, coupon, name, email, phone, visitor: input.visitor?.id, language });
}

/**
 * A booking released (not paid in time, or cancelled while its refund was
 * tried) takes its place again when it is still free: a new row holds it and
 * the released one is left out of the way. Null when it is taken.
 */
async function retake(host: Host, row: Row, entry: Entry | undefined): Promise<Row | null> {
  if (!entry) return null;
  const service = serviceOf(entry);
  const { id: _id, key: _key, ...kept } = row;
  const again: Row = { ...kept, state: 'confirmed', held: 0, note: '' };
  const who = typeof row.who === 'string' ? row.who : '';
  let seat: Row | null = null;
  if (Number(row.nights) > 0) {
    const nights = nightsOf(String(row.start).slice(0, 10), String(row.end).slice(0, 10));
    const made = await host.collections.insert('bookings', { ...again, key: `${String(row.service)}:${who}:stay:${secretOf().slice(0, 12)}` });
    if (await takeNights(host, service, who, nights, String(made.id))) seat = made;
    else await host.collections.delete('bookings', String(made.id));
  } else seat = await takeSeat(host, service, String(row.start), again, who);
  if (seat) await host.collections.delete('bookings', String(row.id));
  return seat;
}

// The owner's calendar feed (ADR 0148).

/** The secret of the feed's address. */
const feedKeyOf = (feed: string): string => /[?&]k=([A-Za-z0-9_-]{16,})/.exec(feed)?.[1] ?? '';

/** Writes the feed's address in the settings when it has none: the owner clears it to make a new one, and the old stops. */
async function feedAddress(host: Host, settings: Settings): Promise<void> {
  if (feedKeyOf(settings.feed)) return;
  const site = await host.site();
  let origin = '';
  try {
    origin = new URL(site.url).origin;
  } catch {
    return;
  }
  const feed = `${origin}/_/x/bookings/calendar?k=${secretOf()}`;
  const [row] = await host.collections.list('settings');
  if (row) await host.collections.update('settings', String(row.id), { feed });
  else await host.collections.insert('settings', { zone: settings.zone, closed: '', hold_minutes: settings.hold, cancel: settings.cancel, cancel_hours: settings.cancelHours, cancel_paid: settings.cancelPaid, remind: settings.remind, remind_hours: settings.remindHours, feed });
}

/** A text of an event, as iCal writes one: `\`, `;`, `,` and new lines escaped. */
const icalText = (value: unknown): string => String(value ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
/** A moment in UTC, as iCal writes one: `20261212T080000Z`. */
const icalTime = (at: number): string => new Date(at).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** Lines of at most 75 octets, folded as RFC 5545 says. */
const fold = (line: string): string => {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const out: string[] = [];
  let part = '';
  for (const ch of line) {
    if (new TextEncoder().encode(part + ch).length > (out.length ? 74 : 75)) {
      out.push(part);
      part = '';
    }
    part += ch;
  }
  out.push(part);
  return out.join('\r\n ');
};

export function icalOf(rows: Row[], settings: Settings, site: string, domain: string, now: number): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Uhlaka//Bookings 1.1//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${icalText(`${site} · Bookings`)}`];
  for (const row of rows) {
    const at = Number(row.at);
    const ends = Number(row.ends_at) || momentOf(String(row.end).slice(0, 10), minutesOf(String(row.end).slice(11, 16) || '00:00'), settings.zone);
    const who = typeof row.who === 'string' && row.who ? ` · ${row.who}` : '';
    lines.push(
      'BEGIN:VEVENT',
      `UID:${icalText(`${String(row.id)}@${domain}`)}`,
      `DTSTAMP:${icalTime(now)}`,
      `DTSTART:${icalTime(at)}`,
      `DTEND:${icalTime(ends > at ? ends : at + HOUR)}`,
      `SUMMARY:${icalText(`${String(row.title)}${who} · ${String(row.name)}`)}`,
      `DESCRIPTION:${icalText([String(row.name), String(row.email), String(row.phone), row.state === 'held' ? 'Waiting for its payment' : '', row.order ? `Order ${String(row.order)}` : ''].filter(Boolean).join('\n'))}`,
      `STATUS:${row.state === 'held' ? 'TENTATIVE' : 'CONFIRMED'}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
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
    if (service.by === 'night') return stay(input, host, service);
    if (!service.week.some((d) => d.length)) return { page: { title: entry.title, blocks: [text(words.noHours), button(words.backButton, entry.address)] } };
    const settings = await settingsOf(host);
    const now = typeof input.now === 'number' ? input.now : Date.now();
    const f = input.fields ?? {};
    const name = String(f.name ?? '').trim();
    const email = String(f.email ?? '').trim().toLowerCase();
    const phone = String(f.phone ?? '').trim();
  // The box for text messages (ADR 0153 d2), ticked by the visitor: carried by the buttons that post again.
  const texts = f.texts === true || f.texts === 'yes';
    // The person or room asked for (ADR 0148): one of the service's, else whoever is free.
    const asked = typeof f.who === 'string' && service.people.includes(f.who.trim()) ? f.who.trim() : '';
    const coupon = service.paid && service.coupons && typeof f.coupon === 'string' ? f.coupon.trim().slice(0, 40) : '';
    let day = typeof f.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(f.date) ? f.date : wallOf(now, settings.zone).slice(0, 10);
    const time = typeof f.time === 'string' && /^\d{2}:\d{2}$/.test(f.time) ? f.time : '';
    let free = await freeTimes(host, service, settings, day, now, asked);

    if (!time || !free.includes(minutesOf(time))) {
      // The free times of the day asked, or of the next day that has some.
      const notes: string[] = [];
      if (time) notes.push(say(words.takenText, { time, day: dayText(day, language) }));
      if (!free.length) {
        const first = day;
        const today = wallOf(now, settings.zone).slice(0, 10);
        let next = '';
        for (let d = first < today ? today : dayAfter(first); d <= dayAfter(today, service.ahead); d = dayAfter(d)) {
          if ((await freeTimes(host, service, settings, d, now, asked)).length) {
            next = d;
            break;
          }
        }
        if (!next) return { page: { title: entry.title, blocks: [...notes.map(text), text(say(words.noneAtAll, { days: service.ahead })), button(words.backButton, entry.address)] } };
        notes.push(say(words.nextText, { day: dayText(first, language), next: dayText(next, language) }));
        day = next;
        free = await freeTimes(host, service, settings, day, now, asked);
      }
      notes.push(say(service.paid ? words.freePaidText : words.freeText, { name }));
      const values = { block: 'book', back: entry.address, date: day, name, email, phone, ...(texts ? { texts: 'yes' } : {}), ...(asked ? { who: asked } : {}), ...(coupon ? { coupon } : {}) };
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
      ends_at: at + service.minutes * MINUTE,
      service: entry.slug,
      title: entry.title,
      who: '',
      nights: 0,
      name,
      email,
      phone,
      visitor: input.visitor?.id ?? '',
      texts,
      language: typeof language === 'string' ? language.slice(0, 20) : '',
      state: service.paid ? 'held' : 'confirmed',
      order: '',
      held: service.paid ? now + settings.hold * MINUTE : 0,
      secret: secretOf(),
      // Booked within the reminder's hours, it is told now and not reminded.
      reminded: at - now <= settings.remindHours * HOUR,
      note: '',
      made: wallOf(now, settings.zone),
    };
    // The first of the calendars asked for with a seat left at that time.
    let taken: Row | null = null;
    for (const who of calendarsFor(service, asked)) {
      taken = await takeSeat(host, service, start, { ...row, who, label: who ? `${entry.title} · ${who} · ${name}` : row.label }, who);
      if (taken) break;
    }
    // Taken meanwhile: the free times that are left.
    if (!taken) return actions.book({ ...input, fields: { ...f, time: '' } }, host);
    const when = whenText(start, language, taken);
    if (!service.paid) {
      await tell(host, taken, 'booked', pageOf(taken, language));
      return { page: { title: words.bookedTitle, blocks: [text(say(words.bookedText, { service: entry.title, when, email })), button(words.backButton, entry.address)] } };
    }
    return toOrder(host, service, taken, { when, quantity: 1, coupon, name, email, phone, visitor: input.visitor?.id, language });
  },

  /**
   * The booking's page (GET): when it is, and a button that cancels it while
   * it may be (POST). Found by its id and its secret, never by either alone.
   * A paid one is cancelled by the visitor only when the owner allows it and
   * the way that paid gives the money back by itself (ADR 0148 d3).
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
    const when = whenText(row.start, language, row);
    const inTime = row.state === 'confirmed' && Number(row.at) - now >= settings.cancelHours * HOUR;
    // A free booking: the visitor's, up to the hours set. A paid one: when the owner allows it and its payment comes back by itself.
    const paidOrder = row.order ? String(row.order) : '';
    const mayFree = inTime && !paidOrder && settings.cancel;
    const mayPaid = inTime && !!paidOrder && settings.cancelPaid && (await host.orders.get(paidOrder).catch(() => null))?.refundable === true;
    if (posted && mayFree) {
      await release(host, row);
      await tell(host, row, 'cancelled', back);
      return { page: { title: words.cancelledTitle, blocks: [text(say(words.cancelledText, { service: String(row.title), when })), button(words.backButton, back)] } };
    }
    if (posted && mayPaid) {
      // Released first, so the refund's own notice finds it cancelled and says nothing twice.
      await release(host, row);
      try {
        await host.orders.refund(paidOrder, 'Cancelled by the visitor on the booking’s page');
      } catch {
        // Not given back: the booking stands, and the visitor is told to write.
        await retake(host, row, service);
        return { page: { title: words.pageTitle, blocks: [text(say(words.pageText, { service: String(row.title), when, name: String(row.name) })), text(words.refundFailed), button(words.backButton, back)] } };
      }
      await tell(host, row, 'cancelled', back);
      return { page: { title: words.cancelledTitle, blocks: [text(say(words.cancelledPaidText, { service: String(row.title), when })), button(words.backButton, back)] } };
    }
    const may = mayFree || mayPaid;
    const state = row.state === 'held' ? words.stateHeld : row.state === 'cancelled' ? words.stateCancelled : words.stateConfirmed;
    const blocks: Row[] = [text(say(words.pageText, { service: String(row.title), when, name: String(row.name) })), text(state)];
    if (row.state === 'confirmed' && !may) blocks.push(text(words.cancelLate));
    blocks.push(button(words.backButton, back));
    return { page: { title: words.pageTitle, blocks, ...(may ? { posts: [{ label: mayPaid ? words.cancelPaidButton : words.cancelButton, values: { b: String(row.id), s: secret } }] } : {}) } };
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
      const seat = await retake(host, row, entry);
      if (!seat) {
        await host.collections.update('bookings', String(row.id), { note: wordsFor('en').paidLate });
        continue;
      }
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
      await release(host, row);
      await tell(host, row, 'cancelled', services.find((e) => e.slug === row.service)?.address ?? '/');
    }
  },

  /**
   * Every five minutes: a booking held longer than its payment may wait is
   * released; a reminder before one that is soon; and the calendar feed's
   * address written in the settings when it has none (ADR 0148).
   */
  async tick(input: { now?: unknown; at?: unknown }, host: Host) {
    const now = typeof input.now === 'number' ? input.now : typeof input.at === 'string' && !Number.isNaN(Date.parse(input.at)) ? Date.parse(input.at) : Date.now();
    const settings = await settingsOf(host);
    await feedAddress(host, settings).catch(() => {});
    const late = await host.collections.find('bookings', { where: { state: 'held', held: { lte: now } }, order: 'held', limit: AT_ONCE });
    for (const row of late.rows) await release(host, row);
    if (!settings.remind && !settings.textReminder) return;
    const soon = await host.collections.find('bookings', { where: { state: 'confirmed', reminded: false, at: { gt: now, lte: now + settings.remindHours * HOUR } }, order: 'at', limit: AT_ONCE });
    for (const row of soon.rows) {
      await host.collections.update('bookings', String(row.id), { reminded: true });
      await tell(host, row, 'reminder', pageOf(row));
    }
  },

  /**
   * The owner's calendar feed (iCal, RFC 5545), at the address Settings →
   * Bookings shows: every booking not cancelled from a month ago on, each an
   * event in UTC with the service, the person or room, who booked and how to
   * reach them. Found only by its secret; a wrong one finds nothing.
   */
  async calendar(input: Posted & { now?: number }, host: Host) {
    const settings = await settingsOf(host);
    const asked = input.query?.k ?? '';
    const key = feedKeyOf(settings.feed);
    if (!key || !asked || asked !== key) return { status: 404, body: 'not found\n' };
    const now = typeof input.now === 'number' ? input.now : Date.now();
    const { rows } = await host.collections.find('bookings', { where: { state: { ne: 'cancelled' }, at: { gte: now - 31 * DAY } }, order: 'at', limit: 500 });
    const site = await host.site().catch(() => ({ name: 'Bookings', url: '' }));
    let domain = 'uhlaka';
    try {
      domain = new URL(site.url).hostname || domain;
    } catch {
      // No address set.
    }
    return { status: 200, headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store' }, body: icalOf(rows, settings, site.name, domain, now) };
  },

  /** A visitor who removed their account (ADR 0064 d6): nothing of theirs is kept, nor their address. */
  async forget(input: { id?: unknown }, host: Host) {
    const visitor = String(input.id ?? '');
    if (!visitor) return;
    const addresses = new Set<string>();
    const phones = new Set<string>();
    for (;;) {
      const { rows } = await host.collections.find('bookings', { where: { visitor }, limit: 500 });
      if (!rows.length) break;
      for (const row of rows) {
        addresses.add(String(row.email));
        if (row.texts === true && row.phone) phones.add(String(row.phone));
        if (Number(row.nights) > 0) await giveNightsBack(host, String(row.id));
        await host.collections.delete('bookings', String(row.id));
      }
    }
    for (const address of addresses) if (address.includes('@')) await host.mail.forget(address).catch(() => {});
    for (const phone of phones) await host.sms.forget(phone).catch(() => {});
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
      rows: rows.map((row) => ({ title: `${String(row.title)}, ${whenText(row.start, input.language, row)}`, state: state(row), progress: null, href: services.find((e) => e.slug === row.service)?.address ?? '' })),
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
    return { bookings: rows.map((r) => ({ service: r.title, ...(r.who ? { with: r.who } : {}), ...(Number(r.nights) > 0 ? { nights: Number(r.nights) } : {}), starts: r.start, ends: r.end, name: r.name, email: r.email, phone: r.phone, state: r.state, order: r.order })) };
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
