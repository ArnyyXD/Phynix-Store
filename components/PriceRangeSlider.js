"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./PriceRangeSlider.module.css";

const DEFAULT_MIN = 0;
const DEFAULT_MAX = 15000;
const DEFAULT_STEP = 500;
const INR_FORMATTER = new Intl.NumberFormat("en-IN");

/**
 * Formats a rupee amount using Indian numbering (e.g. "₹2,000", "₹15,000+").
 */
export function formatIndianPrice(amount, max = DEFAULT_MAX) {
  const formatted = INR_FORMATTER.format(amount);
  return amount >= max ? `₹${formatted}+` : `₹${formatted}`;
}

/**
 * Horizontal dual-handle price range slider with non-crossing thumbs,
 * live Indian currency label, drag tooltip, touch capture, and full ARIA/keyboard support.
 */
export default function PriceRangeSlider({
  min = DEFAULT_MIN,
  max = DEFAULT_MAX,
  step = DEFAULT_STEP,
  value,
  onChange,
  onChangeEnd,
  onReset,
}) {
  const trackRef = useRef(null);
  const activeThumbRef = useRef(null);
  const latestValueRef = useRef(value);
  const keyboardCommitTimerRef = useRef(null);

  const [draggingThumb, setDraggingThumb] = useState(null);

  const minVal = Math.max(min, Math.min(value[0], max - step));
  const maxVal = Math.min(max, Math.max(value[1], minVal + step));

  useEffect(() => {
    latestValueRef.current = [minVal, maxVal];
  }, [minVal, maxVal]);

  useEffect(() => {
    return () => {
      if (keyboardCommitTimerRef.current) {
        clearTimeout(keyboardCommitTimerRef.current);
      }
    };
  }, []);

  const isDefault = minVal === min && maxVal === max;

  const snapValue = useCallback(
    (raw) => {
      const stepped = Math.round((raw - min) / step) * step + min;
      return Math.min(max, Math.max(min, stepped));
    },
    [min, max, step]
  );

  const clientXToValue = useCallback(
    (clientX) => {
      const track = trackRef.current;
      if (!track) return min;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return min;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      return snapValue(min + ratio * (max - min));
    },
    [min, max, snapValue]
  );

  const updateThumbValue = useCallback(
    (thumb, candidate) => {
      const [curMin, curMax] = latestValueRef.current;
      let next;
      if (thumb === "min") {
        const clamped = Math.min(candidate, curMax - step);
        next = [Math.max(min, clamped), curMax];
      } else {
        const clamped = Math.max(candidate, curMin + step);
        next = [curMin, Math.min(max, clamped)];
      }
      if (next[0] !== curMin || next[1] !== curMax) {
        latestValueRef.current = next;
        onChange?.(next);
      }
      return next;
    },
    [min, max, step, onChange]
  );

  const startDrag = useCallback(
    (thumb, e) => {
      e.preventDefault();
      e.stopPropagation();
      activeThumbRef.current = thumb;
      setDraggingThumb(thumb);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      const nextVal = clientXToValue(e.clientX);
      updateThumbValue(thumb, nextVal);
    },
    [clientXToValue, updateThumbValue]
  );

  const handleTrackPointerDown = useCallback(
    (e) => {
      if (e.button !== undefined && e.button !== 0 && e.pointerType === "mouse") return;
      const clickedVal = clientXToValue(e.clientX);
      const [curMin, curMax] = latestValueRef.current;
      const distMin = Math.abs(clickedVal - curMin);
      const distMax = Math.abs(clickedVal - curMax);

      // Pick the closer thumb; if equidistant, move toward the clicked side
      let targetThumb;
      if (distMin < distMax) {
        targetThumb = "min";
      } else if (distMax < distMin) {
        targetThumb = "max";
      } else {
        targetThumb = clickedVal <= curMin ? "min" : "max";
      }

      activeThumbRef.current = targetThumb;
      setDraggingThumb(targetThumb);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      updateThumbValue(targetThumb, clickedVal);
    },
    [clientXToValue, updateThumbValue]
  );

  const handlePointerMove = useCallback(
    (e) => {
      if (!activeThumbRef.current) return;
      const nextVal = clientXToValue(e.clientX);
      updateThumbValue(activeThumbRef.current, nextVal);
    },
    [clientXToValue, updateThumbValue]
  );

  const finishDrag = useCallback(
    (e) => {
      if (!activeThumbRef.current) return;
      if (e?.currentTarget?.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      activeThumbRef.current = null;
      setDraggingThumb(null);
      onChangeEnd?.(latestValueRef.current);
    },
    [onChangeEnd]
  );

  const handleKeyDown = useCallback(
    (thumb, e) => {
      const [curMin, curMax] = latestValueRef.current;
      const current = thumb === "min" ? curMin : curMax;
      const largeStep = step * 4;
      let target = null;

      switch (e.key) {
        case "ArrowRight":
        case "ArrowUp":
          target = current + step;
          break;
        case "ArrowLeft":
        case "ArrowDown":
          target = current - step;
          break;
        case "PageUp":
          target = current + largeStep;
          break;
        case "PageDown":
          target = current - largeStep;
          break;
        case "Home":
          target = thumb === "min" ? min : curMin + step;
          break;
        case "End":
          target = thumb === "min" ? curMax - step : max;
          break;
        default:
          return;
      }

      e.preventDefault();
      const updated = updateThumbValue(thumb, target);

      if (keyboardCommitTimerRef.current) {
        clearTimeout(keyboardCommitTimerRef.current);
      }
      keyboardCommitTimerRef.current = setTimeout(() => {
        onChangeEnd?.(updated);
      }, 150);
    },
    [min, max, step, updateThumbValue, onChangeEnd]
  );

  const span = max - min || 1;
  const minPercent = ((minVal - min) / span) * 100;
  const maxPercent = ((maxVal - min) / span) * 100;

  return (
    <div className={styles.sliderCard}>
      <div className={styles.header}>
        <div className={styles.readout} aria-live="polite">
          <span className={styles.readoutLabel}>Price Range:</span>
          <span className={styles.readoutValue}>
            {formatIndianPrice(minVal, max)} &ndash; {formatIndianPrice(maxVal, max)}
          </span>
        </div>

        <button
          type="button"
          className={styles.resetBtn}
          onClick={() => onReset?.()}
          disabled={isDefault}
          aria-label="Reset price range filter"
        >
          Reset
        </button>
      </div>

      <div
        className={styles.trackWrap}
        onPointerDown={handleTrackPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
      >
        <div ref={trackRef} className={styles.track}>
          <div
            className={styles.activeRange}
            style={{
              left: `${minPercent}%`,
              width: `${maxPercent - minPercent}%`,
            }}
          />

          {/* Min Thumb */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Minimum price"
            aria-orientation="horizontal"
            aria-valuemin={min}
            aria-valuemax={maxVal - step}
            aria-valuenow={minVal}
            aria-valuetext={formatIndianPrice(minVal, max)}
            className={`${styles.thumb} ${
              draggingThumb === "min" ? styles.thumbDragging : ""
            }`}
            style={{
              left: `${minPercent}%`,
              zIndex: draggingThumb === "min" ? 4 : 2,
            }}
            onPointerDown={(e) => startDrag("min", e)}
            onPointerMove={handlePointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            onKeyDown={(e) => handleKeyDown("min", e)}
          >
            <span className={styles.tooltip} aria-hidden="true">
              {formatIndianPrice(minVal, max)}
            </span>
          </div>

          {/* Max Thumb */}
          <div
            role="slider"
            tabIndex={0}
            aria-label="Maximum price"
            aria-orientation="horizontal"
            aria-valuemin={minVal + step}
            aria-valuemax={max}
            aria-valuenow={maxVal}
            aria-valuetext={formatIndianPrice(maxVal, max)}
            className={`${styles.thumb} ${
              draggingThumb === "max" ? styles.thumbDragging : ""
            }`}
            style={{
              left: `${maxPercent}%`,
              zIndex: draggingThumb === "max" ? 4 : 3,
            }}
            onPointerDown={(e) => startDrag("max", e)}
            onPointerMove={handlePointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={finishDrag}
            onKeyDown={(e) => handleKeyDown("max", e)}
          >
            <span className={styles.tooltip} aria-hidden="true">
              {formatIndianPrice(maxVal, max)}
            </span>
          </div>
        </div>
      </div>

      <div className={styles.ticks} aria-hidden="true">
        <span>₹0</span>
        <span className={styles.midTick}>₹5,000</span>
        <span className={styles.midTick}>₹10,000</span>
        <span>₹15,000+</span>
      </div>
    </div>
  );
}
