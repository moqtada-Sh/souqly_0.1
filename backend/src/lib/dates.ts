/** "YYYY-MM-DD HH:MM:SS" (UTC, as the pool returns DATETIME) minus `days`, in the same format. */
export function minusDays(dateTime: string, days: number): string {
  const d = new Date(`${dateTime.slice(0, 19).replace(' ', 'T')}Z`);
  if (Number.isNaN(d.getTime())) throw new Error(`bad datetime ${dateTime}`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 19).replace('T', ' ');
}
