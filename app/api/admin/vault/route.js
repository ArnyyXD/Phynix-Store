import { NextResponse } from "next/server";
import prisma from "../../../../lib/prisma";
import { NEON_FREE_LIMIT_BYTES, REPORT_STATUSES, normalizePhone } from "../../../../lib/vaultShared";
import {
  REPORT_DOC_METADATA_SELECT,
  buildSearchableText,
  readValidatedFile,
  requireAdminSession,
  serializeReport,
} from "../../../../lib/vaultServer";

export const dynamic = "force-dynamic";

const ALLOWED_STATUS_IDS = new Set(REPORT_STATUSES.map((s) => s.id));

/**
 * GET /api/admin/vault
 * Returns recent verification/scammer records (metadata only) and DB storage usage.
 */
export async function GET() {
  const { errorResponse } = await requireAdminSession();
  if (errorResponse) return errorResponse;

  const [reports, aggregate] = await Promise.all([
    prisma.scammerReport.findMany({
      orderBy: { createdAt: "desc" },
      take: 50,
      include: {
        documents: {
          select: REPORT_DOC_METADATA_SELECT,
          orderBy: { createdAt: "asc" },
        },
      },
    }),
    prisma.caseDocument.aggregate({
      _sum: { sizeBytes: true },
      _count: { id: true },
    }),
  ]);

  const usedBytes = aggregate._sum.sizeBytes || 0;
  return NextResponse.json({
    reports: reports.map(serializeReport),
    storageStats: {
      documentCount: aggregate._count.id || 0,
      usedBytes,
      limitBytes: NEON_FREE_LIMIT_BYTES,
      percentUsed: Number(((usedBytes / NEON_FREE_LIMIT_BYTES) * 100).toFixed(3)),
    },
  });
}

/**
 * POST /api/admin/vault
 * Creates a new verification/scammer report with Gov ID, phone, and mail ownership screenshot.
 * Enforces strict <= 50 KB per document on the server.
 */
export async function POST(request) {
  const { session, errorResponse } = await requireAdminSession();
  if (errorResponse) return errorResponse;

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid multipart form payload" }, { status: 400 });
  }

  const rawStatus = String(formData.get("status") || "verified_seller").trim();
  const status = ALLOWED_STATUS_IDS.has(rawStatus) ? rawStatus : "verified_seller";
  const sellerName = String(formData.get("sellerName") || "").trim() || null;
  const phone = String(formData.get("phone") || "").trim();
  const phoneNormalized = normalizePhone(phone);
  const email = String(formData.get("email") || "").trim() || null;
  const upiId = String(formData.get("upiId") || "").trim() || null;
  const game = String(formData.get("game") || "").trim() || null;
  const gameHandle = String(formData.get("gameHandle") || "").trim() || null;
  const notes = String(formData.get("notes") || "").trim() || null;

  if (!phone || phoneNormalized.length < 6) {
    return NextResponse.json(
      { error: "A valid phone number is required." },
      { status: 400 }
    );
  }

  const govIdFile = formData.get("govId");
  const mailFile = formData.get("ownershipMail");
  const extraFile = formData.get("extraProof");

  const govIdRes = await readValidatedFile(govIdFile, "Gov ID");
  if (govIdRes.error) {
    return NextResponse.json({ error: govIdRes.error }, { status: govIdRes.status || 400 });
  }

  const mailRes = await readValidatedFile(mailFile, "Account Ownership Mail Screenshot");
  if (mailRes.error) {
    return NextResponse.json({ error: mailRes.error }, { status: mailRes.status || 400 });
  }

  let extraRes = null;
  if (extraFile && typeof extraFile !== "string" && extraFile.size > 0) {
    extraRes = await readValidatedFile(extraFile, "Additional Proof");
    if (extraRes.error) {
      return NextResponse.json({ error: extraRes.error }, { status: extraRes.status || 400 });
    }
  }

  const govIdDhash = String(formData.get("govIdDhash") || "").trim() || null;
  const govIdOcr = String(formData.get("govIdOcr") || "").trim() || null;
  const mailDhash = String(formData.get("ownershipMailDhash") || "").trim() || null;
  const mailOcr = String(formData.get("ownershipMailOcr") || "").trim() || null;
  const extraDhash = String(formData.get("extraProofDhash") || "").trim() || null;
  const extraOcr = String(formData.get("extraProofOcr") || "").trim() || null;

  const documentsToCreate = [
    {
      docType: "gov_id",
      fileName: govIdRes.fileName,
      mimeType: govIdRes.mimeType,
      sizeBytes: govIdRes.sizeBytes,
      data: govIdRes.buffer,
      sha256: govIdRes.sha256,
      dhash: govIdDhash,
      ocrText: govIdOcr,
    },
    {
      docType: "ownership_mail",
      fileName: mailRes.fileName,
      mimeType: mailRes.mimeType,
      sizeBytes: mailRes.sizeBytes,
      data: mailRes.buffer,
      sha256: mailRes.sha256,
      dhash: mailDhash,
      ocrText: mailOcr,
    },
  ];

  if (extraRes) {
    documentsToCreate.push({
      docType: "extra_proof",
      fileName: extraRes.fileName,
      mimeType: extraRes.mimeType,
      sizeBytes: extraRes.sizeBytes,
      data: extraRes.buffer,
      sha256: extraRes.sha256,
      dhash: extraDhash,
      ocrText: extraOcr,
    });
  }

  const searchableText = buildSearchableText({
    sellerName,
    phone,
    email,
    upiId,
    game,
    gameHandle,
    notes,
    ocrChunks: [govIdOcr, mailOcr, extraOcr],
  });

  const created = await prisma.scammerReport.create({
    data: {
      status,
      sellerName,
      phone,
      phoneNormalized,
      email,
      upiId,
      game,
      gameHandle,
      notes,
      searchableText,
      createdByEmail: session.user.email,
      documents: {
        create: documentsToCreate,
      },
    },
    include: {
      documents: {
        select: REPORT_DOC_METADATA_SELECT,
        orderBy: { createdAt: "asc" },
      },
    },
  });

  return NextResponse.json({ report: serializeReport(created) }, { status: 201 });
}
