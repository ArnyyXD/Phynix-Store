"use client";

import { useCallback, useEffect, useState } from "react";
import { GAMES } from "../../lib/games";
import { analyzeVaultFile, validateFileUnder50KB } from "../../lib/vaultMedia";
import {
  DOC_TYPE_LABELS,
  MAX_DOC_BYTES,
  NEON_FREE_LIMIT_BYTES,
  REPORT_STATUSES,
  formatBytes,
} from "../../lib/vaultShared";
import styles from "./ScammerVaultPanel.module.css";

const EMPTY_FORM = {
  status: "verified_seller",
  sellerName: "",
  phone: "",
  email: "",
  upiId: "",
  game: "",
  gameHandle: "",
  notes: "",
};

const EMPTY_DOC_SLOT = {
  file: null,
  sizeBytes: 0,
  sha256: "",
  dhash: "",
  ocrText: "",
  analyzing: false,
};

const STATUS_BADGE_MAP = {
  verified_seller: { label: "VERIFIED SELLER", className: "badgeVerified" },
  flagged_scammer: { label: "FLAGGED SCAMMER", className: "badgeScammer" },
  under_review: { label: "UNDER REVIEW", className: "badgeReview" },
};

export default function ScammerVaultPanel({ showToast }) {
  const [reports, setReports] = useState([]);
  const [storageStats, setStorageStats] = useState({
    documentCount: 0,
    usedBytes: 0,
    limitBytes: NEON_FREE_LIMIT_BYTES,
    percentUsed: 0,
  });
  const [loading, setLoading] = useState(true);

  // Add record state
  const [showAddForm, setShowAddForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [govIdDoc, setGovIdDoc] = useState(EMPTY_DOC_SLOT);
  const [mailDoc, setMailDoc] = useState(EMPTY_DOC_SLOT);
  const [extraDoc, setExtraDoc] = useState(EMPTY_DOC_SLOT);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  // Popup modal when any stored document > 50 KB
  const [sizePopup, setSizePopup] = useState(null);

  // Search state (text + image)
  const [searchQuery, setSearchQuery] = useState("");
  const [searchStatus, setSearchStatus] = useState("");
  const [searchImage, setSearchImage] = useState(null); // { fileName, sha256, dhash, ocrText, previewUrl, analyzing }
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState(null); // null = show recent list
  const [extractedQueryOcr, setExtractedQueryOcr] = useState("");

  // Document viewer modal
  const [previewDoc, setPreviewDoc] = useState(null);
  const [busyReportId, setBusyReportId] = useState(null);

  const fetchVault = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/vault");
      if (res.ok) {
        const data = await res.json();
        setReports(data.reports || []);
        if (data.storageStats) setStorageStats(data.storageStats);
      }
    } catch (err) {
      console.error("Failed to fetch vault:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchVault();
  }, [fetchVault]);

  async function handleDocSelect(e, setter, label) {
    const file = e.target.files?.[0];
    if (!file) return;

    const check = validateFileUnder50KB(file);
    if (!check.ok) {
      e.target.value = "";
      setter(EMPTY_DOC_SLOT);
      setSizePopup({
        label,
        fileName: file.name,
        sizeKB: check.sizeKB,
      });
      return;
    }

    setter({
      file,
      sizeBytes: file.size,
      sha256: "",
      dhash: "",
      ocrText: "",
      analyzing: true,
    });

    const analyzed = await analyzeVaultFile(file);
    setter({
      file,
      sizeBytes: file.size,
      sha256: analyzed.sha256 || "",
      dhash: analyzed.dhash || "",
      ocrText: analyzed.ocrText || "",
      analyzing: false,
    });
  }

  async function handleSaveReport(e) {
    e.preventDefault();
    setFormError("");

    if (!form.phone.trim()) {
      setFormError("Seller phone number is required.");
      return;
    }
    if (!govIdDoc.file) {
      setFormError("Seller Government ID (< 50 KB) is required.");
      return;
    }
    if (!mailDoc.file) {
      setFormError("Account ownership mail screenshot (< 50 KB) is required.");
      return;
    }
    if (govIdDoc.sizeBytes > MAX_DOC_BYTES || mailDoc.sizeBytes > MAX_DOC_BYTES || (extraDoc.file && extraDoc.sizeBytes > MAX_DOC_BYTES)) {
      setSizePopup({
        label: "Uploaded Document",
        fileName: "Selected file",
        sizeKB: "> 50.0",
      });
      return;
    }

    setSubmitting(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      fd.append("govId", govIdDoc.file);
      fd.append("govIdDhash", govIdDoc.dhash);
      fd.append("govIdOcr", govIdDoc.ocrText);

      fd.append("ownershipMail", mailDoc.file);
      fd.append("ownershipMailDhash", mailDoc.dhash);
      fd.append("ownershipMailOcr", mailDoc.ocrText);

      if (extraDoc.file) {
        fd.append("extraProof", extraDoc.file);
        fd.append("extraProofDhash", extraDoc.dhash);
        fd.append("extraProofOcr", extraDoc.ocrText);
      }

      const res = await fetch("/api/admin/vault", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();

      if (!res.ok) {
        if (res.status === 413) {
          setSizePopup({
            label: "Document Upload",
            fileName: "Selected file",
            sizeKB: "> 50.0",
          });
        }
        throw new Error(data.error || "Failed to save record.");
      }

      setForm(EMPTY_FORM);
      setGovIdDoc(EMPTY_DOC_SLOT);
      setMailDoc(EMPTY_DOC_SLOT);
      setExtraDoc(EMPTY_DOC_SLOT);
      setShowAddForm(false);
      setSearchResults(null);
      await fetchVault();
      showToast?.("Verification / scammer record saved to Neon vault.");
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSearchImagePick(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    const previewUrl = URL.createObjectURL(file);

    setSearchImage({
      fileName: file.name,
      previewUrl,
      sha256: "",
      dhash: "",
      ocrText: "",
      analyzing: true,
    });

    const analyzed = await analyzeVaultFile(file);
    const nextImg = {
      fileName: file.name,
      previewUrl,
      sha256: analyzed.sha256 || "",
      dhash: analyzed.dhash || "",
      ocrText: analyzed.ocrText || "",
      analyzing: false,
    };
    setSearchImage(nextImg);
    await executeSearch(searchQuery, searchStatus, nextImg);
  }

  function clearSearchImage() {
    if (searchImage?.previewUrl) {
      URL.revokeObjectURL(searchImage.previewUrl);
    }
    setSearchImage(null);
    setExtractedQueryOcr("");
  }

  async function executeSearch(q = searchQuery, status = searchStatus, imgObj = searchImage) {
    setSearching(true);
    try {
      const res = await fetch("/api/admin/vault/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: q,
          status,
          sha256: imgObj?.sha256 || null,
          dhash: imgObj?.dhash || null,
          ocrText: imgObj?.ocrText || "",
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setSearchResults(data.results || []);
        setExtractedQueryOcr(data.extractedQueryOcr || "");
      }
    } catch (err) {
      console.error("Vault search error:", err);
    } finally {
      setSearching(false);
    }
  }

  function handleResetSearch() {
    setSearchQuery("");
    setSearchStatus("");
    clearSearchImage();
    setSearchResults(null);
  }

  async function handleStatusChange(reportId, nextStatus) {
    setBusyReportId(reportId);
    try {
      const res = await fetch(`/api/admin/vault/${reportId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        const { report } = await res.json();
        setReports((prev) => prev.map((r) => (r.id === report.id ? report : r)));
        setSearchResults((prev) =>
          prev ? prev.map((item) => (item.report.id === report.id ? { ...item, report } : item)) : prev
        );
        showToast?.("Record status updated.");
      }
    } catch {}
    setBusyReportId(null);
  }

  async function handleDeleteReport(reportId, phone) {
    if (!window.confirm(`Delete vault record for "${phone}" and free its stored documents from Neon?`)) {
      return;
    }
    setBusyReportId(reportId);
    try {
      const res = await fetch(`/api/admin/vault/${reportId}`, { method: "DELETE" });
      if (res.ok) {
        setReports((prev) => prev.filter((r) => r.id !== reportId));
        setSearchResults((prev) =>
          prev ? prev.filter((item) => item.report.id !== reportId) : prev
        );
        await fetchVault();
        showToast?.("Record deleted and storage freed.");
      }
    } catch {}
    setBusyReportId(null);
  }

  const displayedItems =
    searchResults !== null
      ? searchResults
      : reports.map((report) => ({ report, score: 0, reasons: [] }));

  const anyDocAnalyzing = govIdDoc.analyzing || mailDoc.analyzing || extraDoc.analyzing;

  return (
    <div className={styles.vaultRoot}>
      {/* Strict <= 50 KB Popup Alert Modal */}
      {sizePopup && (
        <div
          className={styles.modalBackdrop}
          role="dialog"
          aria-modal="true"
          aria-labelledby="size-limit-modal-title"
          onClick={() => setSizePopup(null)}
        >
          <div className={styles.modalCard} onClick={(e) => e.stopPropagation()}>
            <div className={styles.modalIcon}>⚠️</div>
            <h3 id="size-limit-modal-title" className={styles.modalTitle}>
              Upload Below 50 KB Only
            </h3>
            <p className={styles.modalBody}>
              <strong>{sizePopup.fileName}</strong> ({sizePopup.label}) is{" "}
              <span className={styles.modalHighlight}>{sizePopup.sizeKB} KB</span>, which exceeds
              the <strong>50 KB (51,200 bytes)</strong> limit.
            </p>
            <p className={styles.modalSub}>
              Our Neon PostgreSQL database is on the <strong>200 MB free subscription</strong>, so
              please compress or resize the image below 50 KB before uploading.
            </p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => setSizePopup(null)}
            >
              Got It — Upload Below 50 KB
            </button>
          </div>
        </div>
      )}

      {/* Document Preview Lightbox */}
      {previewDoc && (
        <div
          className={styles.modalBackdrop}
          role="dialog"
          aria-modal="true"
          onClick={() => setPreviewDoc(null)}
        >
          <div className={styles.previewModal} onClick={(e) => e.stopPropagation()}>
            <div className={styles.previewHeader}>
              <div>
                <div className={styles.previewTitle}>
                  {DOC_TYPE_LABELS[previewDoc.docType] || previewDoc.docType} — {previewDoc.fileName}
                </div>
                <div className={styles.previewMeta}>
                  {formatBytes(previewDoc.sizeBytes)} • SHA-256: {previewDoc.sha256.slice(0, 16)}…
                </div>
              </div>
              <button
                type="button"
                className={styles.closeBtn}
                onClick={() => setPreviewDoc(null)}
              >
                ✕ Close
              </button>
            </div>

            {previewDoc.mimeType?.startsWith("image/") ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                src={`/api/admin/vault/documents/${previewDoc.id}`}
                alt={previewDoc.fileName}
                className={styles.previewImg}
              />
            ) : (
              <div className={styles.nonImageBox}>
                <a
                  href={`/api/admin/vault/documents/${previewDoc.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-primary"
                >
                  Open Document ↗
                </a>
              </div>
            )}

            {previewDoc.ocrText && (
              <div className={styles.ocrBox}>
                <span className={styles.ocrLabel}>Extracted OCR Text:</span>
                <p className={styles.ocrContent}>{previewDoc.ocrText}</p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Header + 200 MB Quota Meter */}
      <div className={styles.topBar}>
        <div>
          <h2 className={styles.title}>Seller Verification &amp; Scammer Vault</h2>
          <p className={styles.subtitle}>
            Admin-only Neon PostgreSQL vault for Gov IDs, phone numbers &amp; account ownership mail
            proofs (max 50 KB per document). Search by text or upload a screenshot.
          </p>
        </div>
        <button
          type="button"
          className="btn-primary"
          onClick={() => setShowAddForm((v) => !v)}
        >
          {showAddForm ? "✕ Close Upload Form" : "+ Add Seller / Scammer Record"}
        </button>
      </div>

      <div className={styles.quotaBarCard}>
        <div className={styles.quotaRow}>
          <span className={styles.quotaLabel}>
            Neon Free-Tier Vault Storage ({storageStats.documentCount} documents stored)
          </span>
          <span className={styles.quotaNumbers}>
            {formatBytes(storageStats.usedBytes)} / 200 MB ({storageStats.percentUsed}%)
          </span>
        </div>
        <div className={styles.quotaTrack}>
          <div
            className={styles.quotaFill}
            style={{ width: `${Math.min(100, Math.max(0.4, storageStats.percentUsed))}%` }}
          />
        </div>
      </div>

      {/* Add Record Form */}
      {showAddForm && (
        <form className={styles.formCard} onSubmit={handleSaveReport}>
          <div className={styles.formHeader}>
            <h3 className={styles.formTitle}>Upload Seller Documents &amp; Case Record</h3>
            <span className={styles.limitBadge}>Strict Limit: ≤ 50 KB / File</span>
          </div>

          <div className={styles.formGrid}>
            <label className={styles.field}>
              <span className={styles.label}>Phone Number *</span>
              <input
                type="tel"
                className={styles.input}
                placeholder="+91 98765 43210"
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                required
              />
            </label>

            <label className={styles.field}>
              <span className={styles.label}>Record Status *</span>
              <select
                className={styles.input}
                value={form.status}
                onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
              >
                {REPORT_STATUSES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>

            <label className={styles.field}>
              <span className={styles.label}>Seller Name / Alias</span>
              <input
                type="text"
                className={styles.input}
                placeholder="e.g. Rahul Sharma / @alias"
                value={form.sellerName}
                onChange={(e) => setForm((f) => ({ ...f, sellerName: e.target.value }))}
              />
            </label>

            <label className={styles.field}>
              <span className={styles.label}>Account Email</span>
              <input
                type="email"
                className={styles.input}
                placeholder="seller@gmail.com"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              />
            </label>

            <label className={styles.field}>
              <span className={styles.label}>UPI ID</span>
              <input
                type="text"
                className={styles.input}
                placeholder="name@okaxis"
                value={form.upiId}
                onChange={(e) => setForm((f) => ({ ...f, upiId: e.target.value }))}
              />
            </label>

            <label className={styles.field}>
              <span className={styles.label}>Game &amp; Handle / Tag</span>
              <div className={styles.splitRow}>
                <select
                  className={styles.input}
                  value={form.game}
                  onChange={(e) => setForm((f) => ({ ...f, game: e.target.value }))}
                >
                  <option value="">Any game</option>
                  {GAMES.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  className={styles.input}
                  placeholder="Riot#TAG / UID"
                  value={form.gameHandle}
                  onChange={(e) => setForm((f) => ({ ...f, gameHandle: e.target.value }))}
                />
              </div>
            </label>
          </div>

          <label className={styles.field} style={{ marginTop: 14 }}>
            <span className={styles.label}>Case Notes / Scammer Proof Summary</span>
            <textarea
              rows={2}
              className={styles.textarea}
              placeholder="Any extra context (recovery history, scam report links, Discord/Instagram handle)..."
              value={form.notes}
              onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
            />
          </label>

          {/* Document Uploads (each strictly <= 50 KB) */}
          <div className={styles.uploadGrid}>
            <DocUploadSlot
              id="vault-gov-id"
              title="1. Government ID *"
              subtitle="Aadhaar / PAN / DL (below 50 KB)"
              doc={govIdDoc}
              onChange={(e) => handleDocSelect(e, setGovIdDoc, "Gov ID")}
              onClear={() => setGovIdDoc(EMPTY_DOC_SLOT)}
            />
            <DocUploadSlot
              id="vault-mail-proof"
              title="2. Account Ownership Mail Screenshot *"
              subtitle="Original email / welcome mail proof (below 50 KB)"
              doc={mailDoc}
              onChange={(e) => handleDocSelect(e, setMailDoc, "Account Ownership Mail Screenshot")}
              onClear={() => setMailDoc(EMPTY_DOC_SLOT)}
            />
            <DocUploadSlot
              id="vault-extra-proof"
              title="3. Additional Proof (Optional)"
              subtitle="Chat / payment / extra screenshot (below 50 KB)"
              doc={extraDoc}
              onChange={(e) => handleDocSelect(e, setExtraDoc, "Additional Proof")}
              onClear={() => setExtraDoc(EMPTY_DOC_SLOT)}
            />
          </div>

          {formError && <div className={styles.formError}>{formError}</div>}

          <div className={styles.formActions}>
            <button
              type="submit"
              className="btn-primary"
              disabled={submitting || anyDocAnalyzing}
            >
              {anyDocAnalyzing
                ? "Running OCR & Hashing..."
                : submitting
                ? "Saving to Neon Vault..."
                : "Save Record to Vault"}
            </button>
          </div>
        </form>
      )}

      {/* Text + Image Search Panel */}
      <div className={styles.searchCard}>
        <div className={styles.searchHeader}>
          <h3 className={styles.searchTitle}>Search Vault by Text or Image</h3>
          <span className={styles.searchHint}>
            Matches phone, email, UPI, handle, extracted OCR text, SHA-256 &amp; visual dHash
          </span>
        </div>

        <form
          className={styles.searchForm}
          onSubmit={(e) => {
            e.preventDefault();
            executeSearch(searchQuery, searchStatus, searchImage);
          }}
        >
          <input
            type="text"
            className={styles.searchInput}
            placeholder="Search phone, email, UPI, Riot/BGMI ID, seller name, or OCR text..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />

          <select
            className={styles.statusSelect}
            value={searchStatus}
            onChange={(e) => {
              const next = e.target.value;
              setSearchStatus(next);
              executeSearch(searchQuery, next, searchImage);
            }}
          >
            <option value="">All Statuses</option>
            {REPORT_STATUSES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>

          <label className={styles.imageSearchBtn}>
            <input
              type="file"
              accept="image/*"
              className={styles.hiddenInput}
              onChange={handleSearchImagePick}
            />
            <span>{searchImage?.analyzing ? "Analyzing Image..." : "🖼️ Search by Image"}</span>
          </label>

          <button type="submit" className="btn-primary" disabled={searching || searchImage?.analyzing}>
            {searching ? "Searching..." : "Search"}
          </button>

          {(searchResults !== null || searchQuery || searchStatus || searchImage) && (
            <button type="button" className={styles.resetBtn} onClick={handleResetSearch}>
              Reset
            </button>
          )}
        </form>

        {searchImage && (
          <div className={styles.activeImageSearch}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={searchImage.previewUrl} alt="Query" className={styles.queryThumb} />
            <div className={styles.queryMeta}>
              <strong>Query Image:</strong> {searchImage.fileName}
              {searchImage.analyzing
                ? " — Extracting OCR text & perceptual dHash..."
                : ` • dHash: ${searchImage.dhash || "n/a"}${
                    extractedQueryOcr ? ` • OCR: "${extractedQueryOcr.slice(0, 120)}"` : ""
                  }`}
            </div>
            <button type="button" className={styles.closeBtn} onClick={clearSearchImage}>
              ✕
            </button>
          </div>
        )}
      </div>

      {/* Results List */}
      {loading ? (
        <div className={styles.emptyBox}>Loading vault records…</div>
      ) : displayedItems.length === 0 ? (
        <div className={styles.emptyBox}>
          {searchResults !== null
            ? "No matching records found for that text or image."
            : "No verification or scammer records stored yet."}
        </div>
      ) : (
        <div className={styles.resultsList}>
          {displayedItems.map(({ report, reasons }) => {
            const badge = STATUS_BADGE_MAP[report.status] || STATUS_BADGE_MAP.under_review;
            const isBusy = busyReportId === report.id;

            return (
              <div key={report.id} className={styles.resultCard}>
                <div className={styles.resultTop}>
                  <div className={styles.resultIdentity}>
                    <span className={`${styles.badge} ${styles[badge.className]}`}>
                      {badge.label}
                    </span>
                    <span className={styles.resultPhone}>📞 {report.phone}</span>
                    {report.sellerName && (
                      <span className={styles.resultName}>• {report.sellerName}</span>
                    )}
                  </div>

                  <div className={styles.resultActions}>
                    <select
                      className={styles.inlineSelect}
                      value={report.status}
                      disabled={isBusy}
                      onChange={(e) => handleStatusChange(report.id, e.target.value)}
                      aria-label="Change record status"
                    >
                      {REPORT_STATUSES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className={styles.deleteBtn}
                      disabled={isBusy}
                      onClick={() => handleDeleteReport(report.id, report.phone)}
                    >
                      {isBusy ? "…" : "🗑️ Delete"}
                    </button>
                  </div>
                </div>

                {reasons.length > 0 && (
                  <div className={styles.reasonRow}>
                    {reasons.map((r) => (
                      <span key={r} className={styles.reasonChip}>
                        ✓ {r}
                      </span>
                    ))}
                  </div>
                )}

                <div className={styles.metaGrid}>
                  {report.email && <span><strong>Email:</strong> {report.email}</span>}
                  {report.upiId && <span><strong>UPI:</strong> {report.upiId}</span>}
                  {(report.game || report.gameHandle) && (
                    <span>
                      <strong>Game:</strong> {[report.game, report.gameHandle].filter(Boolean).join(" / ")}
                    </span>
                  )}
                  <span>
                    <strong>Added:</strong>{" "}
                    {new Date(report.createdAt).toLocaleDateString("en-IN", {
                      day: "numeric",
                      month: "short",
                      year: "numeric",
                    })}
                  </span>
                </div>

                {report.notes && <p className={styles.notes}>{report.notes}</p>}

                <div className={styles.docRow}>
                  {report.documents.map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      className={styles.docChip}
                      onClick={() => setPreviewDoc(doc)}
                    >
                      <span className={styles.docChipType}>
                        {DOC_TYPE_LABELS[doc.docType] || doc.docType}
                      </span>
                      <span className={styles.docChipMeta}>
                        {formatBytes(doc.sizeBytes)} {doc.ocrText ? "• OCR" : ""} ↗
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function DocUploadSlot({ id, title, subtitle, doc, onChange, onClear }) {
  return (
    <div className={styles.uploadSlot}>
      <div className={styles.uploadSlotHead}>
        <span className={styles.label}>{title}</span>
        <span className={styles.uploadSub}>{subtitle}</span>
      </div>

      {!doc.file ? (
        <label htmlFor={id} className={styles.dropLabel}>
          <input
            id={id}
            type="file"
            accept="image/*,.pdf"
            className={styles.hiddenInput}
            onChange={onChange}
          />
          <span>Choose File (≤ 50 KB)</span>
        </label>
      ) : (
        <div className={styles.selectedDocBox}>
          <div className={styles.selectedDocInfo}>
            <span className={styles.selectedName}>{doc.file.name}</span>
            <span className={styles.selectedMeta}>
              {formatBytes(doc.sizeBytes)} / 50 KB{" "}
              {doc.analyzing
                ? "• Extracting OCR & hash..."
                : `✓${doc.ocrText ? ` • OCR: ${doc.ocrText.slice(0, 45)}…` : ""}`}
            </span>
          </div>
          <button type="button" className={styles.clearDocBtn} onClick={onClear}>
            ✕
          </button>
        </div>
      )}
    </div>
  );
}
