/**
 * The SMS extension (ADR 0153 d2): one message through Twilio or SendSMS.ro,
 * to a number or to the owner; a failure tried again at most three times, the
 * month's counts, and only a number's last digits kept.
 */
import { describe, expect, spyOn, test } from 'bun:test';
import { testHost, type Reply } from '@uhlaka/sdk';
import { actions, masked, ownerNumber } from '../index.ts';

const twilio = { id: 's', provider: 'twilio', twilio_sid: 'AC123', twilio_token: 'tok', twilio_from: '+15550001111', owner_number: '0722 999 888' };
const sendsms = { id: 's', provider: 'sendsms', sendsms_username: 'salon', sendsms_key: 'key-1', sendsms_from: 'Salon' };

const fresh = (settings: Record<string, unknown>, reply: Reply) => testHost({ rows: { settings: [settings] }, reply });
const ask = { to: '+40722123456', text: 'Booked for Saturday at 10:00.', what: 'booking.made', from: 'bookings' };

/** What the queue hands the action: what was queued, under `input`. */
const queued = (job: { input: unknown }) => ({ input: job.input as Record<string, unknown>, tries: 0, at: '2026-12-24T10:00:00.000Z' });

describe('the SMS extension', () => {
  test('a number of the owner’s in international form; a number in the list by its last digits', () => {
    expect(ownerNumber('0722 999 888')).toBe('+40722999888');
    expect(ownerNumber('+44 7700 900123')).toBe('+447700900123');
    expect(ownerNumber('0044 7700 900123')).toBe('+447700900123');
    expect(ownerNumber('call me')).toBe('');
    expect(masked('+40722123456')).toBe('…456');
    expect(masked('owner')).toBe('owner');
  });

  test('through Twilio: the form posted with the account’s key, the message counted', async () => {
    const { host, calls, rows } = fresh(twilio, () => ({ status: 201, body: { sid: 'SM1' } }));
    expect(await actions.send(ask, host)).toEqual({ sent: true });
    expect(calls[0]!.url.href).toBe('https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json');
    expect(calls[0]!.headers.authorization).toBe(`Basic ${btoa('AC123:tok')}`);
    expect(Object.fromEntries(new URLSearchParams(calls[0]!.body))).toEqual({ To: '+40722123456', Body: 'Booked for Saturday at 10:00.', From: '+15550001111' });
    expect(rows.messages).toMatchObject([{ to: '…456', what: 'booking.made', from: 'bookings', provider: 'twilio', state: 'sent', tries: 1, reference: 'SM1' }]);
    expect(JSON.stringify(rows.messages)).not.toContain('722123');
    expect(rows.months?.[0]).toMatchObject({ sent: 1, failed: 0 });
  });

  test('to the owner: their own number, from the settings; none set says so', async () => {
    const { host, calls } = fresh({ ...twilio, twilio_from: 'MG42' }, () => ({ status: 201, body: { sid: 'SM2' } }));
    expect(await actions.send({ ...ask, to: 'owner' }, host)).toEqual({ sent: true });
    expect(Object.fromEntries(new URLSearchParams(calls[0]!.body))).toEqual({ To: '+40722999888', Body: ask.text, MessagingServiceSid: 'MG42' });
    const none = fresh({ ...twilio, owner_number: '' }, () => ({ body: {} }));
    expect(await actions.send({ ...ask, to: 'owner' }, none.host)).toEqual({ sent: false, error: 'no number of your own is set for these messages: add it in Extensions → SMS' });
    expect(none.calls).toEqual([]);
  });

  test('through SendSMS.ro: the number without +, the sender name, the id kept', async () => {
    const { host, calls, rows } = fresh(sendsms, () => ({ body: { status: 1, message: 'Sent', details: 'abc-1' } }));
    expect(await actions.send(ask, host)).toEqual({ sent: true });
    const url = calls[0]!.url;
    expect(url.origin + url.pathname).toBe('https://api.sendsms.ro/json');
    expect(Object.fromEntries(url.searchParams)).toEqual({ action: 'message_send', username: 'salon', password: 'key-1', to: '40722123456', text: ask.text, from: 'Salon' });
    expect(rows.messages?.[0]).toMatchObject({ provider: 'sendsms', state: 'sent', reference: 'abc-1' });
  });

  test('a refusal that would fail again is not tried again: no credit, a wrong key', async () => {
    const { host, later, rows } = fresh(sendsms, () => ({ body: { status: -64, message: 'Out of credit' } }));
    expect(await actions.send(ask, host)).toEqual({ sent: false, error: 'SendSMS.ro: Out of credit (-64)' });
    expect(later).toEqual([]);
    expect(rows.messages?.[0]).toMatchObject({ state: 'failed', error: 'SendSMS.ro: Out of credit (-64)' });
    expect(rows.months?.[0]).toMatchObject({ failed: 1 });
    const unset = fresh({ id: 's', provider: 'twilio' }, () => ({ body: {} }));
    expect((await actions.send(ask, unset.host)).error).toBe('Twilio has no account SID, auth token or sender yet: add them in Extensions → SMS');
  });

  test('a provider that is down: tried again after 5, 30 and 120 minutes, then failed and written to the log', async () => {
    let up = false;
    const { host, later, rows } = fresh(twilio, () => (up ? { status: 201, body: { sid: 'SM9' } } : { status: 503, body: { message: 'Service unavailable', code: 20503 } }));
    expect(await actions.send(ask, host)).toEqual({ sent: false, error: 'Twilio: Service unavailable (20503); tried again in 5 minutes' });
    expect(rows.messages?.[0]).toMatchObject({ state: 'waiting', tries: 1 });
    expect(later).toMatchObject([{ action: 'again', minutes: 5, input: { to: '+40722123456', text: ask.text, tries: 1 } }]);
    await actions.again(queued(later[0]!), host);
    await actions.again(queued(later[1]!), host);
    expect(later.map((l) => l.minutes)).toEqual([5, 30, 120]);
    const log = spyOn(console, 'error').mockImplementation(() => {});
    await actions.again(queued(later[2]!), host);
    expect(later.length).toBe(3);
    expect(rows.messages?.[0]).toMatchObject({ state: 'failed', tries: 4 });
    expect(log.mock.calls[0]?.[0]).toBe('SMS: a text message (booking.made) was not sent after 4 tries: Twilio: Service unavailable (20503)');
    log.mockRestore();
    // Back up: one waiting is sent at its next try.
    up = false;
    const second = fresh(twilio, () => (up ? { status: 201, body: { sid: 'SM9' } } : { status: 500, body: 'down' }));
    await actions.send(ask, second.host);
    up = true;
    await actions.again(queued(second.later[0]!), second.host);
    expect(second.rows.messages?.[0]).toMatchObject({ state: 'sent', tries: 2, reference: 'SM9' });
  });

  test('the report: this month’s counts, what they were about, the failures', async () => {
    const { host } = fresh(twilio, (url) => (url.href.includes('Messages') ? { status: 201, body: { sid: 'SM1' } } : { body: {} }));
    await actions.send(ask, host);
    await actions.send({ ...ask, what: 'order.paid', from: 'shop' }, host);
    await actions.send({ ...ask, what: 'order.paid', from: 'shop' }, host);
    const report = await actions.report({}, host);
    expect(report.totals).toEqual([
      { label: 'Sent this month', value: 3 },
      { label: 'Failed this month', value: 0 },
      { label: 'Sent in this time', value: 3 },
    ]);
    expect(report.lists[0]!.rows).toEqual([
      { label: 'order.paid', value: 2 },
      { label: 'booking.made', value: 1 },
    ]);
  });
});
