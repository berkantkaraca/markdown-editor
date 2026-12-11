import { it } from "node:test";
import assert from "node:assert/strict";
import { diffSequence, lineChanges } from "../src/shared/git-diff";
import { tableGitRows } from "../src/shared/table-diff";

it("tablo farkı yalnızca değişen satırları ve silinen satırın yerini işaretler", () => {
  const head = "# Portlar\n\n| Port | Proje |\n| --- | --- |\n";
  const before = head + "| 1 | a |\n| 2 | b |\n| 3 | c |\n\nSon.\n";
  const range = (text: string) => [text.indexOf("| Port"), text.indexOf("\nSon") ] as const;
  // Last row deleted.
  const removed = head + "| 1 | a |\n| 2 | b |\n\nSon.\n";
  const [from, to] = range(removed);
  const lastRow = tableGitRows(before, removed, false, from, to - 1, 3)!;
  assert.deepEqual(lastRow.kinds, [null, null, null]);
  assert.equal(lastRow.deletedBelow, true);
  assert.deepEqual([...lastRow.handled], [removed.indexOf("\nSon")]);
  // The same change seen from the original side marks only the removed row.
  const [oFrom, oTo] = range(before);
  assert.deepEqual(tableGitRows(removed, before, true, oFrom, oTo - 1, 4)!.kinds, [null, null, null, "added"]);
  // A middle row deleted, another changed, one added.
  const edited = head + "| 1 | A |\n| 3 | c |\n| 4 | d |\n\nSon.\n";
  const [eFrom, eTo] = range(edited);
  const middle = tableGitRows(before, edited, false, eFrom, eTo - 1, 4)!;
  assert.deepEqual(middle.kinds, [null, "modified", null, "added"]);
  assert.deepEqual([...middle.deletedAbove], [2]);
  assert.equal(middle.deletedBelow, false);
  // Alignment changes the header; mismatched row counts fall back to the whole table.
  const aligned = head.replace("| --- | --- |", "| ---: | --- |") + "| 1 | a |\n| 2 | b |\n| 3 | c |\n\nSon.\n";
  const [aFrom, aTo] = range(aligned);
  assert.deepEqual(tableGitRows(before, aligned, false, aFrom, aTo - 1, 4)!.kinds, ["modified", null, null, null]);
  assert.equal(tableGitRows(before, aligned, false, aFrom, aTo - 1, 9), null);
});

it("Git farkı ayrık ekleme, değişiklik ve silme aralıklarını korur", () => {
  assert.deepEqual(diffSequence(["a", "b", "c", "d", "e", "f"], ["a", "B", "c", "d", "new", "e"]), [
    { from: 1, to: 2, kind: "modified" }, { from: 4, to: 5, kind: "added" }, { from: 6, to: 6, kind: "deleted" },
  ]);
  assert.deepEqual(diffSequence(["a", "b", "c"], ["b", "c"]), [{ from: 0, to: 0, kind: "deleted" }]);
  assert.deepEqual(diffSequence(["a", "b", "c"], ["a", "c"]), [{ from: 1, to: 1, kind: "deleted" }]);
  assert.deepEqual(lineChanges("", "new"), [{ from: 0, to: 1, kind: "added" }]);
  assert.deepEqual(lineChanges("old", ""), [{ from: 0, to: 0, kind: "deleted" }]);
  assert.deepEqual(lineChanges("a\r\nb\r\n", "a\nb\n"), []);
  assert.deepEqual(lineChanges("", ""), []);
});
it("tekrarlanan satırlar ve büyük belgelerdeki tek değişiklik doğru işaretlenir", () => {
  assert.deepEqual(diffSequence(["same", "one", "same", "two", "same"], ["same", "changed", "same", "two", "same"]), [{ from: 1, to: 2, kind: "modified" }]);
  const large = Array.from({ length: 20000 }, (_, i) => String(i)), edited = [...large]; edited[15000] = "changed";
  assert.deepEqual(diffSequence(large, edited), [{ from: 15000, to: 15001, kind: "modified" }]);
  const allNew = Array.from({ length: 2000 }, (_, i) => `different ${i}`);
  assert.deepEqual(diffSequence(large, allNew), [{ from: 0, to: 2000, kind: "modified" }, { from: 2000, to: 2000, kind: "deleted" }]);
});
