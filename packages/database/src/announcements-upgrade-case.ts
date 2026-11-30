import assert from 'node:assert/strict';
import { sql } from 'kysely';
import type { PublicAnnouncementDto } from '@maevelle/contracts';
import { publicAnnouncements } from './announcement-reads.js';
import type { UpgradeCase } from './upgrade-cases.js';

const legacyText = 'New collection available';

export const announcementsUpgradeCase: UpgradeCase = {
  async before(db, organizationId) {
    await sql`
      insert into settings.organization_profiles (organization_id, storefront_profile)
      values (${organizationId}, jsonb_build_object('announcement', ${`  ${legacyText}  `}::text))
    `.execute(db);
  },
  async after(db, organizationId) {
    const { rows } = await sql<{ display_order: number; published: boolean }>`
      select display_order, published is not null as published
      from promotions.storefront_announcements
      where organization_id = ${organizationId}
      order by display_order
    `.execute(db);
    assert.deepEqual(rows, [
      { display_order: 0, published: true },
      { display_order: 1, published: false },
      { display_order: 2, published: false },
      { display_order: 3, published: false },
    ]);

    const announcements = await sql<{ messages: PublicAnnouncementDto[] }>`
      select ${publicAnnouncements(sql.val(organizationId))} as messages
    `.execute(db);
    assert.deepEqual(
      announcements.rows[0]?.messages.map(({ text, link }) => ({ text, link })),
      [{ text: legacyText, link: null }],
    );
  },
};
