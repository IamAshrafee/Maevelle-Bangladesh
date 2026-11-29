function nameWords(name: string) {
  return (
    name
      .normalize('NFKC')
      .toLowerCase()
      .match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) ?? []
  );
}

export function similarOptionQueries(name: string) {
  const words = nameWords(name);
  const compact = words.join(' ');
  if (compact.length < 3) return [];
  const anchor = [...words].sort((first, second) => second.length - first.length)[0]!;
  const first = words[0]!;
  return [
    ...new Set([
      compact,
      anchor.slice(0, Math.max(3, Math.min(8, Math.ceil(anchor.length / 2)))),
      first.length >= 3
        ? first.slice(0, Math.max(3, Math.min(8, Math.ceil(first.length / 2))))
        : '',
    ]),
  ].filter(Boolean);
}

function editDistance(first: string, second: string) {
  const left = Array.from(first);
  const right = Array.from(second);
  let previous = right.map((_, index) => index + 1);
  previous.unshift(0);
  let beforePrevious = previous;
  for (const [index, character] of left.entries()) {
    const row = [index + 1];
    for (const [column, other] of right.entries()) {
      let distance = Math.min(
        previous[column + 1]! + 1,
        row[column]! + 1,
        previous[column]! + Number(character !== other),
      );
      if (index > 0 && column > 0 && character === right[column - 1] && left[index - 1] === other) {
        distance = Math.min(distance, beforePrevious[column - 1]! + 1);
      }
      row.push(distance);
    }
    beforePrevious = previous;
    previous = row;
  }
  return previous[right.length]!;
}

export function rankSimilarOptions<T extends { id: string; name: string }>(
  name: string,
  options: readonly T[],
): T[] {
  const query = nameWords(name).join(' ');
  if (query.length < 3) return [];
  const matches: { item: T; distance: number }[] = [];
  const threshold = query.length < 5 ? 0 : query.length < 9 ? 1 : query.length < 18 ? 2 : 3;
  for (const item of new Map(options.map((option) => [option.id, option])).values()) {
    const candidate = nameWords(item.name).join(' ');
    if (Math.abs(query.length - candidate.length) > threshold) continue;
    const distance = editDistance(query, candidate);
    if (distance <= threshold) matches.push({ item, distance });
  }
  return matches
    .sort(
      (first, second) =>
        first.distance - second.distance || first.item.name.localeCompare(second.item.name),
    )
    .slice(0, 4)
    .map(({ item }) => item);
}
