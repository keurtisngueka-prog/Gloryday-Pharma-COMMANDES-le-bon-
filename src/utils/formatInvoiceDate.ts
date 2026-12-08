/** Show ISO invoice dates in the French day/month/year order without timezone shifts. */
export function formatInvoiceDate(value: string): string {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || '').trim());
  if (dateOnly) return `${dateOnly[3]}/${dateOnly[2]}/${dateOnly[1]}`;

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('fr-FR', {
    timeZone: 'Africa/Libreville',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}
