import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';
import { AnnouncementBar } from './announcement-bar';
import { readPublishedAnnouncements } from './published-announcements';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

it('includes the first published message in the initial HTML and reserves room for the other messages', () => {
  const messages = readPublishedAnnouncements([
    {
      id: 'first',
      text: 'New arrivals',
      link: { label: 'Shop now', href: '/new-arrivals' },
      endsAt: null,
    },
    { id: 'second', text: 'নতুন কালেকশন এখন পাওয়া যাচ্ছে', link: null, endsAt: null },
  ]);
  const html = renderToStaticMarkup(<AnnouncementBar messages={messages} />);
  expect(html).toContain('aria-label="Store announcements"');
  expect(html).toContain('<a class=');
  expect(html).toContain('href="/new-arrivals"');
  expect(html).toContain('aria-hidden="true" inert="" class="col-start-1 row-start-1');
  expect(html).toContain('aria-label="Next announcement"');
  expect(renderToStaticMarkup(<AnnouncementBar messages={messages.slice(0, 1)} />)).not.toContain(
    'Next announcement',
  );
});

it('omits the strip for unavailable data and drops invalid links without dropping the message', () => {
  expect(
    renderToStaticMarkup(<AnnouncementBar messages={readPublishedAnnouncements(undefined)} />),
  ).toBe('');
  expect(
    readPublishedAnnouncements([
      {
        id: 'safe-text',
        text: 'Read our update',
        link: { label: 'Read', href: '//example.com' },
        endsAt: null,
      },
      { id: 'broken-schedule', text: 'Broken schedule', link: null, endsAt: 'invalid' },
    ]),
  ).toEqual([{ id: 'safe-text', text: 'Read our update', link: null, endsAt: null }]);
});
