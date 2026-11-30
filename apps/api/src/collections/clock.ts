import { Injectable } from '@nestjs/common';

const MANILA_OFFSET_MS = 8 * 3_600_000; // Asia/Manila is UTC+8 all year (no daylight saving)

/** Wall clock for contact rules. Injectable so tests can fix the time. */
@Injectable()
export class CollectionsClock {
  now(): Date { return new Date(); }
}

/** Hour (0–23) and calendar day (YYYY-MM-DD) in Asia/Manila. */
export function manila(d: Date): { hour: number; day: string } {
  const local = new Date(d.getTime() + MANILA_OFFSET_MS);
  return { hour: local.getUTCHours(), day: local.toISOString().slice(0, 10) };
}

/** Contact rules (PRD CLX-006): calls only 08:00–20:00 Asia/Manila, at most MAX_CALLS_PER_DAY per case. */
export const CONTACT_START_HOUR = 8;
export const CONTACT_END_HOUR = 20;
export const MAX_CALLS_PER_DAY = 3;

export function withinContactHours(d: Date): boolean {
  const { hour } = manila(d);
  return hour >= CONTACT_START_HOUR && hour < CONTACT_END_HOUR;
}
