const timeZone = 'Asia/Dhaka';
const dateTime = new Intl.DateTimeFormat('en-BD', {
  timeZone,
  dateStyle: 'medium',
  timeStyle: 'short',
});
const formTime = new Intl.DateTimeFormat('sv-SE', {
  timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function formatAnnouncementDate(value: string) {
  return dateTime.format(new Date(value));
}

export function announcementDateInput(value: string | null | undefined) {
  return value ? formTime.format(new Date(value)).replace(' ', 'T') : '';
}

export function announcementDateIso(value: string) {
  // Bangladesh scheduling uses Dhaka civil time, regardless of the operator's browser timezone.
  return value ? new Date(`${value}:00+06:00`).toISOString() : null;
}
