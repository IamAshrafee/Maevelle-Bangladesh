import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from './index.js';

export interface EmailSenderDefaults {
  readonly fromName: string;
  readonly fromAddress: string;
  readonly replyTo: string;
}

export type EmailSenderIdentity = 'accounts' | 'orders' | 'team' | 'support';

export function emailIdentityForNotification(type: string): EmailSenderIdentity {
  if (type.startsWith('SHOPPER_')) return 'accounts';
  if (type.startsWith('IAM_') || type.startsWith('STAFF_')) return 'team';
  if (type.startsWith('MESSAGING_') || type.startsWith('REVIEW_')) return 'support';
  return 'orders';
}

export async function resolveOrganizationEmailSender(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  defaults: EmailSenderDefaults,
  identity?: EmailSenderIdentity,
): Promise<{ senderFrom: string; replyTo: string }> {
  const rows = await sql<{ setting_key: string; value_json: unknown }>`select setting_key,value_json
    from settings.runtime_settings where organization_id=${organizationId}::uuid
      and setting_key in ('email.fromName','email.fromAddress','email.replyTo','email.senderIdentities')`.execute(db);
  const settings = new Map(rows.rows.map((row) => [row.setting_key, row.value_json]));
  function value(name: string, fallback: string): string {
    const candidate = settings.get(name);
    return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : fallback.trim();
  }
  const configured = settings.get('email.senderIdentities');
  const profiles = configured && typeof configured === 'object' && !Array.isArray(configured)
    ? configured as Record<string, unknown> : {};
  const candidate = identity ? profiles[identity] : undefined;
  const profile = candidate && typeof candidate === 'object' && !Array.isArray(candidate)
    ? candidate as Record<string, unknown> : {};
  const field = (key: string, fallback: string) => typeof profile[key] === 'string' && (profile[key] as string).trim()
    ? (profile[key] as string).trim() : fallback;
  const fromName = field('fromName', value('email.fromName', defaults.fromName));
  const fromAddress = field('fromAddress', value('email.fromAddress', defaults.fromAddress));
  const replyTo = field('replyTo', value('email.replyTo', defaults.replyTo));
  if (
    /[\r\n<>]/.test(fromName) ||
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(fromAddress) ||
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(replyTo)
  ) {
    throw new Error('Organization email sender settings are invalid.');
  }
  return { senderFrom: `${fromName} <${fromAddress}>`, replyTo };
}
