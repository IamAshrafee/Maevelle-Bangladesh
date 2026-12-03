const date = new Intl.DateTimeFormat('en-BD', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Asia/Dhaka',
});
export function shopperDate(value: string | null) {
  return value ? date.format(new Date(value)) : '—';
}
