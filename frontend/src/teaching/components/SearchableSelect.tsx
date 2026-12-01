import React, { useEffect, useMemo, useRef, useState } from 'react';
import { IconCheck, IconChevronDown, IconSearch, IconX } from './Icons';

export interface SelectOption {
  value: string;
  label: string;
  code?: string;
  sublabel?: string;
  searchText?: string;
}

function matchesOption(opt: SelectOption, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = `${opt.code || ''} ${opt.label} ${opt.sublabel || ''} ${opt.searchText || ''}`.toLowerCase();
  return hay.includes(q);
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
  const searchRef = useRef<HTMLInputElement>(null);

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
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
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
        type="button"
        className="t-select-trigger"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || placeholder}
        onClick={() => !disabled && setOpen((prev) => !prev)}
      >
        <span className={`t-select-trigger__text${selected ? '' : ' is-placeholder'}`}>
          {selected ? (selected.code ? `${selected.code} — ${selected.label}` : selected.label) : placeholder}
        </span>
        <IconChevronDown size={16} className="t-select-trigger__chevron" />
      </button>

      {open && (
        <div className="t-select-popover" role="listbox" aria-label={ariaLabel || placeholder}>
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
                const active = opt.value === value;
                return (
                  <button
                    key={opt.value || '__empty__'}
                    type="button"
                    role="option"
                    aria-selected={active}
                    className={`t-select-option${active ? ' is-selected' : ''}`}
                    onClick={() => {
                      onChange(opt.value);
                      setOpen(false);
                    }}
                  >
                    <span className="t-select-option__content">
                      {opt.code && <span className="t-select-option__code">{opt.code}</span>}
                      <span className="t-select-option__label">{opt.label}</span>
                      {opt.sublabel && <span className="t-select-option__sub">{opt.sublabel}</span>}
                    </span>
                    {active && <IconCheck size={15} className="t-select-option__check" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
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
  const searchRef = useRef<HTMLInputElement>(null);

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
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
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
              ? (selectedOptions[0].code ? `${selectedOptions[0].code} — ${selectedOptions[0].label}` : selectedOptions[0].label)
              : `Đã chọn ${selectedOptions.length} mục`}
        </span>
        <IconChevronDown size={16} className="t-select-trigger__chevron" />
      </button>

      {selectedOptions.length > 0 && (
        <div className="t-select-chips">
          {selectedOptions.map((opt) => (
            <span key={opt.value} className="t-select-chip">
              <span>{opt.code ? `${opt.code} · ${opt.label}` : opt.label}</span>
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

      {open && (
        <div className="t-select-popover" role="listbox" aria-multiselectable="true" aria-label={ariaLabel || placeholder}>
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
                      {opt.code && <span className="t-select-option__code">{opt.code}</span>}
                      <span className="t-select-option__label">{opt.label}</span>
                      {opt.sublabel && <span className="t-select-option__sub">{opt.sublabel}</span>}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
