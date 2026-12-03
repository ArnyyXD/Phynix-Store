import crypto from "crypto";
import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "./authOptions";
import { isAdminEmail } from "./admin";
import { MAX_DOC_BYTES, normalizePhone } from "./vaultShared";

/**
 * Verifies the caller has an authenticated admin session.
 * Returns { session } on success or { errorResponse } (403) otherwise.
 */
export async function requireAdminSession() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email || !isAdminEmail(session.user.email)) {
    return {
      errorResponse: NextResponse.json(
        { error: "Forbidden: Admin access required" },
        { status: 403 }
      ),
    };
  }
  return { session };
}

/**
 * Reads an uploaded Web File from FormData and strictly enforces <= 50 KB (51,200 B).
 */
export async function readValidatedFile(file, label) {
  if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
    return { error: `${label} file is required.` };
  }
  if (file.size === 0) {
    return { error: `${label} file is empty.` };
  }
  if (file.size > MAX_DOC_BYTES) {
    return {
      error: `${label} is ${(file.size / 1024).toFixed(
        1
      )} KB. Please upload a file below 50 KB (200 MB DB limit).`,
      status: 413,
    };
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (buffer.byteLength > MAX_DOC_BYTES) {
    return {
      error: `${label} exceeds the 50 KB limit. Please upload a file below 50 KB.`,
      status: 413,
    };
  }

  const sha256 = crypto.createHash("sha256").update(buffer).digest("hex");

  return {
    fileName: (file.name || `${label}.bin`).slice(0, 180),
    mimeType: file.type || "application/octet-stream",
    sizeBytes: buffer.byteLength,
    buffer,
    sha256,
  };
}

/**
 * Builds the consolidated searchableText column from case metadata and document OCR text.
 */
export function buildSearchableText({
  sellerName,
  phone,
  email,
  upiId,
  game,
  gameHandle,
  notes,
  ocrChunks = [],
}) {
  const parts = [
    sellerName,
    phone,
    normalizePhone(phone),
    email,
    upiId,
    game,
    gameHandle,
    notes,
    ...ocrChunks,
  ]
    .filter(Boolean)
    .map((v) => String(v).trim())
    .filter(Boolean);

  return parts.join(" | ").slice(0, 16000);
}

/**
 * Projection that fetches document metadata without streaming binary BYTEA `data`.
 */
export const REPORT_DOC_METADATA_SELECT = {
  id: true,
  docType: true,
  fileName: true,
  mimeType: true,
  sizeBytes: true,
  sha256: true,
  dhash: true,
  ocrText: true,
  createdAt: true,
};

/**
 * Strips raw binary BYTEA `data` before serializing report documents to JSON.
 */
export function serializeReport(report) {
  return {
    id: report.id,
    status: report.status,
    sellerName: report.sellerName,
    phone: report.phone,
    phoneNormalized: report.phoneNormalized,
    email: report.email,
    upiId: report.upiId,
    game: report.game,
    gameHandle: report.gameHandle,
    notes: report.notes,
    searchableText: report.searchableText,
    createdByEmail: report.createdByEmail,
    createdAt: report.createdAt,
    updatedAt: report.updatedAt,
    documents: (report.documents || []).map((doc) => ({
      id: doc.id,
      docType: doc.docType,
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes,
      sha256: doc.sha256,
      dhash: doc.dhash,
      ocrText: doc.ocrText,
      createdAt: doc.createdAt,
    })),
  };
}
