import { expect, it, vi } from 'vitest';

import { messagingTypingBus } from './messaging-typing-bus.js';

it('scopes visitor typing to eligible Inbox viewers using the current assignment and permissions', () => {
  const organizationId = crypto.randomUUID();
  const conversationId = crypto.randomUUID();
  const owner = vi.fn();
  const assignee = vi.fn();
  const other = vi.fn();
  const anotherOrganization = vi.fn();
  const otherAccess: { membershipId: string; access: 'ASSIGNED' | 'ALL' } = {
    membershipId: 'other',
    access: 'ASSIGNED',
  };
  const unsubscribes = [
    messagingTypingBus.subscribeOrganization(
      organizationId,
      () => ({ membershipId: 'owner', access: 'ALL' }),
      owner,
    ),
    messagingTypingBus.subscribeOrganization(
      organizationId,
      () => ({ membershipId: 'assignee', access: 'ASSIGNED' }),
      assignee,
    ),
    messagingTypingBus.subscribeOrganization(organizationId, () => otherAccess, other),
    messagingTypingBus.subscribeOrganization(
      crypto.randomUUID(),
      () => ({ membershipId: 'external', access: 'ALL' }),
      anotherOrganization,
    ),
  ];
  const pulse = (assigneeMembershipId: string | null) =>
    messagingTypingBus.emit({
      organizationId,
      conversationId,
      sender: 'CONTACT',
      assigneeMembershipId,
      active: false,
    });

  try {
    pulse('assignee');
    expect(owner).toHaveBeenCalledOnce();
    expect(assignee).toHaveBeenCalledOnce();
    expect(other).not.toHaveBeenCalled();
    expect(anotherOrganization).not.toHaveBeenCalled();
    expect(owner.mock.calls[0]?.[0]).not.toHaveProperty('assigneeMembershipId');

    pulse(null);
    expect(other).toHaveBeenCalledOnce();
    otherAccess.access = 'ALL';
    pulse('assignee');
    expect(other).toHaveBeenCalledTimes(2);
  } finally {
    for (const unsubscribe of unsubscribes) unsubscribe();
  }
});
