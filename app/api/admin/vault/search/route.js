import { NextResponse } from "next/server";
import prisma from "../../../../../lib/prisma";
import { hammingDistanceHex, normalizePhone } from "../../../../../lib/vaultShared";
import {
  REPORT_DOC_METADATA_SELECT,
  requireAdminSession,
  serializeReport,
} from "../../../../../lib/vaultServer";

export const dynamic = "force-dynamic";

const DHASH_MATCH_THRESHOLD = 12; // max differing bits out of 64

/**
 * Extracts distinctive searchable tokens (phones, emails, UPI IDs, IDs) from OCR text.
 */
function extractSearchTokens(ocrText) {
  if (!ocrText) return [];
  const rawTokens = ocrText
    .split(/[\s,;|]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 4);

  const unique = new Set();
  for (const token of rawTokens) {
    unique.add(token);
    const digits = normalizePhone(token);
    if (digits.length >= 7) {
      unique.add(digits);
    }
    if (unique.size >= 15) break;
  }
  return Array.from(unique);
}

/**
 * POST /api/admin/vault/search
 * Searches ScammerReport & CaseDocument by text, normalized phone, SHA-256, dHash, and OCR tokens.
 */
export async function POST(request) {
  const { errorResponse } = await requireAdminSession();
  if (errorResponse) return errorResponse;

  const body = await request.json().catch(() => ({}));
  const query = String(body.query || "").trim();
  const statusFilter = String(body.status || "").trim();
  const imageSha256 = String(body.sha256 || "").trim().toLowerCase() || null;
  const imageDhash = String(body.dhash || "").trim().toLowerCase() || null;
  const imageOcr = String(body.ocrText || "").trim() || "";

  const normalizedQueryPhone = normalizePhone(query);
  const ocrTokens = extractSearchTokens(imageOcr);

  // Build scored map keyed by reportId
  const matchesByReportId = new Map();

  function addMatch(report, score, reason) {
    const existing = matchesByReportId.get(report.id);
    if (!existing) {
      matchesByReportId.set(report.id, {
        report,
        score,
        reasons: new Set([reason]),
      });
    } else {
      existing.score += score;
      existing.reasons.add(reason);
    }
  }

  // 1. Text + Phone search
  if (query) {
    const textOrClauses = [
      { sellerName: { contains: query, mode: "insensitive" } },
      { phone: { contains: query, mode: "insensitive" } },
      { email: { contains: query, mode: "insensitive" } },
      { upiId: { contains: query, mode: "insensitive" } },
      { gameHandle: { contains: query, mode: "insensitive" } },
      { notes: { contains: query, mode: "insensitive" } },
      { searchableText: { contains: query, mode: "insensitive" } },
    ];
    if (normalizedQueryPhone.length >= 4) {
      textOrClauses.push({ phoneNormalized: { contains: normalizedQueryPhone } });
    }

    const textHits = await prisma.scammerReport.findMany({
      where: {
        ...(statusFilter ? { status: statusFilter } : {}),
        OR: textOrClauses,
      },
      include: {
        documents: { select: REPORT_DOC_METADATA_SELECT, orderBy: { createdAt: "asc" } },
      },
      take: 40,
      orderBy: { updatedAt: "desc" },
    });

    for (const report of textHits) {
      const reasons = [];
      if (normalizedQueryPhone.length >= 4 && report.phoneNormalized.includes(normalizedQueryPhone)) {
        reasons.push("Phone Match");
      }
      if (report.email?.toLowerCase().includes(query.toLowerCase())) {
        reasons.push("Email Match");
      }
      if (report.upiId?.toLowerCase().includes(query.toLowerCase())) {
        reasons.push("UPI Match");
      }
      if (report.gameHandle?.toLowerCase().includes(query.toLowerCase())) {
        reasons.push("Handle Match");
      }
      if (reasons.length === 0) {
        reasons.push("Text / OCR Match");
      }
      for (const r of reasons) {
        addMatch(report, r === "Phone Match" ? 90 : 70, r);
      }
    }
  }

  // 2. Exact image hash (SHA-256)
  if (imageSha256) {
    const exactDocs = await prisma.caseDocument.findMany({
      where: {
        sha256: imageSha256,
        ...(statusFilter ? { report: { status: statusFilter } } : {}),
      },
      include: {
        report: {
          include: {
            documents: { select: REPORT_DOC_METADATA_SELECT, orderBy: { createdAt: "asc" } },
          },
        },
      },
    });
    for (const doc of exactDocs) {
      addMatch(doc.report, 100, `Exact Image Match (${doc.docType})`);
    }
  }

  // 3. Perceptual dHash visual similarity search across stored document hashes
  if (imageDhash && imageDhash.length === 16) {
    const hashCandidates = await prisma.caseDocument.findMany({
      where: {
        dhash: { not: null },
        ...(statusFilter ? { report: { status: statusFilter } } : {}),
      },
      select: {
        id: true,
        docType: true,
        dhash: true,
        reportId: true,
      },
    });

    const closeReportHits = [];
    for (const cand of hashCandidates) {
      const dist = hammingDistanceHex(imageDhash, cand.dhash);
      if (dist <= DHASH_MATCH_THRESHOLD) {
        closeReportHits.push({ reportId: cand.reportId, docType: cand.docType, dist });
      }
    }

    if (closeReportHits.length > 0) {
      const reportIds = Array.from(new Set(closeReportHits.map((h) => h.reportId)));
      const matchedReports = await prisma.scammerReport.findMany({
        where: { id: { in: reportIds } },
        include: {
          documents: { select: REPORT_DOC_METADATA_SELECT, orderBy: { createdAt: "asc" } },
        },
      });
      const reportMap = new Map(matchedReports.map((r) => [r.id, r]));

      for (const hit of closeReportHits) {
        const report = reportMap.get(hit.reportId);
        if (!report) continue;
        const similarity = Math.round(((64 - hit.dist) / 64) * 100);
        addMatch(report, 85 - hit.dist * 2, `Visual Image Similarity ${similarity}% (${hit.docType})`);
      }
    }
  }

  // 4. OCR token matching from uploaded query screenshot
  if (ocrTokens.length > 0) {
    const ocrOrClauses = ocrTokens.flatMap((token) => [
      { phoneNormalized: { contains: token } },
      { searchableText: { contains: token, mode: "insensitive" } },
    ]);

    const ocrReports = await prisma.scammerReport.findMany({
      where: {
        ...(statusFilter ? { status: statusFilter } : {}),
        OR: ocrOrClauses,
      },
      include: {
        documents: { select: REPORT_DOC_METADATA_SELECT, orderBy: { createdAt: "asc" } },
      },
      take: 30,
    });

    for (const report of ocrReports) {
      const haystack = `${report.phoneNormalized} ${report.searchableText}`.toLowerCase();
      const matchedTokens = ocrTokens.filter((t) => haystack.includes(t.toLowerCase()));
      if (matchedTokens.length > 0) {
        addMatch(
          report,
          Math.min(80, 40 + matchedTokens.length * 10),
          `Image OCR Match (${matchedTokens.slice(0, 3).join(", ")})`
        );
      }
    }
  }

  // If no query and no image criteria were provided, return filtered recent reports
  if (!query && !imageSha256 && !imageDhash && ocrTokens.length === 0) {
    const recent = await prisma.scammerReport.findMany({
      where: statusFilter ? { status: statusFilter } : undefined,
      include: {
        documents: { select: REPORT_DOC_METADATA_SELECT, orderBy: { createdAt: "asc" } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    });
    return NextResponse.json({
      results: recent.map((r) => ({
        report: serializeReport(r),
        score: 0,
        reasons: [],
      })),
    });
  }

  const results = Array.from(matchesByReportId.values())
    .sort((a, b) => b.score - a.score)
    .map((entry) => ({
      report: serializeReport(entry.report),
      score: entry.score,
      reasons: Array.from(entry.reasons),
    }));

  return NextResponse.json({ results, extractedQueryOcr: imageOcr });
}
