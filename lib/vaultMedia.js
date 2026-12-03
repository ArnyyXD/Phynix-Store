import { MAX_DOC_BYTES } from "./vaultShared";

/**
 * Validates that a selected File does not exceed 50 KB (51,200 bytes).
 */
export function validateFileUnder50KB(file) {
  if (!file) {
    return { ok: false, sizeBytes: 0, sizeKB: "0.0" };
  }
  return {
    ok: file.size <= MAX_DOC_BYTES,
    sizeBytes: file.size,
    sizeKB: (file.size / 1024).toFixed(1),
  };
}

/**
 * Computes SHA-256 hex digest of a File in the browser.
 */
export async function computeSha256(file) {
  const buffer = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Computes a 64-bit perceptual difference hash (dHash) via a 9x8 canvas
 * so identical, resized, or recompressed screenshots match visually.
 */
export function computeDHash(file) {
  return new Promise((resolve) => {
    if (!file || !file.type.startsWith("image/")) {
      resolve(null);
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 9;
        canvas.height = 8;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, 9, 8);
        const { data } = ctx.getImageData(0, 0, 9, 8);

        let bits = "";
        for (let y = 0; y < 8; y++) {
          for (let x = 0; x < 8; x++) {
            const leftIdx = (y * 9 + x) * 4;
            const rightIdx = (y * 9 + (x + 1)) * 4;
            const leftGray =
              0.299 * data[leftIdx] +
              0.587 * data[leftIdx + 1] +
              0.114 * data[leftIdx + 2];
            const rightGray =
              0.299 * data[rightIdx] +
              0.587 * data[rightIdx + 1] +
              0.114 * data[rightIdx + 2];
            bits += leftGray > rightGray ? "1" : "0";
          }
        }

        let hex = "";
        for (let i = 0; i < 64; i += 4) {
          hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
        }
        resolve(hex);
      } catch {
        resolve(null);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

/**
 * Extracts readable text from an image in the admin browser via tesseract.js.
 * Returns empty string gracefully if the file is non-image or OCR fails.
 */
export async function extractOcrText(file) {
  if (!file || !file.type.startsWith("image/")) {
    return "";
  }
  let worker = null;
  try {
    const { createWorker } = await import("tesseract.js");
    worker = await createWorker("eng");
    const result = await worker.recognize(file);
    return (result?.data?.text || "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 4000);
  } catch (err) {
    console.warn("OCR extraction skipped:", err);
    return "";
  } finally {
    if (worker) {
      await worker.terminate().catch(() => {});
    }
  }
}

/**
 * Extracts SHA-256, dHash, and OCR text for a validated <= 50 KB file.
 */
export async function analyzeVaultFile(file) {
  const [sha256, dhash, ocrText] = await Promise.all([
    computeSha256(file),
    computeDHash(file),
    extractOcrText(file),
  ]);
  return { sha256, dhash, ocrText };
}
