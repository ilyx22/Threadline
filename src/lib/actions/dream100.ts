"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { auditInternal } from "@/lib/auth/audit";
import { requireInternalStrict } from "@/lib/auth/guard";
import { prisma } from "@/lib/db/client";
import { WorkflowError } from "@/lib/domain/workflow";
import { PEOPLE } from "@/lib/dream100/content";
import { importPeople, publish, setClip, setVideo } from "@/lib/dream100/pages";
import { guarded, okVoid, parseForm, type ActionResult } from "./shared";

/** Dream 100 people and their pages. Nothing here contacts anyone. */
const refresh = () => revalidatePath("/admin", "layout");
const id = z.string().min(1).max(64);

export async function importDream100Action(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await requireInternalStrict("acquisition.manage");
    const file = formData.get("file");
    if (!(file instanceof File) || file.size === 0) throw new WorkflowError("Choose the file first.");
    if (file.size > 2_000_000) throw new WorkflowError("That file is over 2 MB.");
    let raw: unknown;
    try {
      raw = JSON.parse(await file.text());
    } catch {
      throw new WorkflowError("That isn't a Dream 100 file.");
    }
    const people = PEOPLE.safeParse(raw);
    if (!people.success) {
      const i = people.error.issues[0];
      throw new WorkflowError(`Nothing was added. Problem at ${i.path.join(" > ") || "the start"}: ${i.message.toLowerCase()}.`);
    }
    const r = await importPeople(prisma, people.data);
    await auditInternal(admin.user.id, { action: "dream100.import", entityType: "Prospect", summary: `Dream 100: ${r.created} added, ${r.updated} updated` });
    refresh();
    return okVoid(`${r.created} added, ${r.updated} updated${r.stopped ? `, ${r.stopped} left out because they asked not to be contacted` : ""}.`);
  });
}

const videoSchema = z.object({ id, url: z.string().trim().max(500) });

export async function setVideoAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await requireInternalStrict("acquisition.manage");
    const v = parseForm(videoSchema, formData);
    await setVideo(v.id, v.url || null);
    await auditInternal(admin.user.id, { action: "dream100.video", entityType: "Prospect", entityId: v.id, summary: v.url ? "Video added to their page" : "Video taken off their page" });
    refresh();
    return okVoid(v.url ? "Video saved." : "Video removed.");
  });
}

export async function setClipAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await requireInternalStrict("acquisition.manage");
    const v = parseForm(videoSchema, formData);
    await setClip(v.id, v.url || null);
    await auditInternal(admin.user.id, { action: "dream100.clip", entityType: "Prospect", entityId: v.id, summary: v.url ? "Clip added to their page" : "Clip taken off their page" });
    refresh();
    return okVoid(v.url ? "Clip saved. It shows near the top of their page." : "Clip removed.");
  });
}

const publishSchema = z.object({ id, live: z.enum(["yes", "no"]) });

export async function publishPageAction(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  return guarded(async () => {
    const admin = await requireInternalStrict("acquisition.manage");
    const v = parseForm(publishSchema, formData);
    await publish(v.id, v.live === "yes");
    await auditInternal(admin.user.id, { action: "dream100.publish", entityType: "Prospect", entityId: v.id, summary: v.live === "yes" ? "Page put live" : "Page taken down" });
    refresh();
    return okVoid(v.live === "yes" ? "Live. Anyone with the link can open it." : "Taken down. The link stops working.");
  });
}
