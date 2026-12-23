import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CheckoutRecoveryCard } from './checkout-recovery-card';

describe('CheckoutRecoveryCard', () => {
  it('offers safe retry and start fresh actions for an interrupted checkout', () => {
    const html = renderToStaticMarkup(
      <CheckoutRecoveryCard
        pending
        suspended={false}
        issue={null}
        busy={false}
        cooldownSeconds={0}
        canDiscard
        onRetry={vi.fn()}
        onStartFresh={vi.fn()}
      />,
    );
    expect(html).toContain('Your previous checkout was interrupted');
    expect(html).toContain('No order was placed');
    expect(html).toContain('Try again');
    expect(html).toContain('Start fresh from bag');
    expect(html).toContain('Back to bag');
  });

  it('shows a live cooldown countdown while allowing start fresh', () => {
    const html = renderToStaticMarkup(
      <CheckoutRecoveryCard
        pending
        suspended={false}
        issue={{
          code: 'RATE_LIMITED',
          message: 'Please wait before trying this same request again.',
          retryable: true,
          retryAt: Date.now() + 18_000,
        }}
        busy={false}
        cooldownSeconds={18}
        canDiscard
        onRetry={vi.fn()}
        onStartFresh={vi.fn()}
      />,
    );
    expect(html).toContain('Wait 18s to retry');
    expect(html).toContain('Start fresh from bag');
  });

  it('hides retry for non-retryable errors even without a pending request', () => {
    const html = renderToStaticMarkup(
      <CheckoutRecoveryCard
        pending={false}
        suspended={false}
        issue={{
          code: 'NOT_FOUND',
          message: 'This review is unavailable to the current shopper. Return to your bag or product.',
          retryable: false,
          retryAt: 0,
        }}
        busy={false}
        cooldownSeconds={0}
        canDiscard={false}
        onRetry={vi.fn()}
        onStartFresh={vi.fn()}
      />,
    );
    expect(html).toContain('Could not open this checkout');
    expect(html).not.toContain('Try again');
    expect(html).not.toContain('Start fresh from bag');
    expect(html).toContain('Back to bag');
  });

  it('prompts session verification when suspended', () => {
    const html = renderToStaticMarkup(
      <CheckoutRecoveryCard
        pending={false}
        suspended
        issue={null}
        busy={false}
        cooldownSeconds={0}
        canDiscard={false}
        onRetry={vi.fn()}
        onStartFresh={vi.fn()}
      />,
    );
    expect(html).toContain('Check your checkout session');
    expect(html).toContain('Check session');
  });
});
