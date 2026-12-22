/**
 * Parser for SOP documents kept as Markdown in content/sops/.
 *
 * Pure and allow-listed like components/ui/markdown.tsx (no HTML is ever
 * injected), but it also understands what these working documents use:
 * tables, nested lists and block quotes. Message templates (any quoted text of
 * 30+ characters, and every block quote) are pulled out so the page can give
 * each one a copy button.
 */

export type ListItem = { text: string; depth: number; children: ListItem[] };

export type SopBlock =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "paragraph"; text: string }
  | { type: "list"; ordered: boolean; start: number; items: ListItem[] }
  | { type: "table"; header: string[]; rows: string[][] }
  | { type: "quote"; lines: string[] }
  | { type: "rule" };

const LIST_RE = /^(\s*)(?:[-*]|(\d+)\.)\s+(.*)$/;

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

export function parseSop(source: string): SopBlock[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: SopBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(trimmed);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length as 1 | 2 | 3, text: heading[2] });
      i++;
      continue;
    }

    if (/^-{3,}$/.test(trimmed)) {
      blocks.push({ type: "rule" });
      i++;
      continue;
    }

    if (trimmed.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const cells = splitRow(lines[i]);
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [header = [], ...body] = rows;
      blocks.push({ type: "table", header, rows: body });
      continue;
    }

    if (trimmed.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        quote.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      // Blank quote lines separate paragraphs inside the quote.
      blocks.push({ type: "quote", lines: quote });
      continue;
    }

    const first = LIST_RE.exec(line);
    if (first) {
      const ordered = Boolean(first[2]);
      const roots: ListItem[] = [];
      const stack: ListItem[] = [];
      while (i < lines.length) {
        const m = LIST_RE.exec(lines[i]);
        if (!m) {
          // Indented quote/continuation lines inside a list item.
          const cont = lines[i];
          if (cont.trim() && /^\s{2,}/.test(cont) && stack.length && !cont.trim().startsWith(">")) {
            stack[stack.length - 1].text += ` ${cont.trim()}`;
            i++;
            continue;
          }
          break;
        }
        const depth = Math.floor(m[1].replace(/\t/g, "  ").length / 2);
        const item: ListItem = { text: m[3], depth, children: [] };
        while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
        if (stack.length) stack[stack.length - 1].children.push(item);
        else roots.push(item);
        stack.push(item);
        i++;
      }
      blocks.push({ type: "list", ordered, start: Number(first[2] ?? 1), items: roots });
      continue;
    }

    const para: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(#{1,3}\s|>|\||-{3,}$)/.test(lines[i].trim()) &&
      !LIST_RE.exec(lines[i])
    ) {
      para.push(lines[i].trim());
      i++;
    }
    blocks.push({ type: "paragraph", text: para.join(" ") });
  }
  return blocks;
}

/** Quoted message templates in a line of text (30+ characters between straight quotes). */
export function templatesIn(text: string): string[] {
  return [...text.matchAll(/"([^"]{30,})"/g)].map((m) => m[1]);
}

/** A block quote as copyable text: blank quote lines become paragraph breaks. */
export function quoteText(lines: string[]): string {
  return lines
    .join("\n")
    .replace(/\n{2,}/g, "\n\n")
    .replace(/\*\*/g, "")
    .trim();
}

/** Heading text to a URL-safe anchor. */
export function anchorOf(text: string): string {
  return text
    .toLowerCase()
    .replace(/[*`]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
