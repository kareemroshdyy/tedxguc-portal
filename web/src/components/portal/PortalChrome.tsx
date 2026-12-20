'use client';
// Portal chrome (design system: AppChrome): sticky top bar with the lockup,
// notifications and avatar; a 248px sidebar on desktop; five tabs on mobile.
import {
  Bell, CalendarClock, CalendarDays, CircleUser, CreditCard, Globe, Inbox, Settings2, ClipboardCheck, FileSignature, FolderOpen, LayoutDashboard, Megaphone, Menu, Package, ScanLine, Sparkles, SquareKanban, UserSearch, Users, Wallet, Mic, Handshake, FileBarChart2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Lockup } from '@/components/Brand';
import { canLeadOperations, canManageSignUps, canOpenInbox, canOpenSiteEditor, seesContactInquiries, canRecordCashOut, canRecordDeposits, canScanTickets, canUsePartnerships, canUseTalks, roleLabel } from '@/lib/roles';
import { AccountMenu } from './AccountMenu';
import { usePortal } from './PortalContext';
import { HeaderDropdowns } from './HeaderDropdowns';

type Item = { href: string; label: string; icon: typeof Bell; show?: boolean };

export function useNav() {
  const { me, doorEvents, eventsToday, pickupScanner } = usePortal();
  // L&P Associates see the scanner only on event days.
  const door = canScanTickets(me, eventsToday.length > 0) || doorEvents.length > 0;
  const groups: { title: string; items: Item[] }[] = [
    {
      title: 'Workspace',
      items: [
        { href: '/portal', label: 'Home', icon: LayoutDashboard },
        { href: '/portal/tasks', label: 'Tasks', icon: SquareKanban },
        { href: '/portal/calendar', label: 'Calendar', icon: CalendarDays },
        { href: '/portal/meetings', label: 'Meetings', icon: CalendarClock },
        { href: '/portal/news', label: 'Announcements', icon: Megaphone },
      ],
    },
    {
      title: 'Events',
      items: [
        { href: '/portal/events', label: 'Events', icon: Sparkles, show: !!me.role },
        { href: '/portal/signups', label: 'Sign-ups', icon: Package, show: !!me.role },
        { href: '/portal/door', label: 'Door check-in', icon: ScanLine, show: door },
        { href: '/portal/pickup', label: 'Pickup scanner', icon: ScanLine, show: !!pickupScanner && !canManageSignUps(me) },
      ],
    },
    {
      title: 'Team',
      items: [
        { href: '/portal/team', label: me.role === 'executive' ? 'My team' : 'Team', icon: Users },
        { href: '/portal/recruitment', label: 'Recruitment', icon: UserSearch, show: me.role !== 'associate' && !!me.role },
        { href: '/portal/talks', label: 'Talks', icon: Mic, show: canUseTalks(me) },
        { href: '/portal/partnerships', label: 'Partnerships', icon: Handshake, show: canUsePartnerships(me) },
      ],
    },
    {
      title: 'Documents',
      items: [
        { href: '/portal/files', label: 'Files', icon: FolderOpen },
        { href: '/portal/paperwork', label: 'Paperwork', icon: FileSignature, show: me.role !== 'associate' && !!me.role },
      ],
    },
    {
      title: 'Money',
      items: [{ href: '/portal/finance', label: 'Finance', icon: Wallet, show: canRecordCashOut(me) || canRecordDeposits(me) || canLeadOperations(me) }],
    },
    {
      title: 'Manage',
      items: [
        { href: '/portal/inbox', label: seesContactInquiries(me) ? 'Mail' : 'Inbox', icon: Inbox, show: canOpenInbox(me) },
        { href: '/portal/reports', label: 'Reports', icon: FileBarChart2, show: me.role === 'chairman' || me.role === 'curator' },
        { href: '/portal/site', label: 'Site text', icon: Globe, show: canOpenSiteEditor(me) },
        { href: '/portal/admin', label: 'Admin', icon: Settings2, show: me.role === 'chairman' },
      ],
    },
    // Shown only on the mobile More page; on desktop these live in the account menu.
    {
      title: 'Account',
      items: [
        { href: '/portal/profile', label: 'My profile', icon: CircleUser },
        { href: '/portal/xaccess', label: 'X Access', icon: CreditCard, show: !!me.role },
      ],
    },
  ];
  return groups.map((g) => ({ ...g, items: g.items.filter((i) => i.show !== false) })).filter((g) => g.items.length);
}

const isOn = (path: string, href: string) => {
  const current = path.replace(/\/+$/, '');
  return href === '/portal' ? current === href : current === href || current.startsWith(href + '/');
};

// The button pins the desktop menu; an unpinned menu previews at the left edge.
function MenuToggle() {
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    setClosed(root.dataset.nav === 'closed');
    const desktop = window.matchMedia('(min-width: 1024px) and (hover: hover) and (pointer: fine)');
    const hidePreview = () => { delete root.dataset.navPreview; };
    const onPointerMove = (event: PointerEvent) => {
      if (!desktop.matches || root.dataset.nav !== 'closed' || event.pointerType !== 'mouse') return;
      if (event.clientX <= 8) root.dataset.navPreview = 'open';
      else if (root.dataset.navPreview === 'open' && event.clientX > 248) hidePreview();
    };
    const onPointerLeave = hidePreview;
    const onFocusOut = () => {
      if (!document.getElementById('portal-menu')?.matches(':hover')) hidePreview();
    };
    document.addEventListener('pointermove', onPointerMove);
    document.documentElement.addEventListener('pointerleave', onPointerLeave);
    document.getElementById('portal-menu')?.addEventListener('focusout', onFocusOut);
    desktop.addEventListener('change', hidePreview);
    return () => {
      document.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('pointerleave', onPointerLeave);
      document.getElementById('portal-menu')?.removeEventListener('focusout', onFocusOut);
      desktop.removeEventListener('change', hidePreview);
      hidePreview();
    };
  }, []);
  const flip = () => {
    const next = !closed;
    delete document.documentElement.dataset.navPreview;
    if (next) document.documentElement.dataset.nav = 'closed'; else delete document.documentElement.dataset.nav;
    try { localStorage.setItem('tx-nav', next ? 'closed' : 'open'); } catch { /* private mode */ }
    setClosed(next);
  };
  return (
    <button type="button" className="tx-iconbtn hidden lg:grid" onClick={flip} aria-label={closed ? 'Open the menu' : 'Close the menu'} aria-expanded={!closed} aria-controls="portal-menu" title={closed ? 'Open the menu' : 'Close the menu'}>
      <Menu aria-hidden="true" />
    </button>
  );
}

export function PortalTopBar() {
  const { me } = usePortal();
  return (
    <header className="tx-top">
      <Link href="/portal" aria-label="Portal home" className="lg:hidden"><Lockup height={22} /></Link>
      <span className="hidden lg:flex items-center gap-s3">
        <MenuToggle />
        <Link href="/portal" aria-label="Portal home" className="tx-nav-closed-logo"><Lockup height={20} /></Link>
      </span>
      <span className="hidden xl:block tx-label">{me.role ? roleLabel[me.role] : 'Alumni'}{me.team_name ? ` · ${me.team_name}` : me.division_name ? ` · ${me.division_name}` : ''}</span>
      <div className="flex items-center gap-s1">
        <HeaderDropdowns />
        <span className="lg:hidden"><AccountMenu /></span>
      </div>
    </header>
  );
}

export function PortalSidebar() {
  const path = usePathname();
  const groups = useNav();
  return (
    <aside className="tx-sidebar" id="portal-menu" aria-label="Portal"
      onClick={(event) => {
        // A mouse click focuses the link; that focus must not pin a hover preview.
        if ((event.target as HTMLElement).closest('a')) delete document.documentElement.dataset.navPreview;
      }}>
      <Link href="/portal" className="tx-sidebar-logo px-s4 h-[60px] flex items-center border-b border-line" aria-label="Portal home" style={{ borderLeft: 0 }}>
        <Lockup height={22} />
      </Link>
      <nav className="flex-1 py-s3 grid content-start gap-s4 tx-sidebar-nav">
        {groups.filter((g) => g.title !== 'Account').map((g) => (
          <div key={g.title} className="tx-navgroup">
            <div className="tx-navgroup__title">{g.title}</div>
            {g.items.map((i) => (
              <Link key={i.href} href={i.href} className={isOn(path, i.href) ? 'is-on' : ''} aria-current={isOn(path, i.href) ? 'page' : undefined}>
                <i.icon aria-hidden="true" />{i.label}
              </Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="tx-sidebar-account"><AccountMenu placement="sidebar" /></div>
    </aside>
  );
}

// Five tabs (design system: AppChrome). Attendance, Games and Finance tabs
// join in when their Phase 2/3 screens exist; until then "More" opens
// the full menu.
export function PortalTabBar() {
  const path = usePathname();
  const { me } = usePortal();
  // Design system (AppChrome): Home · Tasks · Meetings · Calendar, then a
  // role slot. People who handle money get Finance; everyone keeps More.
  const money = me.role === 'chairman' || me.role === 'curator' || canRecordCashOut(me) || canRecordDeposits(me);
  const tabs = [
    { href: '/portal', label: 'Home', icon: LayoutDashboard },
    { href: '/portal/tasks', label: 'Tasks', icon: SquareKanban },
    { href: '/portal/meetings', label: 'Meetings', icon: CalendarClock },
    money ? { href: '/portal/finance', label: 'Finance', icon: Wallet } : { href: '/portal/calendar', label: 'Calendar', icon: CalendarDays },
    { href: '/portal/more', label: 'More', icon: Menu },
  ];
  const moreOn = !tabs.slice(0, 4).some((t) => isOn(path, t.href));
  return (
    <nav className="tx-tabbar" aria-label="Portal">
      {tabs.map((t) => {
        const on = t.href === '/portal/more' ? moreOn : isOn(path, t.href);
        return (
          <Link key={t.href} href={t.href} className={on ? 'is-on' : ''} aria-current={on ? 'page' : undefined}>
            <t.icon aria-hidden="true" />{t.label}
          </Link>
        );
      })}
    </nav>
  );
}
