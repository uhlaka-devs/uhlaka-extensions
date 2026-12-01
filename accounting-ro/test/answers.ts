/** What Oblio answers in the tests, and the settings and the order they use. */
import { PDF, type Reply } from '../../courier/test/host.ts';
import type { Order } from '../index.ts';

export const account = { app: 'oblio', email: 'shop@example.com', secret: 's3cret', cif: 'RO37311090', series: 'UH', storno_series: '', management: '', collect: true };

export const anOrder = (over: Partial<Order> = {}): Order => ({
  id: 'o1',
  number: 7,
  state: 'paid',
  email: 'ana@example.com',
  language: 'ro',
  buyer: { name: 'Ana Pop', email: 'ana@example.com', phone: '0722000000', street: 'Str. Mare 2', town: 'Cluj-Napoca', county: 'Cluj', postcode: '400000', company: null },
  lines: [
    { name: 'Mug', sku: 'M1', price: 5000, quantity: 2, rate: 21 },
    { name: 'Carte', sku: '', price: 3000, quantity: 1, rate: 11 },
  ],
  shipping: { id: 'm1', name: 'Curier', price: 2000, pickup: '' },
  payment: 'transfer',
  totals: { subtotal: 13000, coupon: 'TOAMNA', discount: 1300, shipping: 2000, total: 13700, vat: [[21, 1900], [11, 268]] },
  currency: 'RON',
  vat: true,
  ...over,
});

/** Oblio, as its API answers. */
export const oblioReplies =
  (over: Partial<Record<string, ReturnType<Reply>>> = {}): Reply =>
  (url, init) => {
    const path = url.pathname;
    if (over[path]) return over[path];
    if (path === '/api/authorize/token') return { body: { access_token: 'tok-1', expires_in: '3600', token_type: 'Bearer' } };
    if (path === '/api/docs/invoice' && init.method === 'POST') {
      const storno = (JSON.parse(init.body) as { referenceDocument?: unknown }).referenceDocument;
      return { body: { status: 200, statusMessage: 'Success', data: { seriesName: storno ? 'ST' : 'UH', number: storno ? '0002' : '0053', link: 'https://www.oblio.eu/utils/show_file/?ic=1&id=2&it=3' } } };
    }
    if (path === '/utils/show_file/') return { body: '', base64: PDF };
    return { status: 404, body: { status: 404, statusMessage: 'Not found' } };
  };
