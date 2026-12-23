'use client';
// Long lists in pages, the way a mailbox does it: "1–50 of 441" with arrows,
// and 50, 120 or 250 at a time. Hidden while everything fits on one page.
// Filters, totals and downloads still work on the whole list, not the page.
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useRef, useState } from 'react';

const SIZES = [50, 120, 250];

export function Paged<T>({ list, resetKey, compact, children }: {
  list: T[];
  /** Go back to the first page when this changes (the filters and search). */
  resetKey: string;
  /** One small pager above the list only, for narrow panes. */
  compact?: boolean;
  children: (items: T[]) => React.ReactNode;
}) {
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(SIZES[0]);
  const [key, setKey] = useState(resetKey);
  const top = useRef<HTMLDivElement>(null);
  if (key !== resetKey) { setKey(resetKey); setPage(0); }
  const last = Math.max(0, Math.ceil(list.length / size) - 1);
  const at = Math.min(page, last); // the list can get shorter while a later page is open
  if (list.length <= SIZES[0]) return <>{children(list)}</>;

  const go = (n: number) => { setPage(n); requestAnimationFrame(() => top.current?.scrollIntoView({ block: 'nearest' })); };
  const pager = (where: string) => (
    <nav className={`pager ${compact ? 'pager--compact' : ''}`} aria-label={`Pages, ${where}`}>
      {!compact && <label className="pager__size">Show<select value={size} onChange={(e) => { const s = Number(e.target.value); setPage(Math.floor((at * size) / s)); setSize(s); }}>
        {SIZES.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>}
      <span className="pager__range" aria-live="polite">{at * size + 1}–{Math.min((at + 1) * size, list.length)} of {list.length.toLocaleString('en-US')}</span>
      <button type="button" aria-label="Previous page" disabled={at === 0} onClick={() => go(at - 1)}><ChevronLeft size={18} aria-hidden="true" /></button>
      <button type="button" aria-label="Next page" disabled={at === last} onClick={() => go(at + 1)}><ChevronRight size={18} aria-hidden="true" /></button>
    </nav>
  );
  return <>
    <div ref={top} className="pager-top">{pager('above the list')}</div>
    {children(list.slice(at * size, (at + 1) * size))}
    {!compact && pager('below the list')}
  </>;
}
