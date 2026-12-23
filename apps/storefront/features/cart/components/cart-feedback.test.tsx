import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { CartSnapshot } from '../types';

let mockPathname = '/checkout';
let mockSnapshot: CartSnapshot;

vi.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock('../use-cart', () => ({
  useCartSnapshot: () => mockSnapshot,
}));

vi.mock('../use-cart-observation', () => ({
  useCartObservation: vi.fn(),
}));

import { CartFeedback, GlobalCartFeedback } from './cart-feedback';

function expiredGuestSnapshot(): CartSnapshot {
  return {
    owner: 'guest',
    accountPartition: null,
    mode: 'expired',
    sync: 'idle',
    confirmed: null,
    pending: null,
    issue: {
      code: 'SESSION_EXPIRED',
      message: 'Please sign in again to see your bag. Your saved items are safe.',
      recovery: 'sign-in',
      retryAt: 0,
    },
    notice: null,
    contexts: [],
    recoveryPersisted: true,
    sessionEpoch: 0,
  } as unknown as CartSnapshot;
}

describe('CartFeedback', () => {
  beforeEach(() => {
    mockPathname = '/checkout';
    mockSnapshot = expiredGuestSnapshot();
  });

  it('never renders visible chrome above the navbar in global mode', () => {
    const html = renderToStaticMarkup(<GlobalCartFeedback />);
    expect(html).not.toContain('Start a fresh bag');
    expect(html).not.toContain('Check bag again');
    expect(html).not.toContain('Please sign in again');
    expect(html).toContain('sr-only');
  });

  it('shows honest guest session copy and compact actions on the cart page', () => {
    mockPathname = '/cart';
    const html = renderToStaticMarkup(<CartFeedback surface="page" />);
    expect(html).toContain('Previous bag session expired');
    expect(html).toContain('Your previous bag session expired.');
    expect(html).not.toContain('Please sign in again to see your bag');
    expect(html).toContain('Start a fresh bag');
    expect(html).toContain('Check bag again');
    expect(html).not.toContain('Review bag');
  });
});
