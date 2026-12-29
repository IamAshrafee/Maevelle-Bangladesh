import { sql } from 'kysely';
import { SIZING_GUIDE_TEMPLATES } from '@maevelle/contracts/sizing';

import { createGuideV2 } from '../../sizing-v2.js';
import type { SeedContext, SeedModule, SeedModuleResult } from '../types.js';

const STARTER_TEMPLATE_IDS = [
  'womens-shirts-tops',
  'womens-kurti',
  'three-piece-set',
  'two-piece-set',
  'bottoms-leggings',
  'one-size-apparel',
  'hats-headwear',
  'waist-chains-belts',
  'bracelets-necklaces',
] as const;

/**
 * Seeds clean DRAFT starter Size Guides (zero invented measurements) when an
 * organization has no Sizing v2 guides yet.
 */
export function createSizingV2SeedModule(): SeedModule {
  return {
    id: 'sizing-v2',
    name: 'Sizing V2 Starter Guides',
    description:
      'Optional draft starter Size Guides for common women’s fashion product types (no invented measurements).',
    scope: 'bootstrap',
    dependencies: [],
    async run(context: SeedContext): Promise<SeedModuleResult> {
      const existing = await sql<{ cnt: string | number }>`
        select count(*)::integer as cnt
        from sizing.guides
        where organization_id = ${context.organizationId}
      `.execute(context.db);

      if (Number(existing.rows[0]?.cnt ?? 0) > 0) {
        return {
          moduleId: 'sizing-v2',
          moduleName: 'Sizing V2 Starter Guides',
          totalCount: Number(existing.rows[0]?.cnt ?? 0),
          createdCount: 0,
          updatedCount: 0,
          unchangedCount: Number(existing.rows[0]?.cnt ?? 0),
          failedCount: 0,
        };
      }

      let createdCount = 0;
      for (const templateId of STARTER_TEMPLATE_IDS) {
        const tpl = SIZING_GUIDE_TEMPLATES.find((t) => t.id === templateId);
        if (!tpl) continue;
        await createGuideV2(context.db, {
          organizationId: context.organizationId,
          actorId: context.actorId,
          name: tpl.name,
          description: 'Draft starter structure. Enter authentic measurements before publishing.',
          measurementBasis: tpl.measurementBasis,
          defaultUnit: tpl.defaultUnit,
          templateId: tpl.id,
        });
        createdCount += 1;
      }

      return {
        moduleId: 'sizing-v2',
        moduleName: 'Sizing V2 Starter Guides',
        totalCount: createdCount,
        createdCount,
        updatedCount: 0,
        unchangedCount: 0,
        failedCount: 0,
      };
    },
  };
}
