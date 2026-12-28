import { expect, it } from 'vitest';
import { TrafficAlerts } from './traffic-alerts.js';

it('requires account spread for credential stuffing and suppresses repeat alerts during a cooldown', () => {
  const alerts = new TrafficAlerts();
  for (let attempt = 0; attempt < 25; attempt++)
    expect(alerts.shouldNotify('credential_stuffing', 25, 'same-account', 1000)).toBe(false);
  for (const account of ['second', 'third', 'fourth'])
    expect(alerts.shouldNotify('credential_stuffing', 25, account, 3000)).toBe(false);
  expect(alerts.shouldNotify('credential_stuffing', 25, 'fifth', 3000)).toBe(true);
  expect(alerts.shouldNotify('credential_stuffing', 1, 'sixth', 8888)).toBe(false);
  expect(alerts.shouldNotify('credential_stuffing', 1, 'sixth', 30 * 60_000 + 3001)).toBe(false);
});
