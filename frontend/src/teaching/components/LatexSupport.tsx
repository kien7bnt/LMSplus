import React, { useEffect, useMemo, useRef, useState } from 'react';
import katex from 'katex';

export interface MathSegment {
  kind: 'text' | 'math';
  value: string;
  display: boolean;
  start: number;
  end: number;
}

const CURSOR_MARKER = '|';

interface LatexSnippetItem {
  label: string;
  preview: string;
  template: string;
  title: string;
}

interface LatexSnippetCategory {
  id: string;
  label: string;
  items: LatexSnippetItem[];
}

export const LATEX_SNIPPET_CATEGORIES: LatexSnippetCategory[] = [
  {
    id: 'basic',
    label: 'Cơ bản',
    items: [
      { label: 'Phân số', preview: '\\frac{a}{b}', template: '\\frac{|}{}', title: 'Phân số (a/b)' },
      { label: 'Lũy thừa', preview: 'x^{n}', template: '^{|}', title: 'Số mũ / Lũy thừa' },
      { label: 'Chỉ số dưới', preview: 'x_{n}', template: '_{|}', title: 'Chỉ số dưới' },
      { label: 'Căn bậc hai', preview: '\\sqrt{x}', template: '\\sqrt{|}', title: 'Căn bậc hai' },
      { label: 'Căn bậc n', preview: '\\sqrt[n]{x}', template: '\\sqrt[|]{}', title: 'Căn bậc n' },
      { label: 'Nhân', preview: '\\times', template: '\\times ', title: 'Dấu nhân (×)' },
      { label: 'Chia', preview: '\\div', template: '\\div ', title: 'Dấu chia (÷)' },
      { label: 'Cộng trừ', preview: '\\pm', template: '\\pm ', title: 'Cộng trừ (±)' },
      { label: 'Chấm nhân', preview: '\\cdot', template: '\\cdot ', title: 'Chấm nhân (·)' },
      { label: 'Khác', preview: '\\ne', template: '\\ne ', title: 'Khác (≠)' },
      { label: 'Nhỏ hơn bằng', preview: '\\le', template: '\\le ', title: 'Nhỏ hơn hoặc bằng (≤)' },
      { label: 'Lớn hơn bằng', preview: '\\ge', template: '\\ge ', title: 'Lớn hơn hoặc bằng (≥)' },
      { label: 'Xấp xỉ', preview: '\\approx', template: '\\approx ', title: 'Xấp xỉ (≈)' },
    ],
  },
  {
    id: 'calculus',
    label: 'Đại số & Giải tích',
    items: [
      { label: 'Tổng', preview: '\\sum_{i=1}^{n}', template: '\\sum_{i=|}^{n}', title: 'Tổng xích-ma' },
      { label: 'Tích', preview: '\\prod_{i=1}^{n}', template: '\\prod_{i=|}^{n}', title: 'Tích' },
      { label: 'Tích phân', preview: '\\int_{a}^{b}', template: '\\int_{|}^{}', title: 'Tích phân xác định' },
      { label: 'Giới hạn', preview: '\\lim_{x\\to 0}', template: '\\lim_{x \\to |}', title: 'Giới hạn (lim)' },
      { label: 'Đạo hàm', preview: '\\frac{dy}{dx}', template: '\\frac{d|}{dx}', title: 'Đạo hàm' },
      { label: 'Vô cực', preview: '\\infty', template: '\\infty', title: 'Vô cực (∞)' },
      { label: 'Suy ra', preview: '\\Rightarrow', template: '\\Rightarrow ', title: 'Suy ra (⇒)' },
      { label: 'Tương đương', preview: '\\Leftrightarrow', template: '\\Leftrightarrow ', title: 'Tương đương (⇔)' },
      { label: 'Tiến tới', preview: '\\to', template: '\\to ', title: 'Mũi tên / Tiến tới (→)' },
      {
        label: 'Hệ PT',
        preview: '\\begin{cases}a\\\\b\\end{cases}',
        template: '\\begin{cases} | \\\\  \\end{cases}',
        title: 'Hệ phương trình',
      },
      {
        label: 'Ma trận 2x2',
        preview: '\\begin{pmatrix}a&b\\\\c&d\\end{pmatrix}',
        template: '\\begin{pmatrix} | &  \\\\  &  \\end{pmatrix}',
        title: 'Ma trận 2×2',
      },
    ],
  },
  {
    id: 'geometry',
    label: 'Hình & Tập hợp',
    items: [
      { label: 'Góc', preview: '\\widehat{ABC}', template: '\\widehat{|}', title: 'Ký hiệu góc' },
      { label: 'Độ', preview: '90^{\\circ}', template: '^{\\circ}', title: 'Độ (°)' },
      { label: 'Tam giác', preview: '\\triangle', template: '\\triangle ', title: 'Tam giác (△)' },
      { label: 'Vuông góc', preview: '\\perp', template: '\\perp ', title: 'Vuông góc (⊥)' },
      { label: 'Song song', preview: '\\parallel', template: '\\parallel ', title: 'Song song (∥)' },
      { label: 'Thuộc', preview: '\\in', template: '\\in ', title: 'Thuộc tập hợp (∈)' },
      { label: 'Không thuộc', preview: '\\notin', template: '\\notin ', title: 'Không thuộc (∉)' },
      { label: 'Tập con', preview: '\\subset', template: '\\subset ', title: 'Tập con (⊂)' },
      { label: 'Hợp', preview: '\\cup', template: '\\cup ', title: 'Phép hợp (∪)' },
      { label: 'Giao', preview: '\\cap', template: '\\cap ', title: 'Phép giao (∩)' },
      { label: 'Rỗng', preview: '\\emptyset', template: '\\emptyset', title: 'Tập rỗng (∅)' },
      { label: 'Với mọi', preview: '\\forall', template: '\\forall ', title: 'Với mọi (∀)' },
      { label: 'Tồn tại', preview: '\\exists', template: '\\exists ', title: 'Tồn tại (∃)' },
    ],
  },
  {
    id: 'greek',
    label: 'Hy Lạp & Véctơ',
    items: [
      { label: 'Alpha', preview: '\\alpha', template: '\\alpha', title: 'Alpha (α)' },
      { label: 'Beta', preview: '\\beta', template: '\\beta', title: 'Beta (β)' },
      { label: 'Gamma', preview: '\\gamma', template: '\\gamma', title: 'Gamma (γ)' },
      { label: 'Delta', preview: '\\Delta', template: '\\Delta', title: 'Delta hoa (Δ)' },
      { label: 'Theta', preview: '\\theta', template: '\\theta', title: 'Theta (θ)' },
      { label: 'Lambda', preview: '\\lambda', template: '\\lambda', title: 'Lambda (λ)' },
      { label: 'Pi', preview: '\\pi', template: '\\pi', title: 'Pi (π)' },
      { label: 'Sigma', preview: '\\sigma', template: '\\sigma', title: 'Sigma (σ)' },
      { label: 'Phi', preview: '\\varphi', template: '\\varphi', title: 'Phi (φ)' },
      { label: 'Omega', preview: '\\Omega', template: '\\Omega', title: 'Omega (Ω)' },
      { label: 'Véctơ', preview: '\\vec{u}', template: '\\vec{|}', title: 'Véctơ' },
      { label: 'Trung bình', preview: '\\overline{x}', template: '\\overline{|}', title: 'Gạch ngang trên' },
    ],
  },
];

export function normalizeLegacyMathEscapes(input: string): string {
  if (!input) return '';
  return input.replace(/\u000crac\b/g, '\\frac');
}

const BARE_LATEX_CMD_RE =
  /\\(?:frac|sqrt|times|div|pm|cdot|le|ge|ne|approx|to|Rightarrow|Leftrightarrow|sum|prod|int|lim|infty|alpha|beta|gamma|delta|Delta|theta|lambda|pi|sigma|varphi|Omega|vec|overline|widehat|triangle|perp|parallel|in|notin|subset|cup|cap|emptyset|forall|exists|begin|end)\b|[A-Za-z0-9\])]\s*(?:\^\{[^}]+\}|_\{[^}]+\})/;
const VI_CHAR_RE =
  /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;

export function isBareLatexExpression(input?: string | null): boolean {
  const s = normalizeLegacyMathEscapes(input || '').trim();
  if (!s || hasMathSyntax(s)) return false;
  if (VI_CHAR_RE.test(s)) return false;
  return BARE_LATEX_CMD_RE.test(s);
}

function isEscapedAt(text: string, idx: number): boolean {
  let backslashes = 0;
  let k = idx - 1;
  while (k >= 0 && text[k] === '\\') {
    backslashes += 1;
    k -= 1;
  }
  return backslashes % 2 === 1;
}

function looksLikeInlineMathBody(rawInner: string): boolean {
  const trimmed = rawInner.trim();
  if (!trimmed) return false;
  // Bảo vệ ký hiệu tiền tệ như "$50 - $80" hoặc "$100"
  if (/^\d/.test(trimmed) && /\s$/.test(rawInner) && !/[\\^_=*/{}]/.test(trimmed)) {
    return false;
  }
  if (/^\s|\s$/.test(rawInner)) {
    // Cho phép có dấu cách sát dấu $ (vd: "$ \frac{1}{2} $", "$ x + 1 = 2 $") nếu nội dung là biểu thức toán
    return /[\\^_=+\-*/<>{}()]/.test(trimmed) || /^[a-zA-Z]$/.test(trimmed);
  }
  return true;
}

function findClosingDoubleDollar(text: string, from: number): number {
  let i = from;
  while (i < text.length - 1) {
    if (text[i] === '$' && text[i + 1] === '$' && !isEscapedAt(text, i)) {
      return i;
    }
    i += 1;
  }
  return -1;
}

function findClosingInlineDollar(text: string, from: number): number {
  let i = from;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\n' || ch === '\r') return -1;
    if (ch === '$' && text[i + 1] !== '$' && !isEscapedAt(text, i)) {
      const next = text[i + 1] || '';
      if (!/^\d$/.test(next)) {
        return i;
      }
    }
    i += 1;
  }
  return -1;
}

function findClosingEscaped(text: string, from: number, closeSeq: '\\)' | '\\]'): number {
  let i = from;
  while (i < text.length - 1) {
    if (text[i] === '\\' && text[i + 1] === closeSeq[1] && !isEscapedAt(text, i)) {
      return i;
    }
    i += 1;
  }
  return -1;
}

/**
 * Tách chuỗi hỗn hợp văn bản + LaTeX (hỗ trợ $$...$$, \[...\], $...$, \(...\)).
 * Tránh nhận nhầm ký hiệu tiền tệ như $100 hoặc $50 - $80 thành công thức toán học.
 */
export function tokenizeMathSegments(rawInput: string): MathSegment[] {
  if (!rawInput) return [];
  const input = normalizeLegacyMathEscapes(rawInput);
  const out: MathSegment[] = [];
  let cursor = 0;
  let textStart = 0;

  const pushText = (end: number) => {
    if (end > textStart) {
      out.push({ kind: 'text', value: input.slice(textStart, end), display: false, start: textStart, end });
    }
  };

  while (cursor < input.length) {
    // 1. Display $$...$$
    if (input[cursor] === '$' && input[cursor + 1] === '$' && !isEscapedAt(input, cursor)) {
      const closeIdx = findClosingDoubleDollar(input, cursor + 2);
      if (closeIdx > cursor + 2) {
        const inner = input.slice(cursor + 2, closeIdx).trim();
        if (inner) {
          pushText(cursor);
          out.push({ kind: 'math', value: inner, display: true, start: cursor + 2, end: closeIdx });
          cursor = closeIdx + 2;
          textStart = cursor;
          continue;
        }
      }
    }

    // 2. Display \[...\]
    if (input[cursor] === '\\' && input[cursor + 1] === '[' && !isEscapedAt(input, cursor)) {
      const closeIdx = findClosingEscaped(input, cursor + 2, '\\]');
      if (closeIdx > cursor + 2) {
        const inner = input.slice(cursor + 2, closeIdx).trim();
        if (inner) {
          pushText(cursor);
          out.push({ kind: 'math', value: inner, display: true, start: cursor + 2, end: closeIdx });
          cursor = closeIdx + 2;
          textStart = cursor;
          continue;
        }
      }
    }

    // 3. Inline \(...\)
    if (input[cursor] === '\\' && input[cursor + 1] === '(' && !isEscapedAt(input, cursor)) {
      const closeIdx = findClosingEscaped(input, cursor + 2, '\\)');
      if (closeIdx > cursor + 2) {
        const inner = input.slice(cursor + 2, closeIdx).trim();
        if (inner) {
          pushText(cursor);
          out.push({ kind: 'math', value: inner, display: false, start: cursor + 2, end: closeIdx });
          cursor = closeIdx + 2;
          textStart = cursor;
          continue;
        }
      }
    }

    // 4. Inline $...$
    if (input[cursor] === '$' && input[cursor + 1] !== '$' && !isEscapedAt(input, cursor)) {
      const closeIdx = findClosingInlineDollar(input, cursor + 1);
      if (closeIdx > cursor + 1) {
        const inner = input.slice(cursor + 1, closeIdx);
        if (looksLikeInlineMathBody(inner)) {
          pushText(cursor);
          out.push({ kind: 'math', value: inner.trim(), display: false, start: cursor + 1, end: closeIdx });
          cursor = closeIdx + 1;
          textStart = cursor;
          continue;
        }
      }
    }

    cursor += 1;
  }

  pushText(input.length);
  return out;
}

export function hasMathSyntax(text?: string | null): boolean {
  if (!text) return false;
  return tokenizeMathSegments(text).some((seg) => seg.kind === 'math');
}

export function stripOuterMathDelimiters(raw: string): string {
  const s = raw.trim();
  if (s.startsWith('$$') && s.endsWith('$$') && s.length > 4) return s.slice(2, -2).trim();
  if (s.startsWith('\\[') && s.endsWith('\\]') && s.length > 4) return s.slice(2, -2).trim();
  if (s.startsWith('\\(') && s.endsWith('\\)') && s.length > 4) return s.slice(2, -2).trim();
  if (s.startsWith('$') && s.endsWith('$') && s.length > 2) return s.slice(1, -1).trim();
  return s;
}

export const LatexFormula: React.FC<{
  latex: string;
  displayMode?: boolean;
  className?: string;
  stripDelimiters?: boolean;
}> = ({ latex, displayMode = false, className, stripDelimiters = false }) => {
  const hostRef = useRef<HTMLSpanElement | null>(null);
  const cleanLatex = normalizeLegacyMathEscapes(latex || '');
  const normalized = stripDelimiters ? stripOuterMathDelimiters(cleanLatex) : cleanLatex.trim();

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    if (!normalized) {
      el.textContent = '';
      return;
    }
    try {
      katex.render(normalized, el, {
        displayMode,
        throwOnError: false,
        strict: false,
        trust: false,
        maxExpand: 500,
      });
    } catch {
      el.textContent = normalized;
    }
  }, [normalized, displayMode]);

  if (!normalized) return null;

  return (
    <span
      ref={hostRef}
      className={`${displayMode ? 'latex-display' : 'latex-inline'}${className ? ` ${className}` : ''}`}
      title={normalized}
    />
  );
};

const renderPlainWithInlineCode = (segment: string, keyPrefix: string): React.ReactNode => {
  if (!segment.includes('`')) return segment;
  const parts = segment.split(/(`[^`\n]+`)/g);
  return parts.map((p, idx) =>
    p.length >= 3 && p.startsWith('`') && p.endsWith('`') ? (
      <code key={`${keyPrefix}-${idx}`} className="t-inline-code">
        {p.slice(1, -1)}
      </code>
    ) : (
      <React.Fragment key={`${keyPrefix}-${idx}`}>{p}</React.Fragment>
    )
  );
};

export const MathText: React.FC<{
  text?: string | null;
  className?: string;
  allowBareLatex?: boolean;
}> = ({ text, className, allowBareLatex = false }) => {
  const raw = normalizeLegacyMathEscapes(text ?? '');
  const segments = useMemo(() => tokenizeMathSegments(raw), [raw]);

  if (!raw) return null;
  const hasAnyMath = segments.some((s) => s.kind === 'math');
  if (!hasAnyMath) {
    if (allowBareLatex && isBareLatexExpression(raw)) {
      return (
        <span className={className}>
          <LatexFormula latex={raw.trim()} />
        </span>
      );
    }
    const rendered = renderPlainWithInlineCode(raw, 'plain');
    return className ? <span className={className}>{rendered}</span> : <>{rendered}</>;
  }

  const content = segments.map((seg, idx) =>
    seg.kind === 'math' ? (
      <LatexFormula key={idx} latex={seg.value} displayMode={seg.display} />
    ) : (
      <React.Fragment key={idx}>{renderPlainWithInlineCode(seg.value, `seg-${idx}`)}</React.Fragment>
    )
  );

  return className ? <span className={className}>{content}</span> : <>{content}</>;
};

function isCaretInsideMath(value: string, caretPos: number): boolean {
  const before = value.slice(0, caretPos);
  const segs = tokenizeMathSegments(value);
  for (const s of segs) {
    if (s.kind === 'math' && caretPos >= s.start && caretPos <= s.end) {
      return true;
    }
  }
  // Also handle unclosed trailing delimiter right before cursor (e.g. user typed `$x + `)
  let unclosedSingle = false;
  let unclosedDouble = false;
  let i = 0;
  while (i < before.length) {
    if (before[i] === '\n' || before[i] === '\r') {
      unclosedSingle = false;
    } else if (before[i] === '$' && !isEscapedAt(before, i)) {
      if (before[i + 1] === '$') {
        unclosedDouble = !unclosedDouble;
        i += 2;
        continue;
      }
      unclosedSingle = !unclosedSingle;
    }
    i += 1;
  }
  return unclosedSingle || unclosedDouble;
}

export function insertLatexSnippetAtCursor(
  el: HTMLInputElement | HTMLTextAreaElement | null,
  currentValue: string,
  template: string,
  mode: 'inline' | 'raw',
  onChange: (nextValue: string) => void
): void {
  const start = el?.selectionStart ?? currentValue.length;
  const end = el?.selectionEnd ?? start;
  const selected = currentValue.slice(start, end);

  const markerIdx = template.indexOf(CURSOR_MARKER);
  let snippetText = markerIdx >= 0 ? template.replace(CURSOR_MARKER, selected) : selected ? `${template}${selected}` : template;
  let caretInsideSnippet = markerIdx >= 0 ? markerIdx + selected.length : snippetText.length;

  if (mode === 'inline' && !isCaretInsideMath(currentValue, start)) {
    snippetText = `$${snippetText}$`;
    caretInsideSnippet += 1;
  }

  const nextValue = `${currentValue.slice(0, start)}${snippetText}${currentValue.slice(end)}`;
  const nextCaret = start + caretInsideSnippet;
  onChange(nextValue);

  requestAnimationFrame(() => {
    if (!el) return;
    try {
      el.focus();
      el.setSelectionRange(nextCaret, nextCaret);
    } catch {
      // ignore read-only / unmounted elements
    }
  });
}

export function wrapSelectionWithMathDelimiter(
  el: HTMLInputElement | HTMLTextAreaElement | null,
  currentValue: string,
  kind: 'inline' | 'display',
  onChange: (nextValue: string) => void
): void {
  const delim = kind === 'display' ? '$$' : '$';
  const start = el?.selectionStart ?? currentValue.length;
  const end = el?.selectionEnd ?? start;
  const selected = currentValue.slice(start, end);
  const replacement = selected ? `${delim}${selected}${delim}` : `${delim}${delim}`;
  const nextCaret = selected ? start + replacement.length : start + delim.length;
  const nextValue = `${currentValue.slice(0, start)}${replacement}${currentValue.slice(end)}`;
  onChange(nextValue);

  requestAnimationFrame(() => {
    if (!el) return;
    try {
      el.focus();
      el.setSelectionRange(nextCaret, nextCaret);
    } catch {
      // ignore
    }
  });
}

export const LatexSnippetPalette: React.FC<{
  onInsertTemplate: (template: string) => void;
  onWrapDelimiters?: (kind: 'inline' | 'display') => void;
  mode?: 'inline' | 'raw';
  disabled?: boolean;
  targetHint?: string;
}> = ({ onInsertTemplate, onWrapDelimiters, mode = 'inline', disabled = false, targetHint }) => {
  const [catId, setCatId] = useState<string>('basic');
  const activeCat = LATEX_SNIPPET_CATEGORIES.find((c) => c.id === catId) || LATEX_SNIPPET_CATEGORIES[0];

  return (
    <div className="latex-bar" role="region" aria-label="Bảng ký hiệu và công thức LaTeX">
      <div className="latex-bar__head">
        <div className="latex-bar__tabs" role="tablist" aria-label="Nhóm ký hiệu toán học">
          {LATEX_SNIPPET_CATEGORIES.map((cat) => {
            const active = cat.id === activeCat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                disabled={disabled}
                className={`latex-tab-btn${active ? ' is-active' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setCatId(cat.id)}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
        {mode === 'inline' && onWrapDelimiters && (
          <div className="latex-bar__delims">
            <button
              type="button"
              className="latex-tab-btn"
              disabled={disabled}
              title="Chèn cặp dấu $...$ viết công thức cùng dòng"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onWrapDelimiters('inline')}
            >
              $ Cùng dòng $
            </button>
            <button
              type="button"
              className="latex-tab-btn"
              disabled={disabled}
              title="Chèn cặp dấu $$...$$ viết công thức tách dòng căn giữa"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onWrapDelimiters('display')}
            >
              $$ Tách dòng $$
            </button>
          </div>
        )}
      </div>

      {targetHint && <div className="latex-bar__hint">{targetHint}</div>}

      <div className="latex-bar__grid">
        {activeCat.items.map((item) => (
          <button
            key={item.label}
            type="button"
            className="latex-chip-btn"
            disabled={disabled}
            title={`${item.title} — ${item.template.replace('|', '')}`}
            aria-label={`Chèn ${item.label}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onInsertTemplate(item.template)}
          >
            <LatexFormula latex={item.preview} />
          </button>
        ))}
      </div>
    </div>
  );
};

export interface LatexInputControlProps {
  as?: 'input' | 'textarea';
  value: string;
  onChange: (next: string) => void;
  mode?: 'inline' | 'raw';
  defaultOpen?: boolean;
  allowBareLatex?: boolean;
  hideDefaultPreview?: boolean;
  disabled?: boolean;
  required?: boolean;
  rows?: number;
  placeholder?: string;
  ariaLabel?: string;
  id?: string;
  className?: string;
  style?: React.CSSProperties;
  toggleLabel?: string;
}

export const LatexInputControl: React.FC<LatexInputControlProps> = ({
  as = 'textarea',
  value,
  onChange,
  mode = 'inline',
  defaultOpen = false,
  allowBareLatex = false,
  hideDefaultPreview = false,
  disabled = false,
  required,
  rows = 3,
  placeholder,
  ariaLabel,
  id,
  className = 't-input',
  style,
  toggleLabel = 'Công thức LaTeX',
}) => {
  const [open, setOpen] = useState<boolean>(defaultOpen);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const getActiveEl = () => (as === 'input' ? inputRef.current : textareaRef.current);
  const trimmed = normalizeLegacyMathEscapes(value || '').trim();
  const hasMath = useMemo(
    () => (mode === 'raw' ? trimmed.length > 0 : hasMathSyntax(value) || (allowBareLatex && isBareLatexExpression(value))),
    [allowBareLatex, mode, trimmed, value]
  );

  return (
    <div className="latex-field">
      {!disabled && (
        <div className="latex-field__toolbar-row">
          <button
            type="button"
            className={`latex-toggle-btn${open ? ' is-open' : ''}`}
            aria-expanded={open}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpen((v) => !v)}
          >
            <span className="latex-toggle-btn__glyph" aria-hidden="true">f(x)</span>
            <span>{open ? `Ẩn bảng ${toggleLabel}` : toggleLabel}</span>
            {hasMath && <span className="latex-toggle-btn__badge">Đang dùng công thức</span>}
          </button>
        </div>
      )}

      {open && !disabled && (
        <LatexSnippetPalette
          mode={mode}
          disabled={disabled}
          onInsertTemplate={(tpl) =>
            insertLatexSnippetAtCursor(getActiveEl(), value || '', tpl, mode, onChange)
          }
          onWrapDelimiters={
            mode === 'inline'
              ? (kind) => wrapSelectionWithMathDelimiter(getActiveEl(), value || '', kind, onChange)
              : undefined
          }
          targetHint={
            mode === 'raw'
              ? 'Nhấn nút ký hiệu để chèn trực tiếp vào biểu thức LaTeX bên dưới.'
              : 'Nhấn ký hiệu để tự động chèn dạng $...$ tại vị trí con trỏ.'
          }
        />
      )}

      {as === 'input' ? (
        <input
          ref={inputRef}
          id={id}
          className={className}
          style={mode === 'raw' ? { fontFamily: 'var(--font-mono)', ...style } : style}
          disabled={disabled}
          required={required}
          value={value}
          placeholder={placeholder}
          aria-label={ariaLabel}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <textarea
          ref={textareaRef}
          id={id}
          rows={rows}
          className={className}
          style={mode === 'raw' ? { fontFamily: 'var(--font-mono)', ...style } : style}
          disabled={disabled}
          required={required}
          value={value}
          placeholder={placeholder}
          aria-label={ariaLabel}
          onChange={(e) => onChange(e.target.value)}
        />
      )}

      {hasMath && !hideDefaultPreview && (
        <div className="latex-preview-box" aria-live="polite">
          <span className="latex-preview-box__label">Xem trước hiển thị toán học</span>
          <div className="latex-preview-box__content">
            {mode === 'raw' ? (
              <LatexFormula latex={trimmed} displayMode stripDelimiters />
            ) : (
              <div style={{ whiteSpace: 'pre-wrap' }}>
                <MathText text={value} allowBareLatex={allowBareLatex} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export interface LatexOptionTarget {
  label: string;
  value: string;
  inputEl: HTMLInputElement | null;
  onChange: (next: string) => void;
}

export const LatexOptionsAssistant: React.FC<{
  activeTarget: LatexOptionTarget | null;
  previewItems: Array<{ label: string; value: string }>;
  disabled?: boolean;
}> = ({ activeTarget, previewItems, disabled = false }) => {
  const [open, setOpen] = useState(false);
  const withMath = useMemo(
    () => previewItems.filter((item) => hasMathSyntax(item.value)),
    [previewItems]
  );

  if (disabled && withMath.length === 0) return null;

  return (
    <div className="latex-field">
      {!disabled && (
        <div className="latex-field__toolbar-row">
          <button
            type="button"
            className={`latex-toggle-btn${open ? ' is-open' : ''}`}
            aria-expanded={open}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setOpen((v) => !v)}
          >
            <span className="latex-toggle-btn__glyph" aria-hidden="true">f(x)</span>
            <span>{open ? 'Ẩn bảng LaTeX cho đáp án' : 'Chèn công thức LaTeX vào đáp án'}</span>
            {activeTarget && (
              <span className="latex-toggle-btn__badge">Đang chọn: {activeTarget.label}</span>
            )}
          </button>
        </div>
      )}

      {open && !disabled && activeTarget && (
        <LatexSnippetPalette
          mode="inline"
          disabled={disabled}
          targetHint={`Chọn ô đáp án cần nhập (hiện tại: ${activeTarget.label}), rồi nhấn ký hiệu để chèn công thức.`}
          onInsertTemplate={(tpl) =>
            insertLatexSnippetAtCursor(
              activeTarget.inputEl,
              activeTarget.value,
              tpl,
              'inline',
              activeTarget.onChange
            )
          }
          onWrapDelimiters={(kind) =>
            wrapSelectionWithMathDelimiter(
              activeTarget.inputEl,
              activeTarget.value,
              kind,
              activeTarget.onChange
            )
          }
        />
      )}

      {withMath.length > 0 && (
        <div className="latex-preview-box" aria-live="polite">
          <span className="latex-preview-box__label">Xem trước đáp án có công thức</span>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            {withMath.map((item) => (
              <div key={item.label} className="t-small" style={{ color: 'var(--text-primary)' }}>
                <strong>{item.label}:</strong> <MathText text={item.value} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
