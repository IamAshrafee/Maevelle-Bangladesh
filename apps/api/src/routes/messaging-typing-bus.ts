export interface TypingEventPayload {
  readonly conversationId: string;
  readonly sender: 'STAFF' | 'CONTACT';
  readonly name: string | null;
  readonly active: boolean;
  readonly expiresAt: string;
}

type Listener = (event: TypingEventPayload) => void;
type ContactListener = (event: TypingEventPayload, assigneeMembershipId: string | null) => void;
type TypingAudience = { membershipId: string; access: 'ALL' | 'ASSIGNED' };

const TYPING_TTL_MS = 4_500;
const MAX_STATE_ENTRIES = 5_000;

/**
 * Ephemeral, in-memory typing indicator bus. Zero database reads or writes.
 * Events auto-expire after 4.5s on both sender timeout and receiver UI.
 */
class MessagingTypingBus {
  private readonly orgListeners = new Map<string, Set<ContactListener>>();
  private readonly conversationListeners = new Map<string, Set<Listener>>();
  private readonly lastEmit = new Map<string, number>();

  public emit(
    input: {
      readonly organizationId: string;
      readonly conversationId: string;
      readonly name?: string | null;
      readonly active: boolean;
    } & (
      | { readonly sender: 'STAFF' }
      | { readonly sender: 'CONTACT'; readonly assigneeMembershipId: string | null }
    ),
  ): void {
    const now = Date.now();
    const throttleKey = `${input.conversationId}:${input.sender}`;
    if (this.lastEmit.size > MAX_STATE_ENTRIES) {
      for (const [key, timestamp] of this.lastEmit) {
        if (now - timestamp > 30_000) this.lastEmit.delete(key);
      }
    }
    if (input.active) {
      const previous = this.lastEmit.get(throttleKey) ?? 0;
      if (now - previous < 1_500) return;
      this.lastEmit.set(throttleKey, now);
    } else {
      this.lastEmit.delete(throttleKey);
    }

    const payload: TypingEventPayload = {
      conversationId: input.conversationId,
      sender: input.sender,
      name: input.name ? input.name.trim().slice(0, 40) : null,
      active: input.active,
      expiresAt: new Date(now + TYPING_TTL_MS).toISOString(),
    };

    if (input.sender === 'CONTACT') {
      const listeners = this.orgListeners.get(input.organizationId);
      if (listeners)
        for (const listener of listeners) listener(payload, input.assigneeMembershipId);
    } else {
      const listeners = this.conversationListeners.get(input.conversationId);
      if (listeners) for (const listener of listeners) listener(payload);
    }
  }

  public subscribeOrganization(
    organizationId: string,
    audience: () => TypingAudience,
    listener: Listener,
  ): () => void {
    const deliver: ContactListener = (event, assigneeMembershipId) => {
      const { membershipId, access } = audience();
      if (
        access === 'ALL' ||
        assigneeMembershipId === null ||
        assigneeMembershipId === membershipId
      )
        listener(event);
    };
    let set = this.orgListeners.get(organizationId);
    if (!set) {
      set = new Set();
      this.orgListeners.set(organizationId, set);
    }
    set.add(deliver);
    return () => {
      set?.delete(deliver);
      if (set && set.size === 0) this.orgListeners.delete(organizationId);
    };
  }

  public subscribeConversation(conversationId: string, listener: Listener): () => void {
    let set = this.conversationListeners.get(conversationId);
    if (!set) {
      set = new Set();
      this.conversationListeners.set(conversationId, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) this.conversationListeners.delete(conversationId);
    };
  }
}

export const messagingTypingBus = new MessagingTypingBus();
