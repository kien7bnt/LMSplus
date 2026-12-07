import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { IconCheck, IconChevronDown, IconSearch, IconX } from './Icons';

export interface SelectOption {
  value: string;
  label: string;
  code?: string;
  meta?: string;
  sublabel?: string;
  searchText?: string;
  disabled?: boolean;
  group?: string;
}

function formatOptionDisplay(opt: SelectOption): string {
  return [opt.code, opt.label, opt.meta].filter(Boolean).join(' - ');
}

function matchesOption(opt: SelectOption, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = `${opt.code || ''} ${opt.label} ${opt.meta || ''} ${opt.sublabel || ''} ${opt.searchText || ''}`.toLowerCase();
  return hay.includes(q);
}

/** Tính toán vị trí fixed cho popover (portal ra document.body) để không bao giờ bị cắt bởi modal hoặc container overflow. */
function usePortalPopoverPosition(
  open: boolean,
  triggerRef: React.RefObject<HTMLButtonElement | null>
): React.CSSProperties | null {
  const [style, setStyle] = useState<React.CSSProperties | null>(null);

  const update = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 4;
    const estHeight = 300;
    const spaceBelow = window.innerHeight - rect.bottom - gap - 12;
    const spaceAbove = rect.top - gap - 12;
    const openUp = spaceBelow < 210 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(160, Math.min(estHeight, openUp ? spaceAbove : spaceBelow));
    const width = Math.max(rect.width, 240);
    const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));

    if (openUp) {
      setStyle({
        position: 'fixed',
        left,
        bottom: window.innerHeight - rect.top + gap,
        width,
        maxHeight,
        zIndex: 200,
      });
    } else {
      setStyle({
        position: 'fixed',
        left,
        top: rect.bottom + gap,
        width,
        maxHeight,
        zIndex: 200,
      });
    }
  }, [triggerRef]);

  useLayoutEffect(() => {
    if (!open) {
      setStyle(null);
      return undefined;
    }
    update();
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, update]);

  return style;
}

/**
 * Dropdown select chuẩn UI LMSPLUS (viền bo góc, chevron bên phải)
 * có tùy chọn thanh tìm kiếm nhanh theo mã hoặc tên.
 */
export const SearchableSelect: React.FC<{
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  searchable?: boolean;
  emptyText?: string;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}> = ({
  value,
  onChange,
  options,
  placeholder = 'Chọn...',
  searchPlaceholder = 'Tìm theo mã hoặc tên...',
  searchable = true,
  emptyText = 'Không tìm thấy kết quả phù hợp',
  disabled = false,
  ariaLabel,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const portalStyle = usePortalPopoverPosition(open, triggerRef);

  const selected = useMemo(() => options.find((o) => o.value === value), [options, value]);
  const filtered = useMemo(() => (searchable ? options.filter((o) => matchesOption(o, query)) : options), [options, query, searchable]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return undefined;
    }
    if (searchable) {
      window.setTimeout(() => searchRef.current?.focus(), 0);
    }
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, searchable]);

  return (
    <div ref={wrapRef} className={`t-select-box${open ? ' is-open' : ''}${disabled ? ' is-disabled' : ''} ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        className="t-select-trigger"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || placeholder}
        onClick={() => !disabled && setOpen((prev) => !prev)}
      >
        <span className={`t-select-trigger__text${selected ? '' : ' is-placeholder'}`}>
          {selected ? formatOptionDisplay(selected) : placeholder}
        </span>
        <IconChevronDown size={16} className="t-select-trigger__chevron" />
      </button>

      {open && portalStyle && createPortal(
        <div
          ref={popoverRef}
          className="t-select-popover t-select-popover--portal"
          style={portalStyle}
          role="listbox"
          aria-label={ariaLabel || placeholder}
        >
          {searchable && (
            <div className="t-select-search">
              <input
                ref={searchRef}
                type="text"
                className="t-select-search__input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
              />
              <IconSearch size={15} className="t-select-search__icon" />
            </div>
          )}
          <div className="t-select-list">
            {filtered.length === 0 ? (
              <div className="t-select-empty">{emptyText}</div>
            ) : (
              filtered.map((opt, idx) => {
                const active = opt.value === value;
                const prevGroup = idx > 0 ? filtered[idx - 1].group : undefined;
                const showGroup = Boolean(opt.group && opt.group !== prevGroup);
                return (
                  <React.Fragment key={`${opt.value || '__empty__'}__${idx}`}>
                    {showGroup && <div className="t-select-group-label">{opt.group}</div>}
                    <button
                      type="button"
                      role="option"
                      disabled={opt.disabled}
                      aria-selected={active}
                      className={`t-select-option${active ? ' is-selected' : ''}`}
                      onClick={() => {
                        if (opt.disabled) return;
                        onChange(opt.value);
                        setOpen(false);
                      }}
                    >
                      <span className="t-select-option__content">
                        {opt.code && (
                          <>
                            <span className="t-select-option__code">{opt.code}</span>
                            <span className="t-select-option__sep" aria-hidden="true">-</span>
                          </>
                        )}
                        <span className="t-select-option__label">{opt.label}</span>
                        {opt.meta && (
                          <>
                            <span className="t-select-option__sep" aria-hidden="true">-</span>
                            <span className="t-select-option__meta">{opt.meta}</span>
                          </>
                        )}
                        {opt.sublabel && <span className="t-select-option__sub">{opt.sublabel}</span>}
                      </span>
                      {active && <IconCheck size={15} className="t-select-option__check" />}
                    </button>
                  </React.Fragment>
                );
              })
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

/**
 * Dropdown chọn nhiều mục (Multi-Select) với checkbox và thanh tìm kiếm nhanh theo mã hoặc tên.
 */
export const MultiSearchSelect: React.FC<{
  values: string[];
  onChange: (values: string[]) => void;
  options: SelectOption[];
  placeholder?: string;
  searchPlaceholder?: string;
  searchable?: boolean;
  emptyText?: string;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}> = ({
  values,
  onChange,
  options,
  placeholder = 'Chọn nhiều mục...',
  searchPlaceholder = 'Tìm theo mã hoặc tên...',
  searchable = true,
  emptyText = 'Không tìm thấy kết quả phù hợp',
  disabled = false,
  ariaLabel,
  className = '',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const portalStyle = usePortalPopoverPosition(open, triggerRef);

  const selectedSet = useMemo(() => new Set(values), [values]);
  const selectedOptions = useMemo(() => options.filter((o) => selectedSet.has(o.value)), [options, selectedSet]);
  const filtered = useMemo(() => (searchable ? options.filter((o) => matchesOption(o, query)) : options), [options, query, searchable]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return undefined;
    }
    if (searchable) {
      window.setTimeout(() => searchRef.current?.focus(), 0);
    }
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, searchable]);

  const toggle = (val: string) => {
    if (selectedSet.has(val)) {
      onChange(values.filter((v) => v !== val));
    } else {
      onChange([...values, val]);
    }
  };

  return (
    <div ref={wrapRef} className={`t-select-box${open ? ' is-open' : ''}${disabled ? ' is-disabled' : ''} ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        className="t-select-trigger"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || placeholder}
        onClick={() => !disabled && setOpen((prev) => !prev)}
      >
        <span className={`t-select-trigger__text${selectedOptions.length > 0 ? '' : ' is-placeholder'}`}>
          {selectedOptions.length === 0
            ? placeholder
            : selectedOptions.length === 1
              ? formatOptionDisplay(selectedOptions[0])
              : `Đã chọn ${selectedOptions.length} mục`}
        </span>
        <IconChevronDown size={16} className="t-select-trigger__chevron" />
      </button>

      {selectedOptions.length > 0 && (
        <div className="t-select-chips">
          {selectedOptions.map((opt) => (
            <span key={opt.value} className="t-select-chip">
              <span>{formatOptionDisplay(opt)}</span>
              {!disabled && (
                <button
                  type="button"
                  className="t-select-chip__remove"
                  aria-label={`Bỏ chọn ${opt.label}`}
                  onClick={() => toggle(opt.value)}
                >
                  <IconX size={12} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}

      {open && portalStyle && createPortal(
        <div
          ref={popoverRef}
          className="t-select-popover t-select-popover--portal"
          style={portalStyle}
          role="listbox"
          aria-multiselectable="true"
          aria-label={ariaLabel || placeholder}
        >
          {searchable && (
            <div className="t-select-search">
              <input
                ref={searchRef}
                type="text"
                className="t-select-search__input"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
              />
              <IconSearch size={15} className="t-select-search__icon" />
            </div>
          )}
          <div className="t-select-list">
            {filtered.length === 0 ? (
              <div className="t-select-empty">{emptyText}</div>
            ) : (
              filtered.map((opt) => {
                const checked = selectedSet.has(opt.value);
                return (
                  <label key={opt.value} className={`t-select-option t-select-option--multi${checked ? ' is-selected' : ''}`}>
                    <input
                      type="checkbox"
                      className="t-select-option__checkbox"
                      checked={checked}
                      onChange={() => toggle(opt.value)}
                    />
                    <span className="t-select-option__content">
                      {opt.code && (
                        <>
                          <span className="t-select-option__code">{opt.code}</span>
                          <span className="t-select-option__sep" aria-hidden="true">-</span>
                        </>
                      )}
                      <span className="t-select-option__label">{opt.label}</span>
                      {opt.meta && (
                        <>
                          <span className="t-select-option__sep" aria-hidden="true">-</span>
                          <span className="t-select-option__meta">{opt.meta}</span>
                        </>
                      )}
                      {opt.sublabel && <span className="t-select-option__sub">{opt.sublabel}</span>}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export type UiSelectChangeEvent = {
  target: { value: string; name?: string };
  currentTarget: { value: string; name?: string };
};

export interface UiSelectProps {
  value?: string | number | readonly string[];
  defaultValue?: string | number;
  onChange?: (e: UiSelectChangeEvent) => void;
  children?: React.ReactNode;
  disabled?: boolean;
  required?: boolean;
  name?: string;
  id?: string;
  title?: string;
  className?: string;
  style?: React.CSSProperties;
  'aria-label'?: string;
  ariaLabel?: string;
  searchable?: boolean;
  placeholder?: string;
  searchPlaceholder?: string;
}

function extractNodeText(node: React.ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractNodeText).join('');
  if (React.isValidElement(node)) {
    return extractNodeText((node.props as { children?: React.ReactNode }).children);
  }
  return '';
}

function parseSelectChildren(children: React.ReactNode, group?: string): SelectOption[] {
  const out: SelectOption[] = [];
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    if (child.type === React.Fragment) {
      out.push(...parseSelectChildren((child.props as { children?: React.ReactNode }).children, group));
      return;
    }
    if (child.type === 'optgroup') {
      const p = child.props as { label?: string; children?: React.ReactNode };
      out.push(...parseSelectChildren(p.children, p.label || group));
      return;
    }
    if (child.type === 'option') {
      const p = child.props as { value?: string | number; disabled?: boolean; children?: React.ReactNode };
      const labelText = extractNodeText(p.children).trim();
      const val = p.value !== undefined ? String(p.value) : labelText;
      out.push({
        value: val,
        label: labelText || val,
        disabled: Boolean(p.disabled),
        group,
      });
    }
  });
  return out;
}

/**
 * Drop-in replacement cho thẻ <select> theo đúng chuẩn UI của dự án (t-select-box / SearchableSelect).
 * Hỗ trợ trực tiếp các <option> / <optgroup> con, onChange({ target: { value } }) và HTML5 required.
 */
export const UiSelect: React.FC<UiSelectProps> = ({
  value,
  defaultValue,
  onChange,
  children,
  disabled = false,
  required = false,
  name,
  id,
  title,
  className = '',
  style,
  'aria-label': ariaLabelProp,
  ariaLabel,
  searchable,
  placeholder = 'Chọn...',
  searchPlaceholder = 'Tìm kiếm lựa chọn...',
}) => {
  const options = useMemo(() => parseSelectChildren(children), [children]);
  const [uncontrolledVal, setUncontrolledVal] = useState<string>(
    defaultValue !== undefined ? String(defaultValue) : (options[0]?.value ?? '')
  );
  const isControlled = value !== undefined;
  const currentValue = isControlled ? String(value ?? '') : uncontrolledVal;
  const effectiveSearchable = searchable !== undefined ? searchable : options.length >= 8;

  const cleanedClassName = className
    .split(/\s+/)
    .filter((c) => c && c !== 't-input' && c !== 't-select')
    .join(' ');

  const handleSelect = (nextVal: string) => {
    if (!isControlled) setUncontrolledVal(nextVal);
    onChange?.({
      target: { value: nextVal, name },
      currentTarget: { value: nextVal, name },
    });
  };

  return (
    <div className={`t-ui-select-host ${cleanedClassName}`} style={style} title={title} id={id}>
      <SearchableSelect
        value={currentValue}
        onChange={handleSelect}
        options={options}
        placeholder={placeholder}
        searchPlaceholder={searchPlaceholder}
        searchable={effectiveSearchable}
        disabled={disabled}
        ariaLabel={ariaLabel || ariaLabelProp || title || placeholder}
      />
      {required && (
        <input
          type="text"
          name={name}
          value={currentValue}
          onChange={() => undefined}
          required
          tabIndex={-1}
          aria-hidden="true"
          className="t-select-native-required"
        />
      )}
    </div>
  );
};
