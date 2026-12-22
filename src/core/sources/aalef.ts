import { load } from 'cheerio/slim';
import { daysBetween, isValidIsoDate } from '../calendar/dates.js';
import { SourceError, type HttpClient } from '../http.js';
import { aalefAllergens } from '../normalize/allergens.js';
import { KNOWN_CODES, parseCodes } from '../normalize/codes.js';
import { dietTags } from '../normalize/diets.js';
import type { Course, Dish, LocalizedName } from '../types.js';
import type { DateRange, MenuSource, SourceResult } from './source.js';

// Yolo (Aalef). No API: the menu is scraped from the front page, which lists the next few
// serving days as "<h3>Perjantai 23.10</h3>" followed by product rows.
const PAGE_URL = 'https://www.aalef.fi/';
const DAY_HEADING = /(?:^|\s)(\d{1,2})\.(\d{1,2})(?:\.|\s|$)/;
const WEEKDAY = 'maanantai|tiistai|keskiviikko|torstai|perjantai|lauantai|sunnuntai';
// A heading that names a weekday is a day heading, whether or not its date can be read.
const WEEKDAY_HEADING = new RegExp(`^(${WEEKDAY})\\b`, 'i');
const LIGHT_SOUP = /inc\. light soup/i;

// Closures are announced by hand in two places (0.3.3 spec): a heading with the dates of a break,
// and a notice in a day's dish slot. Dates in the notices have been wrong, so only the heading's count.
const CLOSURE_NOTICE = /^(suljettu|closed)\b/i;
// "18.12.2026-10.1.2027", "18.12-10.1", "24.-26.12." with whatever is written around it.
const CLOSURE_HEADING =
  /^(\D*)(\d{1,2})\.(?:(\d{1,2})\.?)?\s*(\d{4})?\s*[-–—]\s*(\d{1,2})\.(\d{1,2})\.?\s*(\d{4})?(.*)$/s;
// Only these words may stand around the dates. Anything else ("lauantaisin", "salaattibuffet") can
// limit the closure, and calling an open restaurant closed is worse than announcing nothing.
const CLOSURE_WORD = /^(suljettu|closed|\p{L}*tauko|\p{L}*tauolla)$/iu;
const SUBJECT_WORD = /^(olemme|on|ravintola|yolo)$/i;
const ENDING_WORD = /^(hyvää|avaamme)$/i;
// The longest break seen is 59 days; anything much longer is a typo in the year.
const MAX_BREAK_DAYS = 100;

/** The page shows "23.10" without a year: pick the year that puts the date closest to today. */
export function inferYear(day: number, month: number, today: string): string {
  const year = Number(today.slice(0, 4));
  const pad = (n: number) => String(n).padStart(2, '0');
  const candidates = [year - 1, year, year + 1]
    .map((y) => `${y}-${pad(month)}-${pad(day)}`)
    .filter(isValidIsoDate);
  return candidates.reduce((best, d) =>
    Math.abs(daysBetween(today, d)) < Math.abs(daysBetween(today, best)) ? d : best,
  );
}

/**
 * The break a heading announces, e.g. "Suljettu: 18.12.2026-10.1.2027", or null when it announces
 * none or its dates make no sense. Years are often left out: the break nearest to today is meant.
 */
export function parseClosureHeading(text: string, today: string): DateRange | null {
  const match = CLOSURE_HEADING.exec(text);
  if (!match) return null;
  const [, before, fromDay, fromMonth, fromYear, throughDay, throughMonth, throughYear, after] =
    match;
  const words = (part: string) => part.split(/\P{L}+/u).filter(Boolean);
  const intro = words(before!);
  const ending = words(after!)[0];
  if (!intro.some((word) => CLOSURE_WORD.test(word))) return null;
  if (!intro.every((word) => CLOSURE_WORD.test(word) || SUBJECT_WORD.test(word))) return null;
  if (ending && !ENDING_WORD.test(ending)) return null;

  const iso = (year: string | number, month: string, day: string) =>
    `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  const startMonth = fromMonth ?? throughMonth!; // "24.-26.12."
  const thisYear = Number(today.slice(0, 4));

  const breaks = (throughYear ? [Number(throughYear)] : [thisYear - 1, thisYear, thisYear + 1])
    .map((year) => {
      const through = iso(year, throughMonth!, throughDay!);
      const sameYear = iso(fromYear ?? year, startMonth, fromDay!);
      const crossesNewYear = !fromYear && sameYear > through;
      return { from: crossesNewYear ? iso(year - 1, startMonth, fromDay!) : sameYear, through };
    })
    .filter(
      ({ from, through }) =>
        isValidIsoDate(from) &&
        isValidIsoDate(through) &&
        from <= through &&
        daysBetween(from, through) <= MAX_BREAK_DAYS,
    );
  const distance = ({ through }: DateRange) => Math.abs(daysBetween(today, through));
  return breaks.sort((a, b) => distance(a) - distance(b))[0] ?? null;
}

function splitTitle(title: string): LocalizedName {
  const slash = title.indexOf('/');
  if (slash < 0) return { fi: title.trim() || 'Menu', en: null };
  return { fi: title.slice(0, slash).trim(), en: title.slice(slash + 1).trim() || null };
}

/** Codes written in parentheses inside a dish line, e.g. "suklaakakku(L,MU)" → ["L", "MU"]. */
function codesInName(line: string): string[] {
  return [...line.matchAll(/\(([^()]+)\)/g)]
    .map((m) => parseCodes(m[1]!))
    .filter((codes) => codes.length > 0 && codes.every((c) => KNOWN_CODES.aalef.has(c)))
    .flat();
}

function parseDish(lines: string[], codes: string[], course: LocalizedName): Dish {
  const [fi = '', en, ...extras] = lines;
  const extra = extras.join(', ');
  const fiExtra = LIGHT_SOUP.test(extra) ? 'sis. kevytkeitto' : extra;
  // Name codes describe part of the dish (one item of "mousse/cake"), so they add allergen
  // evidence but never diet labels, which must hold for the whole dish.
  const nameCodes = lines.flatMap(codesInName);
  return {
    name: {
      fi: extra ? `${fi} (${fiExtra})` : fi,
      en: en ? (extra ? `${en} (${extra})` : en) : null,
    },
    tags: dietTags('aalef', codes, course),
    codes,
    allergens: aalefAllergens([...codes, ...nameCodes]),
  };
}

export function parseAalefPage(html: string, today: string): SourceResult {
  const $ = load(html);
  const days: Record<string, Course[]> = {};
  const closedDays: string[] = [];

  // The page has a menu section per Aalef restaurant, and any of them can list days or closures.
  const section = $('.pricing__section--type-menu').filter((_, el) =>
    /yolo/i.test($(el).find('.pricing__header h2').text()),
  );
  if (section.length === 0) throw new SourceError("Aalef: Yolo's menu section not found", false);
  const closures = section
    .find('.pricing__header h2')
    .toArray()
    .map((heading) => parseClosureHeading($(heading).text(), today))
    .filter((found) => found !== null);

  section.find('h3').each((_, heading) => {
    const match = DAY_HEADING.exec($(heading).text().trim());
    const headingRow = $(heading).closest('.pricing__row');
    if (!match || headingRow.length === 0) return;
    const [day, month] = [Number(match[1]), Number(match[2])];
    if (day < 1 || day > 31 || month < 1 || month > 12) return;

    const courses: Course[] = [];
    let closedNotice = false;
    headingRow
      .nextUntil('.pricing__row--type-subtitle', '.pricing__row--type-product')
      .each((__, row) => {
        const description = $(row).find('.pricing__row__description');
        description.find('br').replaceWith('\n');
        const lines = description
          .text()
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean);
        if (lines.length === 0) return;
        if (CLOSURE_NOTICE.test(lines[0]!)) {
          closedNotice = true;
          return;
        }

        const name = splitTitle($(row).find('.pricing__row__title').text());
        const codes = parseCodes($(row).find('.pricing__row__notices').text());
        // Consecutive rows with the same title belong to one course.
        let course = courses.at(-1);
        if (!course || course.name.fi !== name.fi || course.name.en !== name.en) {
          course = { name, price: null, dishes: [] };
          courses.push(course);
        }
        course.dishes.push(parseDish(lines, codes, name));
      });

    const date = inferYear(day, month, today);
    days[date] = courses;
    if (closedNotice && courses.length === 0) closedDays.push(date);
  });

  const dates = Object.keys(days).sort();
  if (dates.length === 0) {
    // During a break the page can list no days at all (summer 2024): nothing published.
    // Yolo's section is always there, so it alone proves nothing: if day headings are there but
    // unreadable, the page itself has changed.
    const dayHeadings = section
      .find('h3')
      .toArray()
      .some((h) => WEEKDAY_HEADING.test($(h).text().trim()));
    if (!dayHeadings) return { days: {}, coverage: null, closures };
    throw new SourceError('Aalef: no menu days found', false);
  }
  const coverage = { from: dates[0]!, through: dates[dates.length - 1]! };
  return { days, coverage, closures, closedDays };
}

export function createAalefSource(http: HttpClient): MenuSource {
  return {
    restaurantId: 'yolo',
    freshMs: 30 * 60_000,
    singleUnit: true,
    unitKey: () => 'aalef:page',
    async fetchUnit(_date, today) {
      return parseAalefPage(await http.getText(PAGE_URL), today);
    },
  };
}
