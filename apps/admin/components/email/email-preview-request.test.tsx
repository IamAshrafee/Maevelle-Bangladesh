import { describe, expect, it } from 'vitest';
import { buildEmailPreviewRequest } from './email-preview-request';

describe('email preview data source', () => {
  it('uses the selected sample without including a previously entered order', () => {
    expect(buildEmailPreviewRequest('fixture', 'MV-123', 'discounted')).toEqual({ fixtureKey: 'discounted' });
  });
  it('uses the selected real order without including a sample', () => {
    expect(buildEmailPreviewRequest('order', '  MV-123  ', 'discounted')).toEqual({ orderId: 'MV-123' });
  });
  it('does not silently substitute a sample when a real order is missing', () => {
    expect(() => buildEmailPreviewRequest('order', ' ', 'discounted')).toThrow('Enter an order');
  });
});
