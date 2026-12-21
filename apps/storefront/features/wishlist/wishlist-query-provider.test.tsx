import { useQueryClient } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { WishlistQueryProvider } from './wishlist-query-provider';
import { WishlistLoading } from './components/wishlist-loading';

describe('wishlist loading', () => {
  it('does not share a query client between server renders', () => {
    const clients: unknown[] = [];
    function Probe() {
      clients.push(useQueryClient());
      return null;
    }
    renderToStaticMarkup(<WishlistQueryProvider><Probe /></WishlistQueryProvider>);
    renderToStaticMarkup(<WishlistQueryProvider><Probe /></WishlistQueryProvider>);
    expect(clients).toHaveLength(2);
    expect(clients[0]).not.toBe(clients[1]);
  });

  it('keeps a page heading on the full page and avoids a duplicate in the drawer', () => {
    const page = renderToStaticMarkup(<WishlistLoading inDrawer={false} label="Loading wishlist" />);
    const drawer = renderToStaticMarkup(<WishlistLoading inDrawer label="Loading wishlist" />);
    expect(page).toContain('<h1');
    expect(drawer).not.toContain('<h1');
    expect(page).toContain('aria-busy="true"');
    expect(drawer).toContain('aria-busy="true"');
  });
});
