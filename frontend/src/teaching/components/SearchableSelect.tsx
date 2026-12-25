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

export type SelectSize = 'sm' | 'md';

function matchesOption(opt: SelectOption, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = `${opt.code || ''} ${opt.label} ${opt.meta || ''} ${opt.sublabel || ''} ${opt.searchText || ''}`.toLowerCase();
  return hay.includes(q);
}

const SelectSearchBar: React.FC<{
  inputRef: React.RefObject<HTMLInputElement>;
  query: string;
  onChange: (next: string) => void;
  placeholder: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}> = ({ inputRef, query, onChange, placeholder, onKeyDown }) => (
  <div className="t-select-search">
    <IconSearch size={15} className="t-select-search__icon" />
    <input
      ref={inputRef}
      type="text"
      className="t-select-search__input"
      value={query}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
      placeholder={placeholder}
      aria-label={placeholder}
    />
    {query.length > 0 && (
      <button
        type="button"
        className="t-select-search__clear"
        aria-label="Xóa từ khóa"
        onClick={() => {
          onChange('');
          inputRef.current?.focus();
        }}
      >
        <IconX size={13} />
      </button>
    )}
  </div>
);

function optionFullTitle(option: SelectOption): string {
  const main = option.code ? `${option.code} · ${option.label}` : option.label;
  const sub = [option.meta, option.sublabel].filter(Boolean).join(' · ');
  return sub ? `${main} — ${sub}` : main;
}

const SelectOptionBody: React.FC<{ option: SelectOption }> = ({ option }) => {
  const subText = [option.meta, option.sublabel].filter(Boolean).join(' · ');
  return (
    <span className="t-select-option__body" title={optionFullTitle(option)}>
      <span className="t-select-option__main">
        {option.code && <span className="t-select-option__code">{option.code}</span>}
        <span className="t-select-option__label">{option.label}</span>
      </span>
      {subText && <span className="t-select-option__sub">{subText}</span>}
    </span>
  );
};

/** Tính toán vị trí fixed cho popover (portal ra document.body) để không bao giờ bị cắt bởi modal hoặc container overflow. */
function usePortalPopoverPosition(
  open: boolean,
  triggerRef: React.RefObject<HTMLElement | null>
): React.CSSProperties | null {
  const [style, setStyle] = useState<React.CSSProperties | null>(null);

  const update = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const gap = 6;
    const estHeight = 320;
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
        zIndex: 260,
      });
    } else {
      setStyle({
        position: 'fixed',
        left,
        top: rect.bottom + gap,
        width,
        maxHeight,
        zIndex: 260,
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
  size?: SelectSize;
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
  size = 'md',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(-1);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const portalStyle = usePortalPopoverPosition(open, triggerRef);

  const selected = useMemo(() => options.find((o) => o.value === value), [options, value]);
  const filtered = useMemo(() => (searchable ? options.filter((o) => matchesOption(o, query)) : options), [options, query, searchable]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIndex(-1);
      return undefined;
    }
    const selIdx = options.findIndex((o) => o.value === value && !o.disabled);
    setActiveIndex(selIdx >= 0 ? selIdx : options.findIndex((o) => !o.disabled));
    if (searchable) {
      window.setTimeout(() => searchRef.current?.focus(), 0);
    }
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (wrapRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, searchable]);

  const moveActive = useCallback(
    (delta: 1 | -1) => {
      if (filtered.length === 0) return;
      let next = activeIndex;
      for (let i = 0; i < filtered.length; i++) {
        next = (next + delta + filtered.length) % filtered.length;
        if (!filtered[next].disabled) {
          setActiveIndex(next);
          const itemEl = listRef.current?.querySelector<HTMLElement>(`[data-option-idx="${next}"]`);
          itemEl?.scrollIntoView({ block: 'nearest' });
          break;
        }
      }
    },
    [activeIndex, filtered]
  );

  const handleListKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      moveActive(1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      moveActive(-1);
    } else if (e.key === 'Enter' && activeIndex >= 0 && filtered[activeIndex] && !filtered[activeIndex].disabled) {
      e.preventDefault();
      onChange(filtered[activeIndex].value);
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  return (
    <div
      ref={wrapRef}
      className={`t-select-box${size === 'sm' ? ' t-select-box--sm' : ''}${open ? ' is-open' : ''}${disabled ? ' is-disabled' : ''} ${className}`.trim()}
    >
      <button
        ref={triggerRef}
        type="button"
        className="t-select-trigger"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || placeholder}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onKeyDown={handleListKeyDown}
      >
        <span
          className={`t-select-trigger__text${selected ? '' : ' is-placeholder'}`}
          title={selected ? optionFullTitle(selected) : undefined}
        >
          {selected ? (
            <>
              {selected.code && <span className="t-select-trigger__code">{selected.code}</span>}
              <span className="t-select-trigger__label">{selected.label}</span>
            </>
          ) : (
            placeholder
          )}
        </span>
        <IconChevronDown size={15} className="t-select-trigger__chevron" />
      </button>

      {open && portalStyle && createPortal(
        <div
          ref={popoverRef}
          className="t-select-popover t-select-popover--portal"
          style={portalStyle}
          role="listbox"
          aria-label={ariaLabel || placeholder}
          onKeyDown={handleListKeyDown}
        >
          {searchable && (
            <SelectSearchBar
              inputRef={searchRef}
              query={query}
              onChange={(next) => {
                setQuery(next);
                const firstEnabled = options.filter((o) => matchesOption(o, next)).findIndex((o) => !o.disabled);
                setActiveIndex(firstEnabled);
              }}
              placeholder={searchPlaceholder}
              onKeyDown={handleListKeyDown}
            />
          )}
          <div ref={listRef} className="t-select-list">
            {filtered.length === 0 ? (
              <div className="t-select-empty">{emptyText}</div>
            ) : (
              filtered.map((opt, idx) => {
                const active = opt.value === value;
                const isNavActive = idx === activeIndex;
                const prevGroup = idx > 0 ? filtered[idx - 1].group : undefined;
                const showGroup = Boolean(opt.group && opt.group !== prevGroup);
                return (
                  <React.Fragment key={`${opt.value || '__empty__'}__${idx}`}>
                    {showGroup && <div className="t-select-group-label">{opt.group}</div>}
                    <button
                      type="button"
                      role="option"
                      data-option-idx={idx}
                      disabled={opt.disabled}
                      aria-selected={active}
                      title={optionFullTitle(opt)}
                      className={`t-select-option${active ? ' is-selected' : ''}${isNavActive ? ' is-active' : ''}`}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => {
                        if (opt.disabled) return;
                        onChange(opt.value);
                        setOpen(false);
                      }}
                    >
                      <SelectOptionBody option={opt} />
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
 * Dropdown chọn nhiều mục (Multi-Select) với checkbox, tìm kiếm nhanh và chip gọn trong khung chọn.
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
  size?: SelectSize;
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
  size = 'md',
}) => {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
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
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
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

  const visibleChips = selectedOptions.slice(0, 3);
  const overflowCount = Math.max(0, selectedOptions.length - 3);

  return (
    <div
      ref={wrapRef}
      className={`t-select-box${size === 'sm' ? ' t-select-box--sm' : ''}${open ? ' is-open' : ''}${disabled ? ' is-disabled' : ''} ${className}`.trim()}
    >
      <div
        ref={triggerRef}
        role="combobox"
        tabIndex={disabled ? -1 : 0}
        className="t-select-trigger t-select-trigger--multi"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-disabled={disabled}
        aria-label={ariaLabel || placeholder}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            setOpen((prev) => !prev);
          }
        }}
      >
        {selectedOptions.length === 0 ? (
          <span className="t-select-trigger__text is-placeholder">{placeholder}</span>
        ) : (
          <div className="t-select-inline-tags">
            {visibleChips.map((opt) => (
              <span key={opt.value} className="t-select-chip" title={opt.label}>
                <span className="t-select-chip__text">{opt.code ? `${opt.code} · ${opt.label}` : opt.label}</span>
                {!disabled && (
                  <button
                    type="button"
                    className="t-select-chip__remove"
                    aria-label={`Bỏ chọn ${opt.label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggle(opt.value);
                    }}
                  >
                    <IconX size={11} />
                  </button>
                )}
              </span>
            ))}
            {overflowCount > 0 && (
              <span className="t-select-chip t-select-chip--more tabular-nums">+{overflowCount}</span>
            )}
          </div>
        )}
        <span className="t-select-trigger__end">
          {!disabled && selectedOptions.length > 1 && (
            <button
              type="button"
              className="t-select-trigger__clear"
              aria-label="Bỏ chọn tất cả"
              title="Bỏ chọn tất cả"
              onClick={(e) => {
                e.stopPropagation();
                onChange([]);
              }}
            >
              <IconX size={13} />
            </button>
          )}
          <IconChevronDown size={15} className="t-select-trigger__chevron" />
        </span>
      </div>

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
            <SelectSearchBar
              inputRef={searchRef}
              query={query}
              onChange={setQuery}
              placeholder={searchPlaceholder}
            />
          )}
          <div className="t-select-list">
            {filtered.length === 0 ? (
              <div className="t-select-empty">{emptyText}</div>
            ) : (
              filtered.map((opt) => {
                const checked = selectedSet.has(opt.value);
                return (
                  <label
                    key={opt.value}
                    title={optionFullTitle(opt)}
                    className={`t-select-option t-select-option--multi${checked ? ' is-selected' : ''}`}
                  >
                    <input
                      type="checkbox"
                      className="t-select-option__checkbox"
                      checked={checked}
                      onChange={() => toggle(opt.value)}
                    />
                    <SelectOptionBody option={opt} />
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
  size?: SelectSize;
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

const OPTION_CODE_PREFIX_RE = /^([A-Z0-9][A-Z0-9._-]{1,24})\s+-\s+(.+)$/;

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
      const rawLabel = extractNodeText(p.children).trim();
      const cleanedLabel = rawLabel.replace(/^--\s*|\s*--$/g, '').trim();
      const val = p.value !== undefined ? String(p.value) : rawLabel;
      const codeMatch = val !== '' ? cleanedLabel.match(OPTION_CODE_PREFIX_RE) : null;
      out.push({
        value: val,
        code: codeMatch ? codeMatch[1] : undefined,
        label: codeMatch ? codeMatch[2].trim() : (cleanedLabel || val),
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
  size,
}) => {
  const options = useMemo(() => parseSelectChildren(children), [children]);
  const [uncontrolledVal, setUncontrolledVal] = useState<string>(
    defaultValue !== undefined ? String(defaultValue) : (options[0]?.value ?? '')
  );
  const isControlled = value !== undefined;
  const currentValue = isControlled ? String(value ?? '') : uncontrolledVal;
  const effectiveSearchable = searchable !== undefined ? searchable : options.length >= 8;

  const classTokens = className.split(/\s+/).filter(Boolean);
  const effectiveSize: SelectSize = size ?? (classTokens.includes('t-input--sm') ? 'sm' : 'md');
  const cleanedClassName = classTokens
    .filter((c) => c !== 't-input' && c !== 't-input--sm' && c !== 't-select')
    .join(' ');

  const handleSelect = (nextVal: string) => {
    if (!isControlled) setUncontrolledVal(nextVal);
    onChange?.({
      target: { value: nextVal, name },
      currentTarget: { value: nextVal, name },
    });
  };

  return (
    <div className={`t-ui-select-host ${cleanedClassName}`.trim()} style={style} title={title} id={id}>
      <SearchableSelect
        value={currentValue}
        onChange={handleSelect}
        options={options}
        placeholder={placeholder}
        searchPlaceholder={searchPlaceholder}
        searchable={effectiveSearchable}
        disabled={disabled}
        size={effectiveSize}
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
