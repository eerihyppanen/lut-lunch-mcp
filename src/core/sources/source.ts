import type { Course, RestaurantId } from '../types.js';

/** Consecutive dates, both ends included. */
export interface DateRange {
  from: string;
  through: string;
}

/**
 * One fetched unit of a source (a week, or Yolo's whole page).
 * Dates inside `coverage` count as published: a covered date with no dishes means the
 * restaurant listed nothing that day. Dates outside it are unknown to the source.
 */
export interface SourceResult {
  days: Record<string, Course[]>;
  coverage: DateRange | null;
  /** Breaks the restaurant announced with dates; an old one can still be on the page. */
  closures?: DateRange[];
  /** Covered dates whose only content is a notice that the restaurant is closed. */
  closedDays?: string[];
}

/** Adapter between one upstream menu source and the menu service. */
export interface MenuSource {
  restaurantId: RestaurantId;
  /** How long a fetched unit stays fresh in the cache. */
  freshMs: number;
  /** One unit holds every date, so a far-off date never needs a fetch of its own. */
  singleUnit?: boolean;
  /** Cache key of the unit that contains `date`. */
  unitKey(date: string): string;
  /** Fetches and parses the unit that contains `date`. */
  fetchUnit(date: string, today: string): Promise<SourceResult>;
}
