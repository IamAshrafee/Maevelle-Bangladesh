import { describe, expect, it } from 'vitest';
import { createEmailRateLimiter } from './email-rate-limiter.js';

describe('email rate limiter', () => {
  it('paces sequential and concurrent calls at the configured interval with a fake clock', async () => {
    let clock = 10_000;
    const sleeps: number[] = [];
    const limiter = createEmailRateLimiter({
      maxPerSecond: 2, // 500ms spacing
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    });

    await Promise.all([limiter.acquire(), limiter.acquire(), limiter.acquire()]);
    expect(limiter.minIntervalMs).toBe(500);
    expect(sleeps).toEqual([500, 500]);
  });

  it('pushes subsequent slots forward when deferUntilRetryAfter is called', async () => {
    let clock = 50_000;
    const sleeps: number[] = [];
    const limiter = createEmailRateLimiter({
      maxPerSecond: 5, // 200ms spacing
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    });

    await limiter.acquire(); // immediate, nextAllowedAt = 50200
    limiter.deferUntilRetryAfter(3); // nextAllowedAt = 53000
    await limiter.acquire();
    expect(sleeps).toEqual([3000]);
  });

  it('stops waiting promptly when disposed during shutdown', async () => {
    const limiter = createEmailRateLimiter({ maxPerSecond: 1 });
    await limiter.acquire();
    const pending = limiter.acquire();
    limiter.dispose();
    await expect(pending).resolves.toBeUndefined();
  });
});
