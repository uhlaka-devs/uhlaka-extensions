/**
 * A host for a courier's extension (ADR 0079), kept in memory: the SDK's test
 * host (ADR 0095) with the courier's settings, `order` unique in `shipments`,
 * and an order to send.
 */
import { type Reply, testHost } from '@uhlaka/sdk';

export type { Reply };

export interface Order {
  id: string;
  number: number;
  state: string;
  createdAt: string;
  email: string;
  language: string;
  buyer: { name: string; email: string; phone: string; street: string; town: string; county: string; postcode: string; company: null };
  lines: { name: string; quantity: number; price: number; weight?: number }[];
  shipping: { id: string; name: string; price: number; pickup: string };
  payment: string;
  totals: { total: number };
  currency: string;
  tracking: string;
}

export const anOrder = (over: Partial<Order> = {}): Order => ({
  id: 'o1',
  number: 7,
  state: 'paid',
  createdAt: new Date().toISOString(),
  email: 'ana@example.com',
  language: 'ro',
  buyer: { name: 'Ana Pop', email: 'ana@example.com', phone: '0722000000', street: 'Str. Mare 2', town: 'Cluj-Napoca', county: 'Cluj', postcode: '400000', company: null },
  lines: [{ name: 'Mug', quantity: 2, price: 5000, weight: 400 }],
  shipping: { id: 'courier:home', name: 'Courier', price: 2000, pickup: '' },
  payment: 'transfer',
  totals: { total: 12000 },
  currency: 'RON',
  tracking: '',
  ...over,
});

/** A small PDF's first bytes, in base64, as a courier gives a label. */
export const PDF = btoa('%PDF-1.4 label');

export function courierHost(settings: Record<string, unknown>, reply: Reply, orders: Order[] = [anOrder()]) {
  const { host, rows, calls, later, files, moved } = testHost({ rows: { settings: [{ id: 's', ...settings }], shipments: [] }, unique: { shipments: ['order'] }, reply, orders: orders as unknown as Record<string, unknown>[] });
  return { host, rows, calls, later, files, moved, orders };
}
