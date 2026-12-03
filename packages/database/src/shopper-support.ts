import { sql, type Kysely } from 'kysely';
import type {
  ShopperSupportCase,
  ShopperSupportCategory,
  ShopperSupportStatus,
} from '@maevelle/contracts';
import type { DatabaseSchema } from './index.js';
import { appendAuditEvent } from './platform.js';
import { shopperSecurityTransaction, type ShopperSecurityOwner } from './shopper-security.js';
import { CheckoutError } from './checkout/types.js';
import { CustomerDomainError } from './customers.js';

type Db = Kysely<DatabaseSchema>;
type Actor = { organizationId: string; actorId: string };
const columns = sql`record.id::text,record.status,record.category,record.reason,record.resolution,record.version::text,
  record.due_at::text as "dueAt",record.created_at::text as "createdAt",record.updated_at::text as "updatedAt",
  record.assigned_membership_id::text as "assignedMembershipId",assigned.display_name as "assigneeName",
  record.conversation_id::text as "conversationId",record.order_id::text as "orderId"`;

export async function recordShopperSupportConversation(
  db: Db,
  owner: ShopperSecurityOwner,
  conversationId: string,
  orderId?: string,
) {
  return shopperSecurityTransaction(db, owner, false, async (tx) => {
    const conversation = (
      await sql<{
        customer_id: string | null;
        identity_id: string;
      }>`select contact.customer_id,record.contact_identity_id identity_id
      from messaging.conversations record join messaging.contacts contact
        on contact.organization_id=record.organization_id and contact.id=record.contact_id
      where record.organization_id=${owner.organizationId}::uuid and record.id=${conversationId}::uuid
      for update of contact`.execute(tx)
    ).rows[0];
    const conflictingCase =
      conversation &&
      (await sql`select 1 from customers.shopper_support_cases support
      join messaging.conversations active on active.organization_id=support.organization_id and active.id=support.conversation_id
      where support.organization_id=${owner.organizationId}::uuid and active.contact_identity_id=${conversation.identity_id}::uuid
        and support.category in ('ACCOUNT_SUPPORT','ORDER_SUPPORT') and support.shopper_user_id<>${owner.userId}::uuid limit 1`.execute(
        tx,
      ));
    if (
      !conversation ||
      (conversation.customer_id && conversation.customer_id !== owner.customerId) ||
      conflictingCase?.rows.length
    )
      throw new CheckoutError('OWNER_CHANGED', 'This conversation belongs to a different account.');
    const category = orderId ? 'ORDER_SUPPORT' : 'ACCOUNT_SUPPORT';
    const created = await sql<{ id: string }>`insert into customers.shopper_support_cases
      (organization_id,shopper_user_id,customer_id,category,reason,conversation_id,order_id,created_by)
      values(${owner.organizationId},${owner.userId},${owner.customerId},${category},
        ${orderId ? 'Shopper requested help with a verified order.' : 'Shopper requested account help.'},${conversationId},${orderId ?? null},${owner.userId})
      on conflict do nothing returning id`.execute(tx);
    if (created.rows[0])
      await appendAuditEvent(tx, {
        organizationId: owner.organizationId,
        actorType: 'USER',
        actorId: owner.userId,
        action: 'shopper.account.case_opened',
        targetType: 'shopper.account',
        targetId: owner.userId,
        metadata: { source: 'SHOPPER', customerId: owner.customerId, caseId: created.rows[0].id },
      });
  });
}

export async function listShopperSupportCases(
  db: Db,
  organizationId: string,
  shopperId: string,
  page: number,
) {
  const result = await sql<ShopperSupportCase>`select ${columns}
    from customers.shopper_support_cases record left join iam.organization_memberships assigned
      on assigned.organization_id=record.organization_id and assigned.id=record.assigned_membership_id
    where record.organization_id=${organizationId}::uuid and record.shopper_user_id=${shopperId}::uuid
    order by record.created_at desc,record.id desc limit 21 offset ${(page - 1) * 20}`.execute(db);
  return { items: result.rows.slice(0, 20), hasMore: result.rows.length > 20 };
}

async function validateSupportReferences(
  db: Db,
  actor: Actor,
  customerId: string | null,
  assigned?: string | null,
  conversation?: string | null,
) {
  if (
    assigned &&
    !(
      await sql`select 1 from iam.organization_memberships where organization_id=${actor.organizationId}::uuid
    and id=${assigned}::uuid and status='ACTIVE'`.execute(db)
    ).rows.length
  )
    throw new CustomerDomainError('NOT_FOUND', 'The selected assignee is unavailable.');
  if (
    conversation &&
    !(
      await sql`select 1 from messaging.conversations conversation
    join messaging.contacts contact on contact.organization_id=conversation.organization_id and contact.id=conversation.contact_id
    where conversation.organization_id=${actor.organizationId}::uuid and conversation.id=${conversation}::uuid
      and contact.customer_id=${customerId}::uuid`.execute(db)
    ).rows.length
  )
    throw new CustomerDomainError('NOT_FOUND', 'The conversation must be linked to this customer.');
}

export async function createShopperSupportCase(
  db: Db,
  actor: Actor,
  shopperId: string,
  input: {
    category: ShopperSupportCategory;
    reason: string;
    requestId: string;
    assignedMembershipId?: string | null;
    conversationId?: string | null;
    dueAt?: string | null;
  },
) {
  if (input.reason.trim().length < 3)
    throw new CustomerDomainError('VALIDATION_FAILED', 'Enter a case reason.');
  return db.transaction().execute(async (tx) => {
    const scope = (
      await sql<{ customer_id: string | null }>`select account.customer_id
      from iam.shopper_login_users shopper left join customers.customer_accounts account on
        account.user_id=shopper.id and account.organization_id=shopper.shopper_organization_id
      where shopper.shopper_organization_id=${actor.organizationId}::uuid and shopper.id=${shopperId}::uuid`.execute(
        tx,
      )
    ).rows[0];
    if (!scope) throw new CustomerDomainError('NOT_FOUND', 'Shopper account was not found.');
    await validateSupportReferences(
      tx,
      actor,
      scope.customer_id,
      input.assignedMembershipId,
      input.conversationId,
    );
    const inserted = await sql<{ id: string }>`insert into customers.shopper_support_cases
      (id,organization_id,shopper_user_id,customer_id,category,reason,assigned_membership_id,conversation_id,due_at,created_by)
      values(${input.requestId},${actor.organizationId},${shopperId},${scope.customer_id},${input.category},${input.reason.trim()},
        ${input.assignedMembershipId ?? null},${input.conversationId ?? null},${input.dueAt ?? null},${actor.actorId})
      on conflict(id) do nothing returning id`.execute(tx);
    if (!inserted.rows.length) {
      const repeat =
        await sql`select 1 from customers.shopper_support_cases where id=${input.requestId}::uuid
        and organization_id=${actor.organizationId}::uuid and shopper_user_id=${shopperId}::uuid
        and created_by=${actor.actorId}::uuid and category=${input.category} and reason=${input.reason.trim()}
        and assigned_membership_id is not distinct from ${input.assignedMembershipId ?? null}::uuid
        and conversation_id is not distinct from ${input.conversationId ?? null}::uuid
        and due_at is not distinct from ${input.dueAt ?? null}::timestamptz`.execute(tx);
      if (!repeat.rows.length)
        throw new CustomerDomainError('IDEMPOTENCY_CONFLICT', 'This request was already used.');
      return { id: input.requestId };
    }
    await appendAuditEvent(tx, {
      organizationId: actor.organizationId,
      actorType: 'USER',
      actorId: actor.actorId,
      action: 'shopper.account.case_opened',
      targetType: 'shopper.account',
      targetId: shopperId,
      metadata: { customerId: scope.customer_id, caseId: input.requestId },
    });
    return { id: input.requestId };
  });
}

export async function updateShopperSupportCase(
  db: Db,
  actor: Actor,
  shopperId: string,
  caseId: string,
  input: {
    version: string;
    status: ShopperSupportStatus;
    resolution?: string | null;
    assignedMembershipId?: string | null;
    conversationId?: string | null;
    dueAt?: string | null;
  },
  canReview: boolean,
) {
  return db.transaction().execute(async (tx) => {
    const existing = (
      await sql<{
        category: ShopperSupportCategory;
        status: ShopperSupportStatus;
        version: string;
        customer_id: string | null;
      }>`select category,status,version::text,customer_id from customers.shopper_support_cases
      where organization_id=${actor.organizationId}::uuid and shopper_user_id=${shopperId}::uuid and id=${caseId}::uuid
      for update`.execute(tx)
    ).rows[0];
    if (!existing) throw new CustomerDomainError('NOT_FOUND', 'Support case was not found.');
    if (existing.version !== input.version || ['RESOLVED', 'DECLINED'].includes(existing.status))
      throw new CustomerDomainError('CONFLICT', 'The support case changed. Refresh and try again.');
    const closed = input.status === 'RESOLVED' || input.status === 'DECLINED';
    if (
      closed &&
      ['ASSOCIATION', 'LOST_INBOX', 'COMPROMISE', 'SUSPENSION'].includes(existing.category) &&
      !canReview
    )
      throw new CustomerDomainError('FORBIDDEN', 'This decision requires a recovery reviewer.');
    const resolution = input.resolution?.trim();
    if (closed && (!resolution || resolution.length < 3))
      throw new CustomerDomainError(
        'VALIDATION_FAILED',
        'Record the reason for closing this case.',
      );
    await validateSupportReferences(
      tx,
      actor,
      existing.customer_id,
      input.assignedMembershipId,
      input.conversationId,
    );
    await sql`update customers.shopper_support_cases set status=${input.status},resolution=${closed ? resolution : null},
       assigned_membership_id=case when ${input.assignedMembershipId !== undefined} then ${input.assignedMembershipId ?? null}::uuid else assigned_membership_id end,
       conversation_id=case when ${input.conversationId !== undefined} then ${input.conversationId ?? null}::uuid else conversation_id end,
       due_at=case when ${input.dueAt !== undefined} then ${input.dueAt ?? null}::timestamptz else due_at end,
       closed_at=case when ${closed} then now() end,updated_at=now(),version=version+1
       where id=${caseId}::uuid`.execute(tx);
    await appendAuditEvent(tx, {
      organizationId: actor.organizationId,
      actorType: 'USER',
      actorId: actor.actorId,
      action: closed ? 'shopper.account.case_closed' : 'shopper.account.case_updated',
      targetType: 'shopper.account',
      targetId: shopperId,
      metadata: { customerId: existing.customer_id, caseId, status: input.status },
    });
    return { id: caseId };
  });
}
