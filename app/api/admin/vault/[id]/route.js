import { NextResponse } from "next/server";
import prisma from "../../../../../lib/prisma";
import { REPORT_STATUSES } from "../../../../../lib/vaultShared";
import {
  REPORT_DOC_METADATA_SELECT,
  buildSearchableText,
  requireAdminSession,
  serializeReport,
} from "../../../../../lib/vaultServer";

const ALLOWED_STATUS_IDS = new Set(REPORT_STATUSES.map((s) => s.id));

/**
 * PATCH /api/admin/vault/[id]
 * Updates report status or admin notes.
 */
export async function PATCH(request, { params }) {
  const { errorResponse } = await requireAdminSession();
  if (errorResponse) return errorResponse;

  const { id } = params;
  const existing = await prisma.scammerReport.findUnique({
    where: { id },
    include: { documents: { select: REPORT_DOC_METADATA_SELECT } },
  });
  if (!existing) {
    return NextResponse.json({ error: "Record not found" }, { status: 404 });
  }

  const body = await request.json().catch(() => ({}));
  const nextStatus =
    body.status && ALLOWED_STATUS_IDS.has(body.status) ? body.status : existing.status;
  const nextNotes = body.notes !== undefined ? String(body.notes || "").trim() || null : existing.notes;

  const searchableText = buildSearchableText({
    sellerName: existing.sellerName,
    phone: existing.phone,
    email: existing.email,
    upiId: existing.upiId,
    game: existing.game,
    gameHandle: existing.gameHandle,
    notes: nextNotes,
    ocrChunks: existing.documents.map((d) => d.ocrText),
  });

  const updated = await prisma.scammerReport.update({
    where: { id },
    data: {
      status: nextStatus,
      notes: nextNotes,
      searchableText,
    },
    include: {
      documents: { select: REPORT_DOC_METADATA_SELECT, orderBy: { createdAt: "asc" } },
    },
  });

  return NextResponse.json({ report: serializeReport(updated) });
}

/**
 * DELETE /api/admin/vault/[id]
 * Deletes a report and cascades deletion of its CaseDocument binary rows.
 */
export async function DELETE(_request, { params }) {
  const { errorResponse } = await requireAdminSession();
  if (errorResponse) return errorResponse;

  const { id } = params;
  try {
    await prisma.scammerReport.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Record not found" }, { status: 404 });
  }
}
