import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  beginTopProgressActivity,
  endTopProgressActivity,
  hasTopProgressActivity,
  subscribeTopProgressActivity,
  TopProgressActivity,
} from './navigation-progress-store';

describe('navigation progress activity store', () => {
  it('ref-counts concurrent background tasks and notifies subscribers on state transitions', () => {
    const listener = vi.fn();
    const unsubscribe = subscribeTopProgressActivity(listener);

    expect(hasTopProgressActivity()).toBe(false);

    beginTopProgressActivity('cart-refresh');
    expect(hasTopProgressActivity()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(1);

    // Duplicate registration of the same token is a no-op.
    beginTopProgressActivity('cart-refresh');
    expect(listener).toHaveBeenCalledTimes(1);

    beginTopProgressActivity('checkout-quote');
    expect(hasTopProgressActivity()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(2);

    // Ending one task while another is active keeps the global bar running.
    endTopProgressActivity('cart-refresh');
    expect(hasTopProgressActivity()).toBe(true);
    expect(listener).toHaveBeenCalledTimes(3);

    // Releasing an unknown token is a no-op.
    endTopProgressActivity('cart-refresh');
    expect(listener).toHaveBeenCalledTimes(3);

    endTopProgressActivity('checkout-quote');
    expect(hasTopProgressActivity()).toBe(false);
    expect(listener).toHaveBeenCalledTimes(4);

    unsubscribe();
  });

  it('renders only an accessible live announcement with no duplicate local progress bar', () => {
    const activeHtml = renderToStaticMarkup(
      <TopProgressActivity
        active
        activeLabel="Checking latest prices and stock…"
        doneLabel="Bag prices and stock are up to date."
      />,
    );
    expect(activeHtml).toContain('Checking latest prices and stock…');
    expect(activeHtml).toContain('role="status"');
    expect(activeHtml).not.toContain('activity-bar-fill');
    expect(activeHtml).not.toContain('h-[2.5px]');

    const idleHtml = renderToStaticMarkup(
      <TopProgressActivity active={false} activeLabel="Checking latest prices and stock…" />,
    );
    expect(idleHtml).not.toContain('Checking latest prices and stock…');
    expect(idleHtml).not.toContain('activity-bar-fill');
  });
});
