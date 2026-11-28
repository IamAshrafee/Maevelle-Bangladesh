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

function announcementDateIso(value: string) {
  // Bangladesh scheduling uses Dhaka civil time, regardless of the operator's browser timezone.
  return value ? new Date(`${value}:00+06:00`).toISOString() : null;
}

export function announcementWindow(startsAt: string | null, endsAt: string) {
  const start = announcementDateIso(startsAt ?? '');
  const end = announcementDateIso(endsAt);
  const now = Date.now();
  if (startsAt !== null && (!start || Date.parse(start) <= now)) {
    throw new Error('Choose a future start time in Bangladesh time.');
  }
  if (end && Date.parse(end) <= (start ? Date.parse(start) : now)) {
    throw new Error('Choose an end time after the start.');
  }
  return { startsAt: start, endsAt: end };
}
