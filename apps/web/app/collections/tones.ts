import type { Bucket, CaseStatus } from '@/lib/collections';

/** Pill tones for the design system's .pill variants. */
export const BUCKET_TONE: Record<Bucket, 'warn' | 'bad'> = { '1-30': 'warn', '31-60': 'warn', '61-90': 'bad', '90+': 'bad' };
export const CASE_TONE: Record<CaseStatus, 'warn' | 'ok' | 'info' | 'dark'> = { OPEN: 'warn', CURED: 'ok', RESTRUCTURED: 'info', WRITTEN_OFF: 'dark' };
