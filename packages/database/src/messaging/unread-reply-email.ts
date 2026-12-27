import { sql, type Kysely } from 'kysely';

import {
  emailButton,
  emailEyebrow,
  emailHeading,
  emailParagraph,
  emailQuote,
  emailSpacer,
  emailStack,
  renderEmailDocument,
  renderEmailText,
  sanitizeEmailUrl,
  textButton,
  textCallout,
} from '../email-ui/index.js';
import type { DatabaseSchema } from '../index.js';
import { resolveOrganizationEmailSender, type EmailSenderDefaults } from '../email-sender.js';

type Db = Kysely<DatabaseSchema>;

const UNREAD_WAIT_MINUTES = 20;
const COOLDOWN_HOURS = 6;
const MAX_PER_TICK = 15;

export function renderUnreadMessagingReplyEmail(input: {
  readonly firstName: string;
  readonly replyPreview: string;
  readonly chatUrl: string;
  readonly supportEmail?: string | null;
}) {
  const safeUrl = sanitizeEmailUrl(input.chatUrl);
  const greetingName = input.firstName.trim() || 'there';
  const snippet = input.replyPreview.trim().slice(0, 280);
  const subject = 'Maevelle Support replied to your message';
  const heading = `Hi ${greetingName}, we replied to your message`;
  const intro =
    'Our support team responded to your live chat on Maevelle. Open your account to read the full reply and continue the conversation.';

  const body = emailStack([
    emailEyebrow('Maevelle support'),
    emailHeading(heading),
    emailParagraph(intro, { tone: 'muted', marginBottomPx: snippet ? 24 : 28 }),
    snippet
      ? emailStack([
          emailQuote({ label: 'Latest reply', body: snippet }),
          emailSpacer(28),
        ])
      : null,
    safeUrl
      ? emailButton({ label: 'View reply', href: safeUrl, variant: 'primary' })
      : emailParagraph('Visit Maevelle and open Live Chat to view your reply.', {
          tone: 'subtle',
          size: 'sm',
          marginBottomPx: 0,
        }),
  ]);

  const text = renderEmailText({
    eyebrow: 'Maevelle support',
    body: [
      heading,
      intro,
      snippet ? textCallout('Latest reply', snippet) : null,
      safeUrl ? textButton('View reply', safeUrl) : 'Visit Maevelle and open Live Chat to view your reply.',
    ],
    footerNote: 'You received this update because you have an unread support chat on Maevelle.',
    ...(input.supportEmail ? { supportEmail: input.supportEmail } : {}),
  });

  const doc = renderEmailDocument({
    title: subject,
    preheader: snippet || 'Maevelle Support has replied to your live chat.',
    headerTag: 'Support reply',
    body,
    text,
    footerNote: 'You received this update because you have an unread support chat on Maevelle.',
    ...(input.supportEmail ? { supportEmail: input.supportEmail } : {}),
  });

  return { subject, html: doc.html, text: doc.text };
}

/**
 * Enqueues at most one throttled email nudge per verified logged-in customer
 * conversation when a staff reply remains unread past the grace period.
 * Never emails unverified guests and never sends synchronously inside API mutations.
 */
export async function enqueueUnreadMessagingReplyEmails(
  db: Db,
  input: {
    readonly storefrontBaseUrl: string;
    readonly senderFrom?: string;
    readonly senderDefaults?: EmailSenderDefaults;
    readonly supportEmail?: string;
    readonly limit?: number;
  },
): Promise<number> {
  const candidates = await sql<{
    organization_id: string;
    conversation_id: string;
    customer_id: string;
    display_name: string;
    email: string;
    last_message_sequence: string;
    reply_preview: string;
  }>`select c.organization_id,c.id conversation_id,ct.customer_id,
      cust.display_name,u.email,
      c.last_message_sequence::text,
      coalesce(left(lm.text_body,280),'Our team sent you a reply.') reply_preview
    from messaging.conversations c
    join messaging.contacts ct on ct.organization_id=c.organization_id and ct.id=c.contact_id
    join customers.customers cust on cust.organization_id=ct.organization_id and cust.id=ct.customer_id
    join customers.customer_accounts ca on ca.organization_id=cust.organization_id and ca.customer_id=cust.id and ca.status='ACTIVE'
    join iam.users u on u.id=ca.user_id and u.status='ACTIVE' and u.email_verified=true
    join messaging.messages lm on lm.organization_id=c.organization_id and lm.id=c.last_message_id
    left join messaging.conversation_read_cursors rc
      on rc.organization_id=c.organization_id and rc.conversation_id=c.id
      and rc.reader_type='CONTACT_IDENTITY' and rc.reader_id=c.contact_identity_id
    where c.channel_kind='WEBSITE'
      and ct.link_status='LINKED'
      and cust.status='ACTIVE'
      and c.status in ('OPEN','PENDING','RESOLVED')
      and lm.direction='OUTBOUND'
      and lm.sender_type='STAFF'
      and lm.delivery_state in ('SENT','DELIVERED')
      and lm.sequence > coalesce(rc.last_read_sequence,0)
      and lm.created_at <= now() - make_interval(mins => ${UNREAD_WAIT_MINUTES})
      and lm.created_at >= now() - interval '72 hours'
      and not exists (
        select 1 from messaging.unread_reply_nudges n
        where n.organization_id=c.organization_id and n.conversation_id=c.id
          and (n.message_sequence=lm.sequence or n.created_at > now() - make_interval(hours => ${COOLDOWN_HOURS}))
      )
      and exists (
        select 1 from notifications.notification_channel_policies cp
        where cp.notification_type='MESSAGING_UNREAD_REPLY' and cp.channel='EMAIL'
          and cp.enabled=true and cp.automatic_enabled=true
      )
    order by lm.created_at asc
    limit ${Math.min(Math.max(input.limit ?? MAX_PER_TICK, 1), 50)}`.execute(db);

  let enqueued = 0;
  const baseUrl = input.storefrontBaseUrl.replace(/\/+$/u, '');
  const chatUrl = `${baseUrl}/account`;

  for (const row of candidates.rows) {
    const sender = input.senderDefaults ? await resolveOrganizationEmailSender(db, row.organization_id, input.senderDefaults, 'support') : undefined;
    const firstName = row.display_name.trim().split(/\s+/)[0] || 'there';
    const rendered = renderUnreadMessagingReplyEmail({
      firstName,
      replyPreview: row.reply_preview,
      chatUrl,
      ...((sender?.replyTo ?? input.supportEmail) ? { supportEmail: sender?.replyTo ?? input.supportEmail } : {}),
    });
    const idempotencyKey = `messaging-unread-reply:${row.conversation_id}:${row.last_message_sequence}`;
    const didEnqueue = await db.transaction().execute(async (tx) => {
      const nudge = await sql<{ id: string }>`
        insert into messaging.unread_reply_nudges(
          organization_id,conversation_id,customer_id,message_sequence
        ) values (
          ${row.organization_id},${row.conversation_id},${row.customer_id},${row.last_message_sequence}::bigint
        ) on conflict (organization_id,conversation_id,message_sequence) do nothing
        returning id`.execute(tx);
      if (!nudge.rows[0]) return false;

      const notification = await sql<{ id: string }>`
        insert into notifications.notifications(
          organization_id,notification_type,recipient_type,customer_id,channel,
          template_key,template_version,rendered_subject,rendered_body,rendered_html,
          intended_recipient,effective_recipient,sender_from,reply_to,status,
          trigger_type,idempotency_key,queued_at,source_domain,source_id
        ) values (
          ${row.organization_id},'MESSAGING_UNREAD_REPLY','CUSTOMER',${row.customer_id}::uuid,'EMAIL',
          'messaging-unread-reply',1,${rendered.subject},${rendered.text},${rendered.html},
          ${row.email},${row.email},${sender?.senderFrom ?? input.senderFrom ?? null},${sender?.replyTo ?? input.supportEmail ?? null},'QUEUED',
          'AUTOMATIC',${idempotencyKey},now(),'messaging.conversation',${row.conversation_id}::uuid
        ) on conflict (idempotency_key) do nothing
        returning id`.execute(tx);

      if (notification.rows[0]) {
        await sql`update messaging.unread_reply_nudges set notification_id=${notification.rows[0].id}::uuid
          where id=${nudge.rows[0].id}::uuid`.execute(tx);
      }
      return Boolean(notification.rows[0]);
    });
    if (didEnqueue) enqueued += 1;
  }

  return enqueued;
}
