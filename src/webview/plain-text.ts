import type { Node as DocumentNode, Slice } from "@tiptap/pm/model";

function preservedText(source: string): string {
  if (source.startsWith("$")) return source.replace(/^\$+|\$+$/g, "").trim();
  if (source.startsWith("```")) return source.replace(/^```[^\n]*\n|\n?```\s*$/g, "");
  if (!source.startsWith("<")) return source;
  const body = new DOMParser().parseFromString(source, "text/html").body;
  body.querySelectorAll("script,style").forEach(el => el.remove());
  body.querySelectorAll("br").forEach(el => el.replaceWith("\n"));
  body.querySelectorAll("td + td, td + th, th + td, th + th").forEach(el => el.prepend("\t"));
  body.querySelectorAll("p,div,li,tr,dt,dd,summary,figcaption,h1,h2,h3,h4,h5,h6").forEach(el => el.append("\n"));
  return (body.textContent || "").replace(/\n{2,}/g, "\n").replace(/^\n+|\n+$/g, "");
}

function inlineText(parent: DocumentNode): string {
  let text = "";
  parent.forEach(node => { text += node.isText ? node.text : nodeText(node); });
  return text;
}

function listText(list: DocumentNode): string {
  const items: string[] = [];
  list.forEach((item, _offset, index) => {
    const marker = list.type.name === "orderedList" ? `${(list.attrs.start ?? 1) + index}. `
      : item.type.name === "taskItem" ? (item.attrs.checked ? "☑ " : "☐ ") : "• ";
    const blocks: string[] = [];
    item.forEach(block => blocks.push(nodeText(block)));
    items.push(marker + blocks.join("\n").replace(/\n(?=[^\n])/g, "\n" + " ".repeat(marker.length)));
  });
  return items.join("\n");
}

function rowText(row: DocumentNode): string {
  const cells: string[] = [];
  row.forEach(cell => cells.push(blocksText(cell).replace(/\s*\n\s*/g, " ")));
  return cells.join("\t");
}

function nodeText(node: DocumentNode): string {
  switch (node.type.name) {
    case "hardBreak": return "\n";
    case "codeBlock": return node.textContent.replace(/\n$/, "");
    case "image": return node.attrs.alt || "";
    case "preservedInline":
    case "preservedSection": return preservedText(String(node.attrs.source));
    case "bulletList":
    case "orderedList":
    case "taskList": return listText(node);
    case "tableRow": return rowText(node);
    case "table": {
      const rows: string[] = [];
      node.forEach(row => rows.push(rowText(row)));
      return rows.join("\n");
    }
  }
  return node.isTextblock ? inlineText(node) : blocksText(node);
}

function blocksText(parent: DocumentNode | Slice["content"]): string {
  let text = "", first = true;
  parent.forEach(node => {
    if (node.isInline) { text += node.isText ? node.text : nodeText(node); return; }
    // An empty paragraph is one extra blank line; rules and comments have no text.
    if (node.type.name === "paragraph" && !node.content.size) { text += "\n"; return; }
    const block = nodeText(node);
    if (!block) return;
    text += (first ? "" : "\n\n") + block;
    first = false;
  });
  return text;
}

/** Readable text without Markdown syntax for a Live mode selection. */
export function plainText(slice: Slice): string {
  // Selecting words inside one list item or table cell also carries its parents.
  // Those parents are not part of the selected text.
  let content = slice.content;
  for (let depth = 0; depth < slice.openStart && content.childCount === 1; depth++) {
    const node = content.firstChild!;
    if (node.isTextblock) return inlineText(node);
    content = node.content;
  }
  return blocksText(slice.content);
}
