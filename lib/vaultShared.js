export const MAX_DOC_BYTES = 50 * 1024; // 51,200 bytes (strict 50 KB cap)
export const NEON_FREE_LIMIT_BYTES = 200 * 1024 * 1024; // 200 MB free-tier quota

export const REPORT_STATUSES = [
  { id: "verified_seller", label: "Verified Seller" },
  { id: "flagged_scammer", label: "Flagged Scammer" },
  { id: "under_review", label: "Under Review" },
];

export const DOC_TYPE_LABELS = {
  gov_id: "Gov ID",
  ownership_mail: "Ownership Mail Proof",
  extra_proof: "Additional Proof",
};

/**
 * Strips non-digit characters and leading India country code/0 when >10 digits
 * so "+91 93379 74799", "09337974799", and "9337974799" match consistently.
 */
export function normalizePhone(raw) {
  if (!raw) return "";
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    return digits.slice(1);
  }
  return digits;
}

/**
 * Computes Hamming distance between two 64-bit hex perceptual hashes (16 hex chars each).
 */
export function hammingDistanceHex(hexA, hexB) {
  if (!hexA || !hexB || hexA.length !== 16 || hexB.length !== 16) {
    return Number.POSITIVE_INFINITY;
  }
  let dist = 0;
  for (let i = 0; i < 16; i++) {
    const a = parseInt(hexA[i], 16);
    const b = parseInt(hexB[i], 16);
    if (Number.isNaN(a) || Number.isNaN(b)) return Number.POSITIVE_INFINITY;
    let xor = a ^ b;
    while (xor > 0) {
      dist += xor & 1;
      xor >>= 1;
    }
  }
  return dist;
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
