import { NextResponse } from "next/server";
import prisma from "../../../../../../lib/prisma";
import { requireAdminSession } from "../../../../../../lib/vaultServer";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/vault/documents/[docId]
 * Streams raw document bytes strictly to authenticated admin sessions.
 */
export async function GET(_request, { params }) {
  const { errorResponse } = await requireAdminSession();
  if (errorResponse) return errorResponse;

  const doc = await prisma.caseDocument.findUnique({
    where: { id: params.docId },
    select: {
      fileName: true,
      mimeType: true,
      data: true,
    },
  });

  if (!doc || !doc.data) {
    return NextResponse.json({ error: "Document not found" }, { status: 404 });
  }

  return new NextResponse(Buffer.from(doc.data), {
    status: 200,
    headers: {
      "Content-Type": doc.mimeType || "application/octet-stream",
      "Content-Disposition": `inline; filename="${encodeURIComponent(doc.fileName || "document")}"`,
      "Cache-Control": "no-store, private",
    },
  });
}
