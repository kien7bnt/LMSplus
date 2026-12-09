/**
 * LMSPLUS — Bảng ghép đôi trực quan (MatchingConnectBoard) tham khảo EDUcoremate.
 * Hỗ trợ click 2 bước hoặc kéo thả đường nối cong SVG Bezier mượt mà theo CSS semantic tokens.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { MatchingItemSpec, MatchingPairSpec } from '../apiTypes';
import { MathText } from './LatexSupport';
import { IconRotateCcw, IconX } from './Icons';

export interface MatchingConnectBoardProps {
  leftItems: MatchingItemSpec[];
  rightItems: MatchingItemSpec[];
  pairs: MatchingPairSpec[];
  onChange?: (pairs: MatchingPairSpec[]) => void;
  readonly?: boolean;
  leftTitle?: string;
  rightTitle?: string;
  showSummary?: boolean;
  className?: string;
}

interface LineCoord {
  leftId: string;
  rightId: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  stroke: string;
}

const LINE_STROKE_TOKENS = [
  'var(--text-primary)',
  'var(--brand-primary)',
  'var(--status-success)',
  'var(--accent-learning)',
  'var(--accent-streak)',
  'var(--accent-azure)',
  'var(--status-danger)',
];

const MatchingCellContent: React.FC<{
  item: MatchingItemSpec;
  fallbackLabel: string;
}> = ({ item, fallbackLabel }) => (
  <div className="qd-match-board__cell-body">
    {item.media_url && (
      <div className="qd-match-board__cell-media">
        {item.media_type === 'audio' ? (
          <audio controls src={item.media_url} className="qd-media-audio" />
        ) : (
          <img src={item.media_url} alt={item.text || fallbackLabel} loading="lazy" decoding="async" className="qd-match-board__thumb" />
        )}
      </div>
    )}
    <div className="qd-match-board__cell-text">
      {item.text ? <MathText text={item.text} /> : <span className="t-muted">{fallbackLabel}</span>}
    </div>
  </div>
);

export const MatchingConnectBoard: React.FC<MatchingConnectBoardProps> = ({
  leftItems,
  rightItems,
  pairs,
  onChange,
  readonly = false,
  leftTitle,
  rightTitle,
  showSummary = false,
  className = '',
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const leftRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const rightRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const [selectedLeftId, setSelectedLeftId] = useState<string | null>(null);
  const [selectedRightId, setSelectedRightId] = useState<string | null>(null);
  const [hoveredRightId, setHoveredRightId] = useState<string | null>(null);
  const [lines, setLines] = useState<LineCoord[]>([]);

  const [dragStartPos, setDragStartPos] = useState<{ x: number; y: number; leftId: string } | null>(null);
  const [currentMousePos, setCurrentMousePos] = useState<{ x: number; y: number } | null>(null);

  const updateLines = useCallback(() => {
    const container = containerRef.current;
    if (!container) return;
    const cRect = container.getBoundingClientRect();
    const next: LineCoord[] = [];
    pairs.forEach((pair, idx) => {
      const lEl = leftRefs.current.get(pair.left_id);
      const rEl = rightRefs.current.get(pair.right_id);
      if (!lEl || !rEl) return;
      const lRect = lEl.getBoundingClientRect();
      const rRect = rEl.getBoundingClientRect();
      next.push({
        leftId: pair.left_id,
        rightId: pair.right_id,
        x1: lRect.right - cRect.left,
        y1: lRect.top + lRect.height / 2 - cRect.top,
        x2: rRect.left - cRect.left,
        y2: rRect.top + rRect.height / 2 - cRect.top,
        stroke: LINE_STROKE_TOKENS[idx % LINE_STROKE_TOKENS.length],
      });
    });
    setLines(next);
  }, [pairs]);

  useEffect(() => {
    const recalc = () => requestAnimationFrame(updateLines);
    recalc();
    const timer = window.setTimeout(recalc, 90);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(recalc) : null;
    if (observer && containerRef.current) observer.observe(containerRef.current);
    window.addEventListener('resize', recalc);
    return () => {
      window.clearTimeout(timer);
      observer?.disconnect();
      window.removeEventListener('resize', recalc);
    };
  }, [updateLines, leftItems, rightItems, pairs]);

  const handleConnect = (leftId: string, rightId: string) => {
    if (readonly || !onChange) return;
    const next = pairs.filter((p) => p.left_id !== leftId && p.right_id !== rightId);
    next.push({ left_id: leftId, right_id: rightId });
    onChange(next);
    setSelectedLeftId(null);
    setSelectedRightId(null);
    setDragStartPos(null);
    setCurrentMousePos(null);
  };

  const handleDisconnectRight = (rightId: string) => {
    if (readonly || !onChange) return;
    onChange(pairs.filter((p) => p.right_id !== rightId));
    if (selectedLeftId) setSelectedLeftId(null);
  };

  const handleClearAll = () => {
    if (readonly || !onChange) return;
    onChange([]);
    setSelectedLeftId(null);
    setSelectedRightId(null);
  };

  const onLeftClick = (leftId: string) => {
    if (readonly) return;
    if (selectedRightId) {
      handleConnect(leftId, selectedRightId);
    } else {
      setSelectedLeftId((prev) => (prev === leftId ? null : leftId));
    }
  };

  const onRightClick = (rightId: string) => {
    if (readonly) return;
    if (selectedLeftId) {
      handleConnect(selectedLeftId, rightId);
    } else {
      setSelectedRightId((prev) => (prev === rightId ? null : rightId));
    }
  };

  const onLeftAnchorMouseDown = (e: React.MouseEvent, leftId: string) => {
    if (readonly || !containerRef.current) return;
    e.stopPropagation();
    const cRect = containerRef.current.getBoundingClientRect();
    const pos = { x: e.clientX - cRect.left, y: e.clientY - cRect.top };
    setDragStartPos({ ...pos, leftId });
    setCurrentMousePos(pos);
  };

  const onMouseMove = (e: React.MouseEvent) => {
    if (!dragStartPos || !containerRef.current) return;
    const cRect = containerRef.current.getBoundingClientRect();
    setCurrentMousePos({ x: e.clientX - cRect.left, y: e.clientY - cRect.top });
  };

  const onMouseUp = () => {
    if (dragStartPos && hoveredRightId) {
      handleConnect(dragStartPos.leftId, hoveredRightId);
    }
    setDragStartPos(null);
    setCurrentMousePos(null);
  };

  return (
    <div className={`qd-match-board ${className}`.trim()}>
      {!readonly && (
        <div className="qd-match-board__hintbar">
          <div className="qd-match-board__hint">
            <span className="qd-match-board__pulse" aria-hidden="true" />
            <span>
              {selectedLeftId
                ? 'Đã chọn vế trái! Nhấp vào 1 mục ở Cột B để nối cặp.'
                : 'Nhấp chọn 1 mục ở Cột A (hoặc kéo chấm tròn) sang mục tương ứng ở Cột B.'}
            </span>
          </div>
          {pairs.length > 0 && onChange && (
            <button type="button" className="qd-match-board__clear" onClick={handleClearAll}>
              <IconRotateCcw size={12} /> Xóa tất cả nối
            </button>
          )}
        </div>
      )}

      <div
        ref={containerRef}
        className="qd-match-board__canvas"
        onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}
        onMouseLeave={onMouseUp}
      >
        <svg className="qd-match-board__svg" aria-hidden="true">
          {lines.map((line) => {
            const dx = line.x2 - line.x1;
            const pathD = `M ${line.x1} ${line.y1} C ${line.x1 + dx * 0.45} ${line.y1}, ${line.x2 - dx * 0.45} ${line.y2}, ${line.x2} ${line.y2}`;
            return (
              <g key={`${line.leftId}-${line.rightId}`}>
                <path
                  d={pathD}
                  fill="none"
                  stroke={line.stroke}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                />
                <circle cx={line.x1} cy={line.y1} r={4.5} fill={line.stroke} stroke="var(--bg-surface)" strokeWidth={1.5} />
                <circle cx={line.x2} cy={line.y2} r={4.5} fill={line.stroke} stroke="var(--bg-surface)" strokeWidth={1.5} />
              </g>
            );
          })}
          {dragStartPos && currentMousePos && (() => {
            const dx = currentMousePos.x - dragStartPos.x;
            const pathD = `M ${dragStartPos.x} ${dragStartPos.y} C ${dragStartPos.x + dx * 0.5} ${dragStartPos.y}, ${currentMousePos.x - dx * 0.5} ${currentMousePos.y}, ${currentMousePos.x} ${currentMousePos.y}`;
            return (
              <path
                d={pathD}
                fill="none"
                stroke="var(--brand-primary)"
                strokeWidth={2.5}
                strokeDasharray="4 4"
                strokeLinecap="round"
              />
            );
          })()}
        </svg>

        <div className="qd-match-board__col">
          {leftTitle && <span className="qd-match-board__col-title">{leftTitle}</span>}
          {leftItems.map((item, idx) => {
            const isPaired = pairs.some((p) => p.left_id === item.id);
            const isSelected = selectedLeftId === item.id;
            return (
              <div
                key={item.id}
                ref={(el) => {
                  if (el) leftRefs.current.set(item.id, el);
                  else leftRefs.current.delete(item.id);
                }}
                role={readonly ? undefined : 'button'}
                tabIndex={readonly ? undefined : 0}
                onClick={() => onLeftClick(item.id)}
                onKeyDown={(e) => {
                  if (!readonly && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onLeftClick(item.id);
                  }
                }}
                className={`qd-match-node ${isSelected ? 'is-selected' : ''} ${isPaired ? 'is-paired' : ''} ${readonly ? 'is-readonly' : ''}`}
              >
                <span className="qd-match-node__idx qd-match-node__idx--left">{idx + 1}</span>
                <MatchingCellContent item={item} fallbackLabel={`(Ô A${idx + 1} trống)`} />
                <span
                  className="qd-match-anchor qd-match-anchor--right"
                  onMouseDown={(e) => onLeftAnchorMouseDown(e, item.id)}
                  title={readonly ? undefined : 'Kéo hoặc bấm để nối cặp'}
                />
              </div>
            );
          })}
        </div>

        <div className="qd-match-board__col">
          {rightTitle && <span className="qd-match-board__col-title qd-match-board__col-title--right">{rightTitle}</span>}
          {rightItems.map((item, idx) => {
            const matched = pairs.find((p) => p.right_id === item.id);
            const isPaired = Boolean(matched);
            const isSelected = selectedRightId === item.id || (Boolean(dragStartPos) && hoveredRightId === item.id);
            return (
              <div
                key={item.id}
                ref={(el) => {
                  if (el) rightRefs.current.set(item.id, el);
                  else rightRefs.current.delete(item.id);
                }}
                role={readonly ? undefined : 'button'}
                tabIndex={readonly ? undefined : 0}
                onClick={() => onRightClick(item.id)}
                onMouseEnter={() => setHoveredRightId(item.id)}
                onMouseLeave={() => setHoveredRightId(null)}
                onKeyDown={(e) => {
                  if (!readonly && (e.key === 'Enter' || e.key === ' ')) {
                    e.preventDefault();
                    onRightClick(item.id);
                  }
                }}
                className={`qd-match-node qd-match-node--right ${isSelected ? 'is-selected' : ''} ${isPaired ? 'is-paired' : ''} ${readonly ? 'is-readonly' : ''}`}
              >
                <span className="qd-match-anchor qd-match-anchor--left" />
                {isPaired && !readonly && (
                  <button
                    type="button"
                    className="qd-match-node__unlink"
                    title="Hủy nối cặp ô này"
                    aria-label="Hủy nối cặp"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDisconnectRight(item.id);
                    }}
                  >
                    <IconX size={10} />
                  </button>
                )}
                <MatchingCellContent item={item} fallbackLabel={`(Ô B${idx + 1} trống)`} />
                <span className="qd-match-node__idx qd-match-node__idx--right">B{idx + 1}</span>
              </div>
            );
          })}
        </div>
      </div>

      {showSummary && pairs.length > 0 && (
        <div className="qd-match-board__summary">
          <span className="qd-match-board__summary-title">Các cặp ghép hiện tại ({pairs.length}):</span>
          <div className="qd-match-board__summary-tags">
            {pairs.map((p) => {
              const lIdx = leftItems.findIndex((i) => i.id === p.left_id);
              const rIdx = rightItems.findIndex((i) => i.id === p.right_id);
              const lItem = leftItems[lIdx];
              const rItem = rightItems[rIdx];
              if (!lItem || !rItem) return null;
              return (
                <span key={`${p.left_id}-${p.right_id}`} className="qd-match-summary-tag">
                  <strong>A{lIdx + 1}</strong>
                  {lItem.text ? ` (${lItem.text.slice(0, 26)}${lItem.text.length > 26 ? '…' : ''})` : ''}
                  <span aria-hidden="true">→</span>
                  <strong>B{rIdx + 1}</strong>
                  {rItem.text ? ` (${rItem.text.slice(0, 26)}${rItem.text.length > 26 ? '…' : ''})` : ''}
                  {!readonly && onChange && (
                    <button
                      type="button"
                      className="qd-match-summary-tag__del"
                      title="Xóa nối"
                      aria-label="Xóa nối"
                      onClick={() => handleDisconnectRight(p.right_id)}
                    >
                      <IconX size={10} />
                    </button>
                  )}
                </span>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
