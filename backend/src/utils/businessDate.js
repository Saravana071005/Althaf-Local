export const DEFAULT_RESTAURANT_TIMEZONE = 'Asia/Kolkata';

export function resolveValidTimezone(rawTimezone) {
  const candidate = String(rawTimezone || '').trim() || DEFAULT_RESTAURANT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: candidate }).format(new Date());
    return candidate;
  } catch {
    return DEFAULT_RESTAURANT_TIMEZONE;
  }
}

/**
 * Computes YYYY-MM-DD business date string in the configured restaurant timezone.
 */
export function getRestaurantBusinessDate(now = new Date(), timezone = DEFAULT_RESTAURANT_TIMEZONE) {
  const dateObj = now instanceof Date ? now : new Date(now);
  const safeTz = resolveValidTimezone(timezone);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(dateObj);

  const year = parts.find((p) => p.type === 'year')?.value || '1970';
  const month = parts.find((p) => p.type === 'month')?.value || '01';
  const day = parts.find((p) => p.type === 'day')?.value || '01';
  return `${year}-${month}-${day}`;
}
