/**
 * What the Courses extension's tests start from, written once (ADR 0095 d4):
 * two courses and their lessons as `host.entries` gives them, a learner, and
 * an order that bought a course.
 */
import type { Member, TraitEntry } from '@uhlaka/sdk';

const lesson = (slug: string, title: string, course: string[] = []): TraitEntry => ({ type: 'lessons', slug, address: `/lessons/${slug}/`, title, fields: course.length ? { course } : {} });

/** Pottery keeps its lessons in order; Weaving keeps none, and its lesson names it; "Glaze" names no course; "Alone" is in none. */
export const entries = (): { course: TraitEntry[]; lesson: TraitEntry[] } => ({
  course: [
    { type: 'courses', slug: 'pottery', address: '/courses/pottery/', title: 'Pottery', fields: { lessons: ['clay', 'wheel', 'glaze'] } },
    { type: 'courses', slug: 'weaving', address: '/courses/weaving/', title: 'Weaving', fields: { bought: true } },
  ],
  lesson: [lesson('wheel', 'The wheel', ['pottery']), lesson('clay', 'Clay', ['pottery']), lesson('glaze', 'Glaze'), lesson('loom', 'The loom', ['weaving']), lesson('alone', 'Alone')],
});

export const ANA: Omit<Member, 'levels'> = { id: 'v1', name: 'Ana', email: 'ana@example.com', language: 'en' };

/** Ana's order: Weaving, and a mug that is not a course. */
export const ORDER = { id: 'o1', number: 7, state: 'paid', email: 'Ana@Example.com', lines: [{ product: 'courses/weaving', quantity: 1 }, { product: 'products/mug', quantity: 1 }] };
