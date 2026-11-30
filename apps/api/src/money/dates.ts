/** Adds whole months to a YYYY-MM-DD date. Due days are capped at 28 so every month has the date. */
export function addMonths(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12), nm = (total % 12) + 1;
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, 28)).padStart(2, '0')}`;
}

export function firstDueDateFor(bookingDate: Date): string {
  return addMonths(bookingDate.toISOString().slice(0, 10), 1);
}
