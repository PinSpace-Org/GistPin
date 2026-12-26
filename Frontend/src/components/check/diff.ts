export type Part = { text: string; changed: boolean };

// Mark the words of `text` that are not in the longest common word sequence with `other`.
export function changes(text: string, other: string): Part[] {
  const a = text.split(/\s+/).filter(Boolean),
    b = other.split(/\s+/).filter(Boolean);
  const table = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      table[i][j] =
        a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
  const parts: Part[] = [];
  let i = 0,
    j = 0;
  while (i < a.length) {
    const same = j < b.length && a[i] === b[j];
    if (!same && j < b.length && table[i][j + 1] > table[i + 1][j]) {
      j++;
      continue;
    }
    parts.push({ text: a[i], changed: !same });
    i++;
    if (same) j++;
  }
  return parts;
}
