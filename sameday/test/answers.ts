/** What Sameday answers in the tests, and the settings and cart they use. */
import { anOrder, PDF, type Reply } from '../../courier/test/host.ts';

export const account = { username: 'shop', password: 'pw', demo: false, pricing: 'fixed', home_price: 20, locker_price: 15, free_from: null, default_weight: 1, lockers: true, auto_awb: false };
export const place = { street: 'Str. Mare 2', town: 'Cluj-Napoca', county: 'Cluj', postcode: '400000' };
export const cart = { subtotal: 10000, weight: 800, lines: [{ quantity: 2, weight: 400 }], address: place };

export const sameday =
  (over: Partial<Record<string, ReturnType<Reply>>> = {}): Reply =>
  (url) => {
    const path = url.pathname;
    if (over[path]) return over[path];
    if (path === '/api/authenticate') return { body: { token: 'tok-s', expire_at: '2026-12-01 00:00' } };
    if (path === '/api/client/pickup-points') return { body: { data: [{ id: 11, defaultPickupPoint: false, contactPersons: [{ id: 1 }] }, { id: 12, defaultPickupPoint: true, contactPersons: [{ id: 2 }, { id: 3, defaultContactPerson: true }] }] } };
    if (path === '/api/client/services') return { body: { data: [{ id: 7, name: '24H', serviceCode: '24' }, { id: 15, name: 'Locker NextDay', serviceCode: 'LN' }] } };
    if (path === '/api/client/lockers') return { body: [{ lockerId: 501, name: 'easybox Iulius', city: 'Cluj-Napoca', address: 'Str. Alexandru Vaida Voevod 53B' }, { lockerId: 502, name: 'easybox Turda', city: 'Turda', address: 'x' }] };
    if (path === '/api/awb/estimate-cost') return { body: { amount: 17.85, currency: 'RON' } };
    if (path === '/api/awb') return { body: { awbNumber: '1SDY24000123', parcels: [] } };
    if (path.startsWith('/api/awb/download/')) return { body: '', base64: PDF };
    if (/^\/api\/client\/awb\/.+\/status$/.test(path)) return { body: { expeditionSummary: { delivered: false }, expeditionHistory: [{ statusLabel: 'AWB emis' }] } };
    return { status: 404, body: { message: 'no such page' } };
  };

export const ours = (over = {}) => anOrder({ shipping: { id: 'sameday:home', name: 'Sameday', price: 2000, pickup: '' }, ...over });
export const sent = (calls: { url: URL; body: string }[], path: string) => new URLSearchParams(calls.find((c) => c.url.pathname === path)!.body);
