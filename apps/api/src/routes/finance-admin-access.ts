import type { DatabaseClient } from '@maevelle/database';
import { findActiveAdminContext } from '@maevelle/database/platform';
import type { MaevelleAuth } from '../auth/auth.js';

function headers(source: Record<string, string | string[] | undefined>) {
  return new Headers(
    Object.entries(source).flatMap(([name, value]) =>
      typeof value === 'string' ? [[name, value]] : [],
    ),
  );
}
export async function authorizeFinanceAdmin(
  database: DatabaseClient,
  auth: MaevelleAuth,
  source: Record<string, string | string[] | undefined>,
  capability?: string,
) {
  const session = await auth.api.getSession({ headers: headers(source) });
  if (!session?.user?.id) return;
  const active = await findActiveAdminContext(database.db, session.user.id, {
    ...(capability ? { requiredCapability: capability } : {}),
    ...(typeof source['x-organization-id'] === 'string'
      ? { organizationId: source['x-organization-id'] }
      : {}),
  });
  return active && { ...active, actorId: session.user.id };
}
