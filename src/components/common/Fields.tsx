/** Small, reusable form controls used across panels. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePrefs } from '@/stores/hooks';
import { prefsStore } from '@/stores/prefsStore';
import { Icon } from './Icon';

/** Numeric input that commits on Enter/blur, supports ↑/↓ stepping and label scrubbing. */
export function NumberField({
  label,
  value,
  onChange,
  step = 1,
  min,
  max,
  suffix,
  precision = 2,
  disabled,
  title,
}: {
  label?: string;
  value: number | null;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  suffix?: string;
  precision?: number;
  disabled?: boolean;
  title?: string;
}) {
  const fmt = (v: number | null) => (v === null || !Number.isFinite(v) ? '' : String(+v.toFixed(precision)));
  const [text, setText] = useState(fmt(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(fmt(value));
  }, [value]);

  const clampV = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
  const commit = (raw: string) => {
    // Tapped and left as it was (or left empty): nothing changes.
    if (!raw.trim() || raw === fmt(value)) return setText(fmt(value));
    // Allow simple arithmetic such as "100*2" or "50+10".
    let v = Number(raw);
    if (!Number.isFinite(v) && /^[\d\s+\-*/.()]+$/.test(raw)) {
      try {
        v = Function(`"use strict";return (${raw})`)() as number;
      } catch {
        v = NaN;
      }
    }
    if (Number.isFinite(v)) onChange(clampV(v));
    else setText(fmt(value));
  };

  const scrub = (e: React.PointerEvent) => {
    if (disabled || value === null) return;
    const startX = e.clientX;
    const start = value;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      onChange(clampV(+(start + Math.round(dx / 2) * step * (ev.shiftKey ? 10 : 1)).toFixed(precision)));
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };

  return (
    <label className={`field num ${disabled ? 'disabled' : ''}`} title={title}>
      {label && (
        <span className="field-label scrub" onPointerDown={scrub}>
          {label}
        </span>
      )}
      <input
        type="text"
        inputMode="decimal"
        disabled={disabled}
        value={text}
        onFocus={(e) => {
          focused.current = true;
          e.currentTarget.select();
        }}
        onBlur={(e) => {
          focused.current = false;
          commit(e.currentTarget.value);
        }}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.currentTarget.blur(); // leaving the field commits it, once
          } else if (e.key === 'Escape') {
            setText(fmt(value));
            e.currentTarget.blur();
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const base = Number(text) || 0;
            const v = clampV(+(base + (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 10 : 1)).toFixed(precision));
            setText(fmt(v));
            onChange(v);
          }
        }}
      />
      {suffix && <span className="field-suffix">{suffix}</span>}
    </label>
  );
}

export function ColorField({ value, onChange, label, title }: { value: string; onChange: (v: string) => void; label?: string; title?: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = (v: string) => {
    const m = v.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!m) return setText(value);
    let hex = m[1];
    if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
    hex = `#${hex.toLowerCase()}`;
    if (hex === value.toLowerCase()) return setText(value);
    onChange(hex);
  };
  return (
    <label className="field color" title={title}>
      {label && <span className="field-label">{label}</span>}
      <span className="swatch-input" style={{ background: value }}>
        <input type="color" value={value} onChange={(e) => onChange(e.target.value)} />
      </span>
      <input type="text" value={text} onChange={(e) => setText(e.target.value)} onBlur={(e) => commit(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && commit(e.currentTarget.value)} />
    </label>
  );
}

export function Select<T extends string>({ value, options, onChange, label, title }: { value: T; options: { value: T; label: string; disabled?: boolean }[]; onChange: (v: T) => void; label?: string; title?: string }) {
  return (
    <label className="field select" title={title}>
      {label && <span className="field-label">{label}</span>}
      <select value={value} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Slider({ value, onChange, min = 0, max = 100, step = 1, label, suffix = '', onCommit }: { value: number; onChange: (v: number) => void; onCommit?: () => void; min?: number; max?: number; step?: number; label?: string; suffix?: string }) {
  return (
    <label className="field slider">
      {label && <span className="field-label">{label}</span>}
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} onPointerUp={onCommit} onKeyUp={onCommit} />
      <span className="field-value">
        {Math.round(value * 100) / 100}
        {suffix}
      </span>
    </label>
  );
}

export function IconButton({ icon, title, onClick, active, disabled, size = 16, children, className = '' }: { icon: string; title: string; onClick?: () => void; active?: boolean; disabled?: boolean; size?: number; children?: ReactNode; className?: string }) {
  return (
    <button type="button" className={`icon-btn ${active ? 'active' : ''} ${className}`} title={title} aria-label={title} disabled={disabled} onClick={onClick}>
      <Icon name={icon} size={size} />
      {children}
    </button>
  );
}

/** Collapsible panel section; collapsed state persists in preferences. */
export function Section({ id, title, children, actions }: { id: string; title: string; children: ReactNode; actions?: ReactNode }) {
  const collapsed = usePrefs((s) => !!s.collapsed[id]);
  return (
    <section className={`section ${collapsed ? 'collapsed' : ''}`}>
      <header className="section-header">
        <button type="button" className="section-toggle" onClick={() => prefsStore.getState().toggleCollapsed(id)}>
          <Icon name={collapsed ? 'chevronRight' : 'chevronDown'} size={14} />
          <span>{title}</span>
        </button>
        <div className="section-actions">{actions}</div>
      </header>
      {!collapsed && <div className="section-body">{children}</div>}
    </section>
  );
}
