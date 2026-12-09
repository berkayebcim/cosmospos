/** Today's date (YYYY-MM-DD) in a time zone; defaults to the device's, which is the branch's in practice. */
export function todayIn(timeZone?: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
}
