import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db/client";
import { currentUser } from "@/lib/auth/guard";
import { getStorage, orgIdFromStoragePath } from "@/lib/storage";
import { servingHeaders } from "@/lib/storage/sniff";
import { assetInScope } from "@/lib/team/scope";

/** Above this, a download is served by the bucket through a signed URL (FILE-04). */
const DIRECT_DOWNLOAD_BYTES = 4 * 1024 * 1024;

/**
 * Private file access.
 *
 * Uploaded files are NEVER served from a public static path. Every read
 * re-resolves the caller's session and confirms they hold a membership in the
 * organisation that owns the file — a leaked path is not enough to read it.
 *
 * See docs/ARCHITECTURE.md ADR-004.
 */
export async function GET(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  const storagePath = path.join("/");

  const user = await currentUser();
  if (!user) {
    return new NextResponse("Not authenticated", { status: 401 });
  }

  const orgId = orgIdFromStoragePath(storagePath);
  if (!orgId) {
    return new NextResponse("Not found", { status: 404 });
  }

  // The asset row is the authority on ownership; the path alone is not trusted.
  const asset = await prisma.asset.findFirst({
    where: { orgId, storagePath },
    select: { id: true, fileName: true, mimeType: true, orgId: true, contentItemId: true, uploadedById: true, sizeBytes: true, scanState: true },
  });
  if (!asset) {
    return new NextResponse("Not found", { status: 404 });
  }

  // Only an ACTIVE membership counts (TEAM-05: a suspended member reads
  // nothing), and a contractor reads only the files of pieces assigned to
  // them or that they uploaded (TEAM-09).
  let allowed = user.isSuperAdmin;
  if (!allowed) {
    const staff = await prisma.membership.findFirst({
      where: { userId: user.id, status: "active", role: { in: ["internal_operator", "super_admin"] }, org: { kind: "internal" } },
      select: { id: true },
    });
    if (staff) allowed = true;
    else {
      const member = await prisma.membership.findFirst({ where: { userId: user.id, orgId: asset.orgId, status: "active" }, select: { role: true } });
      allowed = Boolean(member) && (member!.role !== "editor" || (await assetInScope(asset.orgId, user.id, member!.role, asset)));
    }
  }

  if (!allowed) {
    return new NextResponse("Forbidden", { status: 403 });
  }

  // FILE-03: a file the scanner flagged is quarantined and never served.
  if (asset.scanState === "infected") {
    return new NextResponse("This file was flagged by the malware scan and is quarantined.", { status: 423 });
  }

  // FILE-04: large files are not streamed through a server function (which has
  // a response size limit); after the checks above, the caller is sent to a
  // five-minute signed storage URL that serves the same safe headers.
  const store = getStorage() as { signedGetUrl?: (p: string, s?: number, now?: Date, r?: { contentType?: string; contentDisposition?: string }) => string };
  if (store.signedGetUrl && (asset.sizeBytes ?? 0) > DIRECT_DOWNLOAD_BYTES) {
    const h = servingHeaders(asset.mimeType, asset.fileName, asset.sizeBytes ?? 0);
    const url = store.signedGetUrl(storagePath, 300, new Date(), { contentType: h["Content-Type"], contentDisposition: h["Content-Disposition"] });
    return NextResponse.redirect(url, { status: 302, headers: { "cache-control": "private, no-store", "referrer-policy": "no-referrer" } });
  }

  try {
    const buffer = await getStorage().get(storagePath);
    // SEC-02: only raster images, video and audio render inline; everything
    // else (including any legacy SVG) downloads with a neutral type, and every
    // response is sandboxed so a stored file cannot run script on this origin.
    const size = buffer.byteLength;
    // iPhones only play a video if they can ask for part of it.
    const m = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
    if (m && (m[1] || m[2])) {
      const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2]));
      const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      if (start > end || start >= size) return new NextResponse(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
      return new NextResponse(new Uint8Array(buffer.subarray(start, end + 1)), { status: 206, headers: { ...servingHeaders(asset.mimeType, asset.fileName, end - start + 1), "accept-ranges": "bytes", "content-range": `bytes ${start}-${end}/${size}` } });
    }
    return new NextResponse(new Uint8Array(buffer), { headers: { ...servingHeaders(asset.mimeType, asset.fileName, size), "accept-ranges": "bytes" } });
  } catch {
    return new NextResponse("File is no longer available", { status: 404 });
  }
}
