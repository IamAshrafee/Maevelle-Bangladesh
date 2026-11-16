import { expect, it } from 'vitest';
import { availableCheckoutMethods } from './availability';

it('shows only recognized payment methods reported by the API', () => {
  expect(availableCheckoutMethods(['BKASH_MANUAL', 'unknown', 'BKASH_MANUAL'])).toEqual([
    'BKASH_MANUAL',
  ]);
  expect(availableCheckoutMethods(undefined)).toEqual([]);
  expect(availableCheckoutMethods([])).toEqual([]);
});
