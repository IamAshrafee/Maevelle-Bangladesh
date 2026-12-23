import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';

vi.mock('next/navigation', () => ({
  usePathname: () => '/shop',
  useRouter: () => ({ push: vi.fn() }),
}));

import { MobileNavbar } from './mobile-navbar';

describe('mobile shopping bag trigger', () => {
  it('reports whether its dialog is open and exposes the item count once', () => {
    const render = (open: boolean) =>
      renderToString(<MobileNavbar cartCount={2} onOpenCart={() => {}} cartOpen={open} />);
    const closed = render(false);
    const opened = render(true);
    expect(closed).toMatch(
      /aria-label="View shopping bag \(2 items\)"[^>]*aria-haspopup="dialog"[^>]*aria-expanded="false"/,
    );
    expect(opened).toMatch(
      /aria-label="View shopping bag \(2 items\)"[^>]*aria-haspopup="dialog"[^>]*aria-expanded="true"/,
    );
    expect(opened).toContain('motion-safe:transition-transform');
    expect(closed).toContain('data-scroll-hidden="false"');
    expect(closed).toContain('translate-y-0');
    expect(closed).toContain('transition-[translate,opacity');
    expect(closed).toContain('duration-[320ms]');
  });
});
