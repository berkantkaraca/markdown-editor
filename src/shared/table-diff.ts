import { changesForSide, gitLines, type GitChangeKind } from "./git-diff";

export interface TableGitRows {
  /** Change kind per rendered row: the header row first, then the body rows. */
  kinds: (GitChangeKind | null)[];
  /** Rows that have deleted rows directly above them. */
  deletedAbove: Set<number>;
  /** Deleted rows after the last row. */
  deletedBelow: boolean;
  /** Character offsets of deletion hunks shown on rows instead of between blocks. */
  handled: Set<number>;
}

const tableLine = (line: string) => line.includes("|");

/**
 * Row-level Git changes for a pipe table at [from, to) of `text`. Returns null
 * when the source rows do not match the rendered rows, so callers can fall
 * back to marking the whole table.
 */
export function tableGitRows(base: string, text: string, originalSide: boolean, from: number, to: number, rowCount: number): TableGitRows | null {
  const lines = gitLines(text), offsets = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") offsets.push(i + 1);
  const first = offsets.indexOf(from);
  if (first < 0) return null;
  let last = offsets.findIndex(offset => offset >= to);
  if (last < 0) last = lines.length;
  while (last > first && !tableLine(lines[last - 1] ?? "")) last--;
  // Header, delimiter, body rows.
  if (last - first < 2 || !tableLine(lines[first + 1] ?? "")) return null;
  const rows = [first];
  for (let line = first + 2; line < last; line++) rows.push(line);
  if (rows.length !== rowCount) return null;

  const hunks = changesForSide(base, text, originalSide), baseLines = gitLines(base);
  const kindAt = (line: number): GitChangeKind | null => {
    const hunk = hunks.find(item => item.kind !== "deleted" && item.from <= line && line < item.to);
    return hunk ? hunk.kind : null;
  };
  const kinds = rows.map(kindAt);
  // A changed delimiter row changes the header's alignment.
  if (kindAt(first + 1)) kinds[0] = "modified";
  const deletedAbove = new Set<number>(), handled = new Set<number>();
  let deletedBelow = false;
  for (const hunk of hunks) {
    if (hunk.kind !== "deleted") continue;
    const removed = baseLines.slice(hunk.originalFrom, hunk.originalTo);
    if (!removed.length || !removed.every(tableLine)) continue;
    const row = rows.indexOf(hunk.from);
    if (row > 0) deletedAbove.add(row);
    else if (hunk.from === last) deletedBelow = true;
    else continue;
    handled.add(offsets[hunk.from] ?? text.length);
  }
  return { kinds, deletedAbove, deletedBelow, handled };
}
