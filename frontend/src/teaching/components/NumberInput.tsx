import React, { forwardRef, useState } from 'react';

export interface NumberInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** Cho phép nhập số thập phân (dấu chấm hoặc dấu phẩy). Mặc định tự suy luận theo `step` (cho phép khi không truyền `step` nguyên). */
  allowDecimal?: boolean;
  /** Cho phép nhập số âm. Mặc định tự suy luận khi `min < 0`. */
  allowNegative?: boolean;
}

function toDisplayString(val: NumberInputProps['value']): string {
  if (val === null || val === undefined) return '';
  if (Array.isArray(val)) return val.join('');
  return String(val);
}

function sanitizeNumberText(raw: string, allowDecimal: boolean, allowNegative: boolean): string {
  let s = raw.replace(/\s+/g, '');
  if (allowDecimal) {
    s = s.replace(/,/g, '.');
  }
  let out = '';
  let hasDot = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch >= '0' && ch <= '9') {
      out += ch;
    } else if (ch === '-' && allowNegative && out.length === 0) {
      out += ch;
    } else if (ch === '.' && allowDecimal && !hasDot) {
      hasDot = true;
      out += ch;
    }
  }
  return out;
}

function isCompleteNumber(s: string): boolean {
  return /^-?\d+(?:\.\d+)?$/.test(s);
}

/**
 * Ô nhập số tự do không dùng spinner mũi tên của trình duyệt (`type="text"` + `inputMode`).
 * - Cho phép xóa trắng, gõ từng chữ số, nhập dấu thập phân (`.` hoặc `,`) thoải mái mà không bị nhảy về 0 hay `min` khi đang gõ.
 * - Không bị đổi số ngoài ý muốn khi cuộn chuột.
 */
export const NumberInput = forwardRef<HTMLInputElement, NumberInputProps>(function NumberInput(
  {
    allowDecimal,
    allowNegative,
    step,
    min,
    max: _max,
    value,
    defaultValue,
    onChange,
    onFocus,
    onBlur,
    inputMode,
    ...rest
  },
  ref
) {
  const isDecimal =
    allowDecimal !== undefined
      ? allowDecimal
      : step === undefined || step === '' || step === 'any' || String(step).includes('.');
  const isNegative =
    allowNegative !== undefined
      ? allowNegative
      : min !== undefined && min !== '' && Number(min) < 0;

  const isControlled = value !== undefined;
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<string>(() =>
    isControlled ? toDisplayString(value) : toDisplayString(defaultValue)
  );

  const emitSyntheticChange = (
    nextVal: string,
    el: HTMLInputElement,
    baseEvent: React.SyntheticEvent<HTMLInputElement>
  ) => {
    if (!onChange) return;
    const syntheticTarget = {
      value: nextVal,
      name: el.name,
      id: el.id,
      type: 'text',
      checked: el.checked,
      dataset: el.dataset,
      validity: el.validity,
      focus: () => el.focus(),
      blur: () => el.blur(),
      setSelectionRange: (...args: Parameters<HTMLInputElement['setSelectionRange']>) =>
        el.setSelectionRange(...args),
    };
    const synthetic = {
      ...baseEvent,
      nativeEvent: baseEvent.nativeEvent,
      target: syntheticTarget,
      currentTarget: syntheticTarget,
      preventDefault: () => baseEvent.preventDefault(),
      stopPropagation: () => baseEvent.stopPropagation(),
      isDefaultPrevented: () => baseEvent.isDefaultPrevented(),
      isPropagationStopped: () => baseEvent.isPropagationStopped(),
      persist: () => {},
    } as unknown as React.ChangeEvent<HTMLInputElement>;
    onChange(synthetic);
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setFocused(true);
    if (isControlled) {
      setDraft(toDisplayString(value));
    }
    onFocus?.(e);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const cleaned = sanitizeNumberText(e.target.value, isDecimal, isNegative);
    setDraft(cleaned);
    if (cleaned === '' || isCompleteNumber(cleaned)) {
      emitSyntheticChange(cleaned, e.target, e);
    }
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    let normalized = draft;
    if (normalized === '-' || normalized === '.') {
      normalized = '';
    } else if (normalized.endsWith('.')) {
      normalized = normalized.slice(0, -1);
    }
    if (normalized !== draft) {
      setDraft(normalized);
      emitSyntheticChange(normalized, e.target, e);
    }
    setFocused(false);
    onBlur?.(e);
  };

  const displayValue = isControlled ? (focused ? draft : toDisplayString(value)) : draft;

  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode={inputMode || (isDecimal ? 'decimal' : 'numeric')}
      value={displayValue}
      onFocus={handleFocus}
      onChange={handleChange}
      onBlur={handleBlur}
    />
  );
});
