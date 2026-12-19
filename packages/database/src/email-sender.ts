import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from './index.js';

export interface EmailSenderDefaults {
  readonly fromName: string;
  readonly fromAddress: string;
  readonly replyTo: string;
}

export async function resolveOrganizationEmailSender(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  defaults: EmailSenderDefaults,
): Promise<{ senderFrom: string; replyTo: string }> {
  const rows = await sql<{ setting_key: string; value_json: unknown }>`select setting_key,value_json
    from settings.runtime_settings where organization_id=${organizationId}::uuid
      and setting_key in ('email.fromName','email.fromAddress','email.replyTo')`.execute(db);
  const settings = new Map(rows.rows.map((row) => [row.setting_key, row.value_json]));
  function value(name: string, fallback: string): string {
    const candidate = settings.get(name);
    return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : fallback.trim();
  }
  const fromName = value('email.fromName', defaults.fromName);
  const fromAddress = value('email.fromAddress', defaults.fromAddress);
  const replyTo = value('email.replyTo', defaults.replyTo);
  if (
    /[\r\n<>]/.test(fromName) ||
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(fromAddress) ||
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(replyTo)
  ) {
    throw new Error('Organization email sender settings are invalid.');
  }
  return { senderFrom: `${fromName} <${fromAddress}>`, replyTo };
}
