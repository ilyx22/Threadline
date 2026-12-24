import * as React from "react";
import { CopyButton } from "@/components/ui/copy-button";
import { anchorOf, quoteText, templatesIn, type ListItem, type SopBlock } from "@/lib/sops/doc";

/**
 * Renders a content/sops document: tables as tables, every message template
 * with a one-click copy button. Text is rendered as React text only.
 */

function Inline({ text }: { text: string }) {
  // **bold**, `code` and [https links](https://...); everything else is plain text.
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https:\/\/[^\s)]+\))/g).filter(Boolean);
  return (
    <>
      {parts.map((part, i) => {
        if (part.startsWith("**") && part.endsWith("**"))
          return (
            <strong key={i} className="font-medium text-ink">
              {part.slice(2, -2)}
            </strong>
          );
        if (part.startsWith("`") && part.endsWith("`"))
          return (
            <code key={i} className="rounded bg-raised px-1 py-0.5 text-[0.92em] text-accent">
              {part.slice(1, -1)}
            </code>
          );
        const link = /^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/.exec(part);
        if (link)
          return (
            <a key={i} href={link[2]} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-4">
              {link[1]}
            </a>
          );
        return <React.Fragment key={i}>{part}</React.Fragment>;
      })}
    </>
  );
}

/** Text with each quoted template shown as a copyable chip. */
function WithTemplates({ text }: { text: string }) {
  const templates = templatesIn(text);
  if (templates.length === 0) return <Inline text={text} />;
  const pieces = text.split(/"[^"]{30,}"/g);
  return (
    <>
      {pieces.map((piece, i) => (
        <React.Fragment key={i}>
          <Inline text={piece} />
          {templates[i] !== undefined ? <Template text={templates[i]} /> : null}
        </React.Fragment>
      ))}
    </>
  );
}

function Template({ text }: { text: string }) {
  return (
    <span className="my-1.5 flex items-start gap-2 rounded-md border border-line bg-surface px-3 py-2">
      <span className="flex-1 text-[13px] leading-relaxed text-ink">{text}</span>
      <CopyButton value={text} className="-my-0.5 shrink-0" />
    </span>
  );
}

function List({ items, ordered, start = 1 }: { items: ListItem[]; ordered: boolean; start?: number }) {
  const Tag = ordered ? "ol" : "ul";
  return (
    <Tag
      start={ordered ? start : undefined}
      className={`space-y-1.5 pl-5 text-[13.5px] leading-relaxed text-muted ${ordered ? "list-decimal" : "list-disc"} marker:text-ghost`}
    >
      {items.map((item, i) => (
        <li key={i}>
          <WithTemplates text={item.text} />
          {item.children.length ? (
            <div className="mt-1.5">
              <List items={item.children} ordered={false} />
            </div>
          ) : null}
        </li>
      ))}
    </Tag>
  );
}

function Block({ block }: { block: SopBlock }) {
  switch (block.type) {
    case "heading":
      if (block.level === 1) return null; // the page header shows the title
      return block.level === 2 ? (
        <h2 id={anchorOf(block.text)} className="scroll-mt-20 pt-4 text-[17px] font-medium tracking-tight text-ink">
          <Inline text={block.text} />
        </h2>
      ) : (
        <h3 className="pt-2 text-[14.5px] font-medium text-ink">
          <Inline text={block.text} />
        </h3>
      );
    case "paragraph":
      return (
        <p className="text-[13.5px] leading-relaxed text-muted">
          <WithTemplates text={block.text} />
        </p>
      );
    case "list":
      return <List items={block.items} ordered={block.ordered} start={block.start} />;
    case "rule":
      return <hr className="border-line" />;
    case "quote": {
      const value = quoteText(block.lines);
      return (
        <div className="rounded-lg border border-accent-line bg-accent-soft/40 px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <p className="text-eyebrow text-faint">Template</p>
            <CopyButton value={value} className="-my-1" />
          </div>
          <div className="mt-1.5 space-y-2 text-[13.5px] leading-relaxed text-ink">
            {value.split("\n\n").map((para, i) => (
              <p key={i}>{para}</p>
            ))}
          </div>
        </div>
      );
    }
    case "table":
      return (
        <div className="overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-[560px] border-collapse text-left text-[13px]">
            <thead className="bg-surface">
              <tr>
                {block.header.map((h, i) => (
                  <th key={i} className="border-b border-line px-3 py-2 text-[11.5px] font-medium uppercase tracking-wide text-faint">
                    <Inline text={h} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {block.rows.map((row, r) => (
                <tr key={r} className="align-top">
                  {row.map((cell, c) => (
                    <td key={c} className={`px-3 py-2.5 leading-relaxed ${c === 0 ? "w-[32%] text-ink" : "text-muted"}`}>
                      <WithTemplates text={cell} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

export function SopDocument({ blocks }: { blocks: SopBlock[] }) {
  return (
    <div className="space-y-4">
      {blocks.map((block, i) => (
        <Block key={i} block={block} />
      ))}
    </div>
  );
}
