/** "YYYY-MM-DD HH:MM:SS" (UTC, as the pool returns DATETIME) minus `days`, in the same format. */
export function minusDays(dateTime: string, days: number): string {
  const d = new Date(`${dateTime.slice(0, 19).replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) throw new Error(`bad datetime ${dateTime}`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/**
 * Start of a window of `days` whole UTC days that ends with the day of `dateTime`: midnight of that day minus
 * (days - 1) days. The first day of a report is then a full day, not the tail of one (which would plot as a dip).
 */
export function windowStart(dateTime: string, days: number): string {
  return minusDays(`${dateTime.slice(0, 10)} 00:00:00`, days - 1);
}
