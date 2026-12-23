'use client';
// Small building blocks on top of the design system classes.
import { Check, Clock, Hourglass, Minus, X } from 'lucide-react';
import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { initials } from '@/lib/format';
import { divClass } from '@/lib/roles';
import type { DivisionKind } from '@/lib/types';

// ----- Status chips: always an icon and a word, never colour alone -----
type ChipKind = 'ok' | 'bad' | 'warn' | 'void' | 'pending' | 'soft';
const chipIcon = { ok: Check, bad: X, warn: Clock, void: Minus, pending: Hourglass, soft: null } as const;
export function Chip({ kind, children }: { kind: ChipKind; children: React.ReactNode }) {
  const Icon = chipIcon[kind];
  const cls = kind === 'pending' ? 'warn' : kind;
  return (
    <span className={`tx-chip tx-chip--${cls}`}>
      {Icon && <Icon aria-hidden="true" />}
      {children}
    </span>
  );
}

// Division tag, outlined in the division colour, always with a name.
export function DivTag({ kind, children }: { kind: DivisionKind | null | undefined; children: React.ReactNode }) {
  const c = divClass(kind);
  return <span className={`tx-tag ${c ? `tx-tag--${c}` : ''}`} style={c ? undefined : { color: 'var(--ink-2)' }}>{children}</span>;
}

export function Avatar({ name, small = false, photo, size }: { name: string; small?: boolean; photo?: string | null; size?: number }) {
  const style = size ? { width: size, height: size, minWidth: size } : undefined;
  if (photo) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img loading="lazy" decoding="async" src={photo} alt="" title={name} aria-hidden="true" className={`tx-av ${small ? 'tx-av--sm' : ''} object-cover`} style={{ ...style, padding: 0 }} />;
  }
  return <span className={`tx-av ${small ? 'tx-av--sm' : ''}`} title={name} aria-hidden="true" style={style}>{initials(name)}</span>;
}

// ----- Empty state: dashed frame, red X, one line, one action -----
export function EmptyState({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="tx-empty">
      <div className="tx-empty__x" aria-hidden="true" />
      <h3 className="h4">{title}</h3>
      {children && <p>{children}</p>}
      {action}
    </div>
  );
}

// ----- Form fields: label above, 16px text, help or error below -----
type FieldProps = { label: string; help?: string; error?: string | null; children: React.ReactNode; htmlFor?: string };
export function Field({ label, help, error, children, htmlFor }: FieldProps) {
  return (
    <div className={`tx-field ${error ? 'is-error' : ''}`}>
      <label className="tx-label" htmlFor={htmlFor}>{label}</label>
      {children}
      {(error || help) && <p className="tx-help" role={error ? 'alert' : undefined}>{error ?? help}</p>}
    </div>
  );
}

export function TextInput(props: React.InputHTMLAttributes<HTMLInputElement> & { label: string; help?: string; error?: string | null }) {
  const { label, help, error, id, className, ...rest } = props;
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field label={label} help={help} error={error} htmlFor={fid}>
      <input id={fid} className={`tx-input ${className ?? ''}`} aria-invalid={!!error || undefined} {...rest} />
    </Field>
  );
}

export function TextArea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string; help?: string; error?: string | null }) {
  const { label, help, error, id, ...rest } = props;
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field label={label} help={help} error={error} htmlFor={fid}>
      <textarea id={fid} className="tx-input" aria-invalid={!!error || undefined} {...rest} />
    </Field>
  );
}

export function Select(props: React.SelectHTMLAttributes<HTMLSelectElement> & { label: string; help?: string; error?: string | null }) {
  const { label, help, error, id, children, ...rest } = props;
  const auto = useId();
  const fid = id ?? auto;
  return (
    <Field label={label} help={help} error={error} htmlFor={fid}>
      <select id={fid} className="tx-select" aria-invalid={!!error || undefined} {...rest}>{children}</select>
    </Field>
  );
}

export function Check2({ label, ...rest }: React.InputHTMLAttributes<HTMLInputElement> & { label: React.ReactNode }) {
  return (
    <label className="tx-check">
      <input type="checkbox" {...rest} />
      <span>{label}</span>
    </label>
  );
}

// Segmented control for 2–4 exclusive options.
export function Segmented<T extends string>({ value, options, onChange, label }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string;
}) {
  return (
    <div className="tx-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value}
          className={o.value === value ? 'is-on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

// ----- Modal: bottom sheet on mobile, centred dialog on desktop -----
export function Modal({ open, onClose, title, children, actions, labelledBy }: {
  open: boolean; onClose: () => void; title: string; children: React.ReactNode; actions?: React.ReactNode; labelledBy?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef(onClose); close.current = onClose;
  const tid = useId();
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    const focusable = () => Array.from(ref.current?.querySelectorAll<HTMLElement>('a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex="0"]') ?? []).filter((el) => el.getClientRects().length > 0);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); close.current(); }
      if (e.key !== 'Tab') return;
      const items = focusable(), first = items[0], last = items.at(-1);
      if (!first) { e.preventDefault(); ref.current?.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    (focusable().find((el) => !el.hasAttribute('data-close')) ?? focusable()[0] ?? ref.current)?.focus();
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; if (prev?.isConnected) prev.focus({ preventScroll: true }); };
  }, [open]);
  if (!open) return null;
  return createPortal(
    <div className="tx-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} tabIndex={-1} className="tx-modal" role="dialog" aria-modal="true" aria-labelledby={labelledBy ?? tid}>
        <div className="tx-modal__grab md:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-s3 mb-s4">
          <h2 id={tid} className="h4">{title}</h2>
          <button data-close className="tx-iconbtn -mr-s2 -mt-s2" onClick={onClose} aria-label="Close"><X /></button>
        </div>
        {children}
        {actions && <div className="tx-modal__actions">{actions}</div>}
      </div>
    </div>,
    document.body,
  );
}

// Loading button: label stays, a 2px red bar runs underneath.
export function Button({ variant = 'primary', loading, block, small, className = '', children, ...rest }:
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; loading?: boolean; block?: boolean; small?: boolean }) {
  return (
    <button
      className={`tx-btn tx-btn--${variant} ${block ? 'tx-btn--block' : ''} ${small ? 'tx-btn--sm' : ''} ${loading ? 'is-loading' : ''} ${className}`}
      aria-busy={loading || undefined}
      disabled={rest.disabled || loading}
      {...rest}
    >
      {children}
    </button>
  );
}


// Placeholders shaped like what is about to appear, with a soft moving light
// (still for people who ask for less motion). A plain block when no kind is given.
type SkelKind = 'rows' | 'cards' | 'table' | 'form' | 'board' | 'calendar' | 'mail' | 'slides';
export function Skeleton({ h = 20, w = '100%', className = '', kind, n }: { h?: number; w?: number | string; className?: string; kind?: SkelKind; n?: number }) {
  if (!kind) return <div className={`tx-skel ${className}`} style={{ height: h, width: w }} aria-hidden="true" />;
  const some = (count: number, each: (i: number) => React.ReactNode) => Array.from({ length: n ?? count }, (_, i) => <React.Fragment key={i}>{each(i)}</React.Fragment>);
  const bar = (width: string, height = 12) => <span className="tx-skel" style={{ width, height }} />;
  const wide = (i: number) => ['46%', '34%', '52%', '40%'][i % 4]; // uneven, like real names
  const row = (i: number) => <div className="sk-row"><span className="tx-skel sk-dot" /><span className="sk-lines">{bar(wide(i), 14)}{bar('68%', 10)}</span>{bar('84px', 24)}</div>;
  return (
    <div className={`sk sk--${kind} ${className}`} role="status" aria-busy="true">
      <span className="sr-only">Loading…</span>
      {kind === 'rows' && some(6, row)}
      {kind === 'cards' && some(6, (i) => <div className="sk-card">{bar('100%', h > 20 ? h : 120)}{bar(wide(i), 16)}{bar('80%', 10)}{bar('55%', 10)}</div>)}
      {kind === 'table' && <>{bar('100%', 34)}{some(8, (i) => <div className="sk-tr">{bar(wide(i))}{bar('60%')}{bar('70%')}{bar('40%')}</div>)}</>}
      {kind === 'form' && some(5, () => <div className="sk-lines">{bar('22%', 10)}{bar('100%', 44)}</div>)}
      {kind === 'board' && some(4, (c) => <div className="sk-col">{bar('50%', 14)}{Array.from({ length: 3 - (c % 2) }, (_, i) => <div key={i} className="sk-card">{bar(wide(i), 14)}{bar('90%', 10)}{bar('40%', 18)}</div>)}</div>)}
      {kind === 'calendar' && some(35, (i) => <div className="sk-day">{bar('22px', 12)}{i % 4 === 1 && bar('90%', 14)}</div>)}
      {kind === 'mail' && <><div className="sk-pane sk-pane--side">{[0, 1, 2, 3].map((i) => <React.Fragment key={i}>{bar('90%', 30)}</React.Fragment>)}</div>
        <div className="sk-pane">{[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="sk-row">{<span className="tx-skel sk-dot" />}<span className="sk-lines">{bar(wide(i), 13)}{bar('90%', 10)}</span></div>)}</div>
        <div className="sk-pane sk-pane--read">{bar('55%', 24)}{bar('35%', 12)}{bar('100%', 160)}</div></>}
      {kind === 'slides' && some(3, () => <div className="tx-skel" style={{ aspectRatio: '16 / 9', width: '100%' }} />)}
    </div>
  );
}
