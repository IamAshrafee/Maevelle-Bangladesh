export function buildEmailPreviewRequest(
  mode: 'fixture' | 'order',
  orderId: string,
  fixtureKey: string,
): { orderId: string } | { fixtureKey: string } {
  if (mode === 'order') {
    const trimmed = orderId.trim();
    if (!trimmed) throw new Error('Enter an order number or ID to preview a real order.');
    return { orderId: trimmed };
  }
  if (!fixtureKey) throw new Error('Choose a sample to preview.');
  return { fixtureKey };
}
