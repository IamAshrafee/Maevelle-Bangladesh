import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const navigation = vi.hoisted(() => ({ pending: false }));
vi.mock('next/link', () => ({ useLinkStatus: () => navigation }));

import { LinkPending } from './link-pending';

describe('link navigation feedback', () => {
  it('only shows a status while the link is navigating', () => {
    navigation.pending = false;
    expect(renderToStaticMarkup(<LinkPending label="Opening category…" />)).toBe('');
    navigation.pending = true;
    const html = renderToStaticMarkup(<LinkPending label="Opening category…" />);
    expect(html).toContain('role="status"');
    expect(html).toContain('Opening category…');
  });
});
