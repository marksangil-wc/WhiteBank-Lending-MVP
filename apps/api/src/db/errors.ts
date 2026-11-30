import { QueryFailedError } from 'typeorm';

/** True when PostgreSQL rejected a write because of a unique constraint (SQLSTATE 23505). */
export function isUniqueViolation(e: unknown): boolean {
  return e instanceof QueryFailedError && (e as QueryFailedError & { code?: string }).code === '23505';
}
