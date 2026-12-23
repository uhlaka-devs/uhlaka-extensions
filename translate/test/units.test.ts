/** What a message is, and when a translation of it may be kept. */
import { describe, expect, test } from 'bun:test';
import { flat, markOf, problemOf, readCsv, same, sectionOf, tidy, type Unit, unitsOf, valuesIn } from '../units.ts';

const one = (english: string): Unit => ({ id: 'k', english: { '': english }, forms: [''] });
const said = (english: string, text: string): string => problemOf(one(english), { '': text });

describe('messages', () => {
  test('a number\'s message is one, with the forms its language needs, and a zero of its own', () => {
    const english = { 'admin.a.title': 'Title', 'admin.a.n_zero': 'None', 'admin.a.n_one': '1 page', 'admin.a.n_other': '{count} pages', 'admin.a.step_one': 'First step', 'admin.a.blank': '' };
    expect(unitsOf('core', english, 'ro').map((u) => [u.id, u.forms])).toEqual([
      ['admin.a.title', ['']],
      ['admin.a.n', ['zero', 'one', 'few', 'other']],
      ['admin.a.step_one', ['']],
    ]);
    // An extension's words are their own keys: one that ends in _other is no plural.
    expect(unitsOf('bookings', { a_one: 'a_one', a_other: 'a_other' }, 'fr')).toHaveLength(2);
    expect(sectionOf('core', 'admin.shop.orders.title')).toBe('admin.shop');
    expect(sectionOf('bookings', 'Pay. Now')).toBe('');
  });

  test('is translated once every form is', () => {
    const [unit] = unitsOf('core', { n_one: '1 page', n_other: '{count} pages' }, 'en');
    expect(valuesIn(unit!, { n_one: 'o pagină' })).toBeNull();
    expect(valuesIn(unit!, { n_one: 'a', n_other: '{count} b' })).toEqual({ one: 'a', other: '{count} b' });
    expect(flat({ a: { b: 'x', c: { d: 'y' } }, e: 3 })).toEqual({ 'a.b': 'x', 'a.c.d': 'y' });
  });
});

describe('a translation is kept only when it fits', () => {
  test('places, addresses and tags', () => {
    expect(said('Hello, {name}', 'Bonjour, {name}')).toBe('');
    expect(said('Hello, {name}', 'Bonjour')).toContain('must keep {name}');
    expect(said('Hello, {name}', 'Bonjour, {nom}')).toContain('has {nom}');
    expect(said('Hello', '  ')).toContain('empty');
    expect(said('Hello', 'x'.repeat(300))).toContain('longer');
    expect(said('See our site', 'Voir https://spam.test/x')).toContain('web address');
    expect(said('Like https://shop.example.com', 'Comme https://boutique.exemple.fr')).toBe('');
    expect(said('Hello', '<script>x</script>')).toContain('tags');
    expect(said('Restore <file>', 'Restaurer <fichier>')).toBe('');
  });

  test('a form may say the number in words, never the general one', () => {
    const [unit] = unitsOf('core', { n_one: '{count} page of {all}', n_other: '{count} pages of {all}' }, 'fr');
    expect(problemOf(unit!, { one: 'une page sur {all}', many: '{count} de pages sur {all}', other: '{count} pages sur {all}' })).toBe('');
    expect(problemOf(unit!, { one: 'une page sur {all}', many: '{count} de pages sur {all}', other: 'des pages sur {all}' })).toContain('“other” must keep {count}');
    expect(problemOf(unit!, { one: 'une page', many: '{count} sur {all}', other: '{count} pages sur {all}' })).toContain('“one” must keep {all}');
  });

  test('keeps the spaces the English begins and ends with, and one kind of line end', () => {
    expect(tidy(one(' and '), { '': 'et\r\n' })).toEqual({ '': ' et ' });
    expect(tidy(one('a'), {})).toEqual({ '': '' });
    expect(same({ '': 'a ' }, { '': 'a' })).toBe(true);
    expect(same(null, { '': 'a' })).toBe(false);
    expect(markOf({ '': ' a' })).toBe(markOf({ '': 'a' }));
    expect(markOf({ '': 'a' })).not.toBe(markOf({ '': 'b' }));
  });
});

test('the glossary\'s CSV, with commas, quotes and line ends inside quotes', () => {
  expect(readCsv('source,target\r\npage,page\n"a ""b"", c","d\ne"\n\nlast,x')).toEqual([
    { source: 'page', target: 'page' },
    { source: 'a "b", c', target: 'd\ne' },
    { source: 'last', target: 'x' },
  ]);
});
