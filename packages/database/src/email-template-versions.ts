import { sql, type Kysely } from 'kysely';
import type { DatabaseSchema } from './index.js';
import { appendAuditEvent } from './platform.js';
import {
  getTransactionalEmailCopy,
  listTransactionalEmailTemplates,
  renderTransactionalEmail,
  validateTransactionalEmailCopy,
  type TransactionalEmailCopy,
  type TransactionalEmailModel,
  type TransactionalEmailTemplateKey,
} from './email-templates.js';
import { isSecurityEmailKey, securityEmailCopy } from './security-email-copy.js';
export { isSecurityEmailKey } from './security-email-copy.js';

export class EmailTemplateVersionError extends Error {
  constructor(
    public readonly code: 'NOT_FOUND' | 'VALIDATION_FAILED' | 'CONFLICT',
    message: string,
  ) {
    super(message);
  }
}

export function parseOrderEmailTemplateKey(key: string): string {
  if (
    !isSecurityEmailKey(key) &&
    !listTransactionalEmailTemplates().some((item) => item.key === key)
  )
    throw new EmailTemplateVersionError('NOT_FOUND', 'Order email template was not found.');
  return key;
}

function defaultCopy(key: string): TransactionalEmailCopy {
  return isSecurityEmailKey(key)
    ? securityEmailCopy(key)
    : getTransactionalEmailCopy(key as TransactionalEmailTemplateKey);
}

interface VersionRow extends TransactionalEmailCopy {
  id: string;
  version: number;
  status: 'DRAFT' | 'PUBLISHED' | 'SUPERSEDED';
  created_at: string;
  published_at: string | null;
}

export async function listOrderEmailTemplateVersions(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  key: string,
  page = 1,
) {
  const templateKey = parseOrderEmailTemplateKey(key);
  const pageSize = 20;
  if (!Number.isInteger(page) || page < 1 || page > 100_000)
    throw new EmailTemplateVersionError('VALIDATION_FAILED', 'Invalid page.');
  const versions =
    await sql<VersionRow>`select id,version,status,subject,heading,message,cta,created_at::text,published_at::text
    from notifications.email_template_versions where organization_id=${organizationId}::uuid and template_key=${templateKey}
    order by version desc limit ${pageSize} offset ${(page - 1) * pageSize}`.execute(db);
  const count = await sql<{
    count: string;
  }>`select count(*)::text count from notifications.email_template_versions
    where organization_id=${organizationId}::uuid and template_key=${templateKey}`.execute(db);
  const active =
    await sql<VersionRow>`select id,version,status,subject,heading,message,cta,created_at::text,published_at::text
    from notifications.email_template_versions where organization_id=${organizationId}::uuid and template_key=${templateKey} and status='PUBLISHED'`.execute(
      db,
    );
  return {
    defaultCopy: defaultCopy(templateKey),
    versions: versions.rows,
    active: active.rows[0] ?? null,
    pagination: { page, pageSize, totalItems: Number(count.rows[0]!.count) },
  };
}

export async function listOrderEmailTemplateSummaries(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
) {
  const published = await sql<{
    template_key: string;
    version: number;
    subject: string;
    message: string;
  }>`select template_key,version,subject,message
    from notifications.email_template_versions where organization_id=${organizationId}::uuid and status='PUBLISHED'`.execute(
    db,
  );
  const byKey = new Map(published.rows.map((row) => [row.template_key, row]));
  return listTransactionalEmailTemplates().map((item) => {
    const active = byKey.get(item.key);
    return active
      ? { ...item, version: active.version, subject: active.subject, description: active.message }
      : item;
  });
}

export async function listSecurityEmailTemplateSummaries(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  templates: ReadonlyArray<{ key: string; version: number; subject: string; description: string }>,
) {
  const published = await sql<{
    template_key: string;
    version: number;
    subject: string;
    message: string;
  }>`select template_key,version,subject,message
    from notifications.email_template_versions where organization_id=${organizationId}::uuid and status='PUBLISHED'`.execute(
    db,
  );
  const byKey = new Map(published.rows.map((row) => [row.template_key, row]));
  return templates.map((template) => {
    const version = byKey.get(template.key);
    return version
      ? {
          ...template,
          version: version.version,
          subject: version.subject,
          description: version.message,
        }
      : template;
  });
}

export async function createOrderEmailTemplateDraft(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    key: string;
    copy: TransactionalEmailCopy;
  },
) {
  const key = parseOrderEmailTemplateKey(input.key);
  try {
    validateTransactionalEmailCopy(input.copy);
    if (isSecurityEmailKey(key) && /[{}]/.test(input.copy.subject))
      throw new Error('Security email subjects cannot contain variables.');
  } catch (error) {
    throw new EmailTemplateVersionError(
      'VALIDATION_FAILED',
      error instanceof Error ? error.message : 'Invalid template.',
    );
  }
  return db.transaction().execute(async (tx) => {
    await sql`select id from platform.organizations where id=${input.organizationId}::uuid for update`.execute(
      tx,
    );
    const result = await sql<{
      id: string;
      version: number;
    }>`insert into notifications.email_template_versions
      (organization_id,template_key,version,subject,heading,message,cta,created_by)
      select ${input.organizationId}::uuid,${key},coalesce(max(version),1)+1,${input.copy.subject},${input.copy.heading},${input.copy.message},${input.copy.cta},${input.actorId}::uuid
      from notifications.email_template_versions where organization_id=${input.organizationId}::uuid and template_key=${key}
      returning id,version`.execute(tx);
    const created = result.rows[0]!;
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'notifications.email_template.draft_created',
      targetType: 'notifications.email_template_version',
      targetId: created.id,
      metadata: { templateKey: key, version: created.version },
    });
    return created;
  });
}

export async function securityEmailVersion(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  key: string,
  versionId?: string | null,
) {
  if (!isSecurityEmailKey(key))
    throw new EmailTemplateVersionError('NOT_FOUND', 'Security email template was not found.');
  if (versionId === null) return { copy: securityEmailCopy(key), id: null, version: 1 };
  const result =
    await sql<VersionRow>`select id,version,status,subject,heading,message,cta,created_at::text,published_at::text
    from notifications.email_template_versions where organization_id=${organizationId}::uuid and template_key=${key}
      and (${versionId ?? null}::uuid is null and status='PUBLISHED' or id=${versionId ?? null}::uuid)`.execute(
      db,
    );
  const selected = result.rows[0];
  if (versionId && !selected)
    throw new EmailTemplateVersionError('NOT_FOUND', 'Security template version was not found.');
  return {
    copy: selected ?? securityEmailCopy(key),
    id: selected?.id ?? null,
    version: selected?.version ?? 1,
  };
}

export async function publishOrderEmailTemplateVersion(
  db: Kysely<DatabaseSchema>,
  input: {
    organizationId: string;
    actorId: string;
    key: string;
    versionId: string;
    reason: string;
  },
) {
  const key = parseOrderEmailTemplateKey(input.key);
  if (input.reason.trim().length < 3 || input.reason.trim().length > 500)
    throw new EmailTemplateVersionError(
      'VALIDATION_FAILED',
      'A reason of 3 to 500 characters is required.',
    );
  return db.transaction().execute(async (tx) => {
    await sql`select id from platform.organizations where id=${input.organizationId}::uuid for update`.execute(
      tx,
    );
    const target =
      await sql<VersionRow>`select id,version,status,subject,heading,message,cta,created_at::text,published_at::text
      from notifications.email_template_versions where organization_id=${input.organizationId}::uuid and template_key=${key} and id=${input.versionId}::uuid for update`.execute(
        tx,
      );
    const selected = target.rows[0];
    if (!selected)
      throw new EmailTemplateVersionError('NOT_FOUND', 'Template version was not found.');
    validateTransactionalEmailCopy(selected);
    if (selected.status === 'PUBLISHED')
      return { id: selected.id, version: selected.version, changed: false };
    await sql`update notifications.email_template_versions set status='SUPERSEDED' where organization_id=${input.organizationId}::uuid and template_key=${key} and status='PUBLISHED'`.execute(
      tx,
    );
    await sql`update notifications.email_template_versions set status='PUBLISHED',published_at=coalesce(published_at,now()) where id=${selected.id}::uuid and organization_id=${input.organizationId}::uuid`.execute(
      tx,
    );
    await appendAuditEvent(tx, {
      organizationId: input.organizationId,
      actorType: 'USER',
      actorId: input.actorId,
      action: 'notifications.email_template.published',
      targetType: 'notifications.email_template_version',
      targetId: selected.id,
      reason: input.reason.trim(),
      metadata: {
        templateKey: key,
        version: selected.version,
        restored: selected.status === 'SUPERSEDED',
      },
    });
    return { id: selected.id, version: selected.version, changed: true };
  });
}

export async function renderPublishedOrderEmail(
  db: Kysely<DatabaseSchema>,
  organizationId: string,
  key: TransactionalEmailTemplateKey,
  model: TransactionalEmailModel,
  previewVersionId?: string,
) {
  const result =
    await sql<VersionRow>`select id,version,status,subject,heading,message,cta,created_at::text,published_at::text
    from notifications.email_template_versions where organization_id=${organizationId}::uuid and template_key=${key}
      and (${previewVersionId ?? null}::uuid is null and status='PUBLISHED' or id=${previewVersionId ?? null}::uuid)`.execute(
      db,
    );
  const selected = result.rows[0];
  if (previewVersionId && !selected)
    throw new EmailTemplateVersionError('NOT_FOUND', 'Template version was not found.');
  return {
    ...renderTransactionalEmail(
      key,
      model,
      selected ? { copy: selected, version: selected.version } : undefined,
    ),
    emailTemplateVersionId: selected?.id ?? null,
  };
}
