import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requireInternal } from "@/lib/auth/guard";
import { getSop } from "@/lib/data/admin";
import { Breadcrumbs } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/utils/dates";
import { SopEditor } from "./sop-editor";
import { fileSop, readFileSop } from "@/lib/sops/files";
import { anchorOf, parseSop } from "@/lib/sops/doc";
import { SopDocument } from "../sop-document";

export const metadata: Metadata = { title: "SOP" };

export default async function SopDetailPage({
  params,
}: {
  params: Promise<{ key: string }>;
}) {
  const { key } = await params;
  await requireInternal("admin.sops");

  const file = fileSop(key);
  if (file) return <FileSopPage sopKey={file.key} />;

  const sop = await getSop(key);
  if (!sop) notFound();

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <Breadcrumbs items={[{ label: "SOPs", href: "/admin/sops" }, { label: sop.title }]} />

      <header>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="outline">{sop.category}</Badge>
          <Badge tone="accent">Version {sop.version}</Badge>
          <span className="text-[12px] text-ghost">
            Updated {formatDate(sop.updatedAt)}
            {sop.updatedBy ? ` by ${sop.updatedBy.name}` : ""}
          </span>
        </div>
        <h1 className="mt-3 text-hero">{sop.title}</h1>
        {sop.summary ? (
          <p className="mt-2 text-[14px] leading-relaxed text-muted">{sop.summary}</p>
        ) : null}
      </header>

      <SopEditor
        sopKey={sop.key}
        defaults={{
          title: sop.title,
          category: sop.category,
          summary: sop.summary ?? "",
          body: sop.body,
        }}
      />
    </div>
  );
}

/** A content/sops document: read-only here, edited in the repo. */
async function FileSopPage({ sopKey }: { sopKey: string }) {
  const sop = fileSop(sopKey)!;
  const blocks = parseSop(await readFileSop(sop));
  const sections = blocks.flatMap((b) => (b.type === "heading" && b.level === 2 ? [b.text] : []));

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Breadcrumbs items={[{ label: "SOPs", href: "/admin/sops" }, { label: sop.title }]} />
      <header>
        <div className="flex flex-wrap items-center gap-2">
          {sop.tags.map((t) => (
            <Badge key={t} tone="outline">
              {t}
            </Badge>
          ))}
          <span className="text-[12px] text-ghost">Updated {sop.updated}</span>
        </div>
        <h1 className="mt-3 text-hero">{sop.title}</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-muted">{sop.summary}</p>
      </header>

      {sections.length > 1 ? (
        <nav aria-label="Sections" className="flex flex-wrap gap-2">
          {sections.map((s) => (
            <a
              key={s}
              href={`#${anchorOf(s)}`}
              className="rounded-full border border-line px-3 py-1 text-[12px] text-muted transition-colors hover:border-line-strong hover:text-ink"
            >
              {s.replace(/\*\*/g, "")}
            </a>
          ))}
        </nav>
      ) : null}

      {sop.video ? (
        <figure>
          <iframe
            src={sop.video.embed}
            title={sop.video.title}
            loading="lazy"
            allow="fullscreen; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
            className="aspect-video w-full rounded-[14px] border border-line"
          />
          <figcaption className="mt-2 text-[13px] text-muted">{sop.video.title}</figcaption>
        </figure>
      ) : null}

      <SopDocument blocks={blocks} />
    </div>
  );
}
