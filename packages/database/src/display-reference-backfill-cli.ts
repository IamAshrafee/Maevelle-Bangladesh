import { createDatabase } from './index.js';
import { backfillDisplayReferences } from './display-reference-backfill.js';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error('DATABASE_URL is required.');
const database = createDatabase({ connectionString, maxConnections: 1 });
try {
  let total = 0;
  for (;;) {
    const result = await backfillDisplayReferences(database.db);
    const filled = result.reduce((sum, item) => sum + item.filled, 0);
    total += filled;
    if (!result.some((item) => item.remaining)) break;
    if (!filled)
      throw new Error(
        'Some rows are locked. Run the backfill again after active transactions finish.',
      );
  }
  console.log(`Display reference backfill completed; assigned ${total} references.`);
} finally {
  await database.close();
}
