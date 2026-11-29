import { describe, expect, it } from 'vitest';

import {
  rankSimilarOptions,
  similarOptionQueries,
} from '../components/products/creator/inline-references/similar-options';

describe('inline catalog option suggestions', () => {
  it('prioritizes exact names and suggests plurals and transposed letters without unrelated results', () => {
    const matches = rankSimilarOptions('Eid Collection', [
      { id: 'unrelated', name: 'Eid Gifts Promotion' },
      { id: 'plural', name: 'Eid Collections' },
      { id: 'typo', name: 'Eid Collectoin' },
      { id: 'exact', name: 'Eid Collection' },
      { id: 'exact', name: 'Eid Collection' },
    ]);

    expect(matches.map(({ id }) => id)).toEqual(['exact', 'plural', 'typo']);
  });

  it('normalizes punctuation and case and avoids submitting wildcard or very short queries', () => {
    expect(
      rankSimilarOptions('EID–Collection', [{ id: 'entry', name: 'Eid Collection' }]),
    ).toHaveLength(1);
    expect(similarOptionQueries('  Eid_Collection% ')).toEqual(['eid collection', 'colle', 'eid']);
    expect(similarOptionQueries('e%')).toEqual([]);
  });
});
