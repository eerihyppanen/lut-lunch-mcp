import { describe, expect, it, vi } from 'vitest';
import { SourceError, type HttpClient } from '../../../src/core/http.js';
import { CachedLoader, MemoryCacheStore } from '../../../src/core/cache.js';
import { toHistoryDay } from '../../../src/core/history/snapshot.js';
import { LiveMenuService } from '../../../src/core/menu-service.js';
import {
  createAalefSource,
  inferYear,
  parseAalefPage,
  parseClosureHeading,
} from '../../../src/core/sources/aalef.js';
import { closedYoloService } from '../../helpers/fixture-service.js';
import { fixtureText } from '../../helpers/fixtures.js';

const html = fixtureText('aalef/2026-10-23.html');
const closedHtml = fixtureText('aalef/2026-12-22-closed.html');
const YEAR_END = { from: '2026-12-18', through: '2027-01-10' };

/** A menu section as the page builds it: header headings, then one day with its product rows. */
function section(headings: string[], rows: [title: string, description: string][]): string {
  const products = rows.map(
    ([title, description]) =>
      '<div class="pricing__row pricing__row--type-product">' +
      `<span class="pricing__row__title">${title}</span>` +
      `<div class="pricing__row__description"><p>${description}</p></div></div>`,
  );
  const day =
    '<div class="pricing__row pricing__row--type-subtitle"><h3>Perjantai 18.12</h3></div>';
  return (
    '<div class="pricing__section pricing__section--type-menu"><div class="pricing__header">' +
    `${headings.map((h) => `<h2>${h}</h2>`).join('')}</div>` +
    `<div class="pricing__rows">${rows.length ? day : ''}${products.join('')}</div></div>`
  );
}
const page = (headings: string[], rows: [title: string, description: string][]) =>
  section(['Ravintola YOLO', ...headings], rows);

// A page that lists no days and gives no dates for a closure: nothing is known, nothing is claimed.
const CLOSED =
  '<html><body><div class="pricing__section pricing__section--type-menu">' +
  '<div class="pricing__header"><h2>Ravintola YOLO</h2></div><div class="pricing__rows">' +
  '<div class="pricing__row pricing__row--type-subtitle"><h3>Suljettu joulun ajan</h3></div>' +
  '</div></div></body></html>';

describe('parseAalefPage', () => {
  it('parses listed days including Saturday', () => {
    const r = parseAalefPage(html, '2026-10-23');
    expect(Object.keys(r.days)).toEqual(['2026-10-23', '2026-10-24', '2026-10-26', '2026-10-27']);
    expect(r.coverage).toEqual({ from: '2026-10-23', through: '2026-10-27' });
    expect(r.days['2026-10-24']!.map((c) => c.name.en)).toEqual(['Vegetarian', 'Home made']);
    expect(r.days['2026-10-26']!.map((c) => c.name.fi)).toEqual([
      'Kasvisruoka',
      'Kotoisia makuja',
      'Kokin suositus',
      'Salaattibuffet',
      'Puuro',
      'Jälkiruoka',
    ]);
  });

  it('parses dishes, codes, tags and partial allergens', () => {
    const fri = parseAalefPage(html, '2026-10-23').days['2026-10-23']!;
    const soup = fri.find((c) => c.name.en === 'Soup')!.dishes[0]!;
    expect(soup.name).toEqual({ fi: 'Lohikeitto', en: 'Salmon soup' });
    expect(soup.codes).toEqual(['L', 'G', '+']);
    expect(soup.tags).toEqual(['gluten_free', 'lactose_free', 'low_lactose']);
    const veg = fri[0]!.dishes[0]!;
    expect(veg.tags).toEqual(['vegan', 'vegetarian', 'milk_free', 'lactose_free', 'low_lactose']);
    const homemade = fri[1]!.dishes[0]!;
    expect(homemade.allergens).toMatchObject({ coverage: 'partial', contains: ['egg'] });
    const salad = fri.find((c) => c.name.en === 'Salad buffet')!.dishes[0]!;
    expect(salad.name).toEqual({
      fi: 'Talon salaatti (sis. kevytkeitto)',
      en: 'Salad buffet (Inc. light soup)',
    });
  });

  it('reads allergen codes written inside a dish name', () => {
    // Row codes are "L,G"; the name adds "(L,MU)" for the chocolate cake (egg).
    const fri = parseAalefPage(html, '2026-10-23').days['2026-10-23']!;
    const dessert = fri.find((c) => c.name.en === 'Dessert')!.dishes[0]!;
    expect(dessert.name.en).toBe('Chocolate mousse/chocolate cake (L,MU)');
    expect(dessert.allergens.contains).toEqual(['egg']);
    expect(dessert.tags).toEqual(['gluten_free', 'lactose_free', 'low_lactose']); // from row codes only
  });

  it('reads a menu section without dated headings as nothing published', () => {
    expect(parseAalefPage(CLOSED, '2026-12-23')).toEqual({
      days: {},
      coverage: null,
      closures: [],
    });
  });

  it('reports day headings it cannot read as a source error, not as closed (final review)', () => {
    // The real page always has a second menu section ("Päivittäin tarjolla…"), so a changed
    // date format must not pass for a closed restaurant.
    const changed = html.replace(
      /<h3>(Maanantai|Tiistai|Keskiviikko|Torstai|Perjantai|Lauantai|Sunnuntai) (\d{1,2})\.(\d{1,2})<\/h3>/g,
      '<h3>$1 $2/$3</h3>',
    );
    expect(changed).not.toBe(html);
    expect(() => parseAalefPage(changed, '2026-10-23')).toThrow(SourceError);
  });

  it('throws when no day headings exist', () => {
    expect(() => parseAalefPage('<html><body><h3>Hello</h3></body></html>', '2026-10-23')).toThrow(
      SourceError,
    );
  });
});

describe('parseClosureHeading', () => {
  // Headings from the live page and archived copies (0.3.3 spec); "Joulutauko" is from its news.
  it.each([
    ['Suljettu: 18.12.2026-10.1.2027', '2026-12-22', YEAR_END],
    ['Suljettu 20.12-6.1.2025', '2024-12-23', { from: '2024-12-20', through: '2025-01-06' }],
    ['SULJETTU: 19.6-11.8.2024', '2024-07-16', { from: '2024-06-19', through: '2024-08-11' }],
    [
      'Olemme kesätauolla:  12.6-9.8.2026',
      '2026-07-19',
      { from: '2026-06-12', through: '2026-08-09' },
    ],
    ['Joulutauko 18.12. – 10.1.', '2026-12-22', YEAR_END],
    ['Joulutauko 18.12. – 10.1.', '2027-01-05', YEAR_END],
    ['Suljettu 24.-26.12.2026', '2026-12-22', { from: '2026-12-24', through: '2026-12-26' }],
    ['Suljettu 24.–26.12.', '2026-12-22', { from: '2026-12-24', through: '2026-12-26' }],
    ['Suljettu/Closed 18.12-10.1, avaamme 11.1.2027', '2026-12-22', YEAR_END],
    // Christmas 2024 had this greeting in the next heading.
    [
      'Suljettu 20.12-6.1.2025 Hyvää joulua ja onnellista uuttavuotta.',
      '2024-12-23',
      { from: '2024-12-20', through: '2025-01-06' },
    ],
  ])('reads "%s" on %s', (text, today, expected) => {
    expect(parseClosureHeading(text, today)).toEqual(expected);
  });

  it.each([
    ['no closure word', 'Ravintola YOLO'],
    ['no dates', 'Suljettu'],
    ['opening hours', 'Lounas 10.30-16.00'],
    ['one weekday only', 'Suljettu lauantaisin 1.9-30.11.2026'],
    ['an abbreviated weekday', 'Suljettu la 1.10-31.12.2026'],
    ['weekends only', 'Suljettu viikonloppuisin 1.6-31.8.2026'],
    ['weekends only, after the dates', 'Suljettu 1.6-31.8.2026 viikonloppuisin'],
    ['evenings only', 'Iltaisin suljettu 1.12-31.12.2026'],
    ['part of the restaurant', 'Salaattibuffet suljettu 1.12-31.12.2026'],
    ['another restaurant', 'Ravintola Parempi suljettu 1.12-31.12.2026'],
    ['open dates first', 'Avoinna 21.12-23.12, suljettu 24.12-10.1'],
    ['dates that do not exist', 'Suljettu: 30.2-31.2.2026'],
    ['an end before its start', 'Suljettu: 10.1.2027-18.12.2026'],
    ['a year too long', 'Suljettu: 18.12.2026-10.1.2028'],
  ])('ignores a heading with %s', (_, text) => {
    expect(parseClosureHeading(text, '2026-12-22')).toBeNull();
  });
});

describe('closures on the page', () => {
  it('reads the real closed page', () => {
    expect(parseAalefPage(closedHtml, '2026-12-22')).toEqual({
      days: { '2026-12-18': [] },
      coverage: { from: '2026-12-18', through: '2026-12-18' },
      closures: [YEAR_END],
      closedDays: ['2026-12-18'],
    });
  });

  it('has no personal data in the fixture', () => {
    expect(closedHtml).not.toMatch(/@|puh\.|vastaava/i);
  });

  it('finds no closure while Yolo is open', () => {
    const r = parseAalefPage(html, '2026-10-23');
    expect(r.closures).toEqual([]);
    expect(r.closedDays).toEqual([]);
  });

  it.each([
    ['.', 'Suljettu,Closed'],
    ['Kasvisruoka/Vegetarian', 'Suljettu Hyvää vappua!'],
    ['Kasvisruoka/Vegetarian', 'Suljettu, hyvää juhannusta!/Closed, happy midsummer!'],
    [
      'Kasvisruoka/Vegetarian',
      'Suljettu/Closed. Avaamme 7.1.2024<br>\nHyvää joulua ja onnellista uuttavuotta.',
    ],
    ['Kasvisruoka/Vegetarian', 'Suljettu, avaamme taas 10.8<br>\nClosed, We will reopen on 10.8.'],
  ])('reads a notice under "%s" as a closed day, not a dish: %s', (title, notice) => {
    const r = parseAalefPage(page([], [[title, notice]]), '2026-12-18');
    expect(r.days).toEqual({ '2026-12-18': [] });
    expect(r.closedDays).toEqual(['2026-12-18']);
    expect(r.closures).toEqual([]); // dates come only from the heading
  });

  it('keeps real dishes next to a notice', () => {
    const rows: [string, string][] = [
      ['Kasvisruoka', 'Suljettu klo 13'],
      ['Keitto', 'Lohikeitto'],
    ];
    const r = parseAalefPage(page([], rows), '2026-12-18');
    const dishes = r.days['2026-12-18']!.flatMap((c) => c.dishes.map((d) => d.name.fi));
    expect(dishes).toEqual(['Lohikeitto']);
    expect(r.closedDays).toEqual([]);
  });

  it('reads a break without any day headings', () => {
    expect(parseAalefPage(page(['SULJETTU: 19.6-11.8.2024'], []), '2024-07-16')).toEqual({
      days: {},
      coverage: null,
      closures: [{ from: '2024-06-19', through: '2024-08-11' }],
    });
  });

  it("ignores another restaurant's closure (review focus)", () => {
    const parempi = section(['Ravintola Parempi', 'Suljettu: 18.12.2026-10.1.2027'], []);
    const r = parseAalefPage(page([], [['Keitto', 'Lohikeitto']]) + parempi, '2026-12-18');
    expect(r.closures).toEqual([]);
    expect(r.days['2026-12-18']).toHaveLength(1);
  });

  it("does not read another restaurant's days as Yolo's (final review)", () => {
    const lunch = page([], [['Keitto', 'Lohikeitto']]);
    const closedElsewhere = section(['Ravintola Parempi'], [['Lounas', 'Suljettu']]);
    const open = parseAalefPage(lunch + closedElsewhere, '2026-12-18');
    expect(open.days['2026-12-18']).toHaveLength(1);
    expect(open.closedDays).toEqual([]);

    // In July 2023 another restaurant came first on the page and listed its own days.
    const closed = page([], [['Keitto', 'Suljettu']]);
    const lunchElsewhere = section(['Ravintola Laseri'], [['Lounas', 'Lihapullat']]);
    expect(parseAalefPage(lunchElsewhere + closed, '2026-12-18').days).toEqual({
      '2026-12-18': [],
    });
    const nothingListed = page([], []);
    expect(parseAalefPage(lunchElsewhere + nothingListed, '2026-12-18').days).toEqual({});
  });

  it("reports a page without Yolo's section as a source error (final review)", () => {
    const lunchElsewhere = section(['Ravintola Laseri'], [['Lounas', 'Lihapullat']]);
    expect(() => parseAalefPage(lunchElsewhere, '2026-12-18')).toThrow(SourceError);
  });

  it('reads every announced break, so an old heading cannot hide a new one (final review)', () => {
    const headings = ['Olemme kesätauolla: 12.6-9.8.2026', 'Suljettu: 18.12.2026-10.1.2027'];
    expect(parseAalefPage(page(headings, []), '2026-12-22').closures).toEqual([
      { from: '2026-06-12', through: '2026-08-09' },
      YEAR_END,
    ]);
  });

  it('still reads the menu under a bad closure heading (review focus)', () => {
    const r = parseAalefPage(
      page(['Suljettu: 30.2-31.2.2026'], [['Keitto', 'Lohikeitto']]),
      '2026-12-18',
    );
    expect(r.closures).toEqual([]);
    expect(r.days['2026-12-18']).toHaveLength(1);
  });
});

describe('inferYear', () => {
  it('infers the year across New Year', () => {
    expect(inferYear(2, 1, '2026-12-30')).toBe('2027-01-02');
    expect(inferYear(30, 12, '2027-01-02')).toBe('2026-12-30');
    expect(inferYear(23, 10, '2026-10-23')).toBe('2026-10-23');
  });
});

describe('a closed Yolo (review focus)', () => {
  it('reports it as not published yet, recorded as nothing listed', async () => {
    const at = new Date('2026-12-23T09:00:00Z');
    const service = new LiveMenuService({
      sources: [createAalefSource({ getText: () => Promise.resolve(CLOSED), getJson: vi.fn() })],
      loader: new CachedLoader(new MemoryCacheStore(), () => at.getTime()),
      now: () => at,
    });
    const rows = await service.getDays(['2026-12-23'], ['yolo']);
    expect(rows[0]!.status).toEqual({ kind: 'no_menu', reason: 'not_published_yet' });
    expect(toHistoryDay('2026-12-23', rows, 'T', 'x').restaurants[0]!.status).toEqual({
      kind: 'no_menu',
      reason: 'none_listed',
    });
  });

  it('is closed on every day of the break, and not after it', async () => {
    const service = closedYoloService('2026-12-22T09:00:00Z');
    const during = [
      '2026-12-18', // the day whose dish slot holds the notice
      '2026-12-22', // today
      '2026-12-25', // a public holiday
      '2026-12-27', // a Sunday
      '2027-01-08', // more than 14 days ahead
      '2027-01-10', // the last day
    ];
    const rows = await service.getDays([...during, '2027-01-11'], ['yolo']);
    expect(rows.map((r) => [r.date, r.status])).toEqual([
      ...during.map((date) => [date, { kind: 'no_menu', reason: 'none_listed', closed: YEAR_END }]),
      ['2027-01-11', { kind: 'no_menu', reason: 'not_published_yet' }],
    ]);
  });

  it('is still closed after New Year, with the same dates (review focus)', async () => {
    const rows = await closedYoloService('2027-01-05T09:00:00Z').getDays(['2027-01-05'], ['yolo']);
    expect(rows[0]!.status).toEqual({ kind: 'no_menu', reason: 'none_listed', closed: YEAR_END });
  });
});

describe('createAalefSource', () => {
  it('fetches the front page as a single unit', async () => {
    const getText = vi.fn(() => Promise.resolve(html));
    const http: HttpClient = { getJson: vi.fn(), getText };
    const source = createAalefSource(http);
    expect(source.restaurantId).toBe('yolo');
    expect(source.unitKey('2026-10-19')).toBe('aalef:page');
    expect(source.unitKey('2026-11-02')).toBe('aalef:page');
    const r = await source.fetchUnit('2026-10-23', '2026-10-23');
    expect(getText).toHaveBeenCalledWith('https://www.aalef.fi/');
    expect(r.coverage).toEqual({ from: '2026-10-23', through: '2026-10-27' });
  });
});
