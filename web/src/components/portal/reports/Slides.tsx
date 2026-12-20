'use client';
// The semester report as 16:9 slides, in the style of the Winter 2026 report:
// black and light-grey slides, big red titles, the TEDxGUC lockup. Every size is
// in cqw (a percentage of the slide's width), so a slide looks the same in the
// small preview, full screen and the PDF.
import { BASE_PATH } from '@/lib/env';
import type { ReportStats, TeamStat } from '@/lib/api/reports';

export type C = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const RED = '#EB0028';
const PALETTE = ['#EB0028', '#ff6b7f', '#9b001b', '#3d3d3d', '#8c8c8c', '#ffb3be', '#5c0011', '#b5b5b5'];
const egp = (n: number) => `${Math.round(n).toLocaleString('en-US')} EGP`;
const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1e3 ? `${Math.round(n / 1e3)}K` : String(Math.round(n)));
const num = (n: number | null | undefined) => (n ?? 0).toLocaleString('en-US');
const lines = (s?: string) => (s ?? '').split('\n').map((x) => x.trim()).filter(Boolean);
const logo = (dark: boolean) => `${BASE_PATH}/brand/tedxguc-lockup-${dark ? 'white' : 'black'}.png`;

export const DIVISIONS: [string, string][] = [['org_development', 'Organizational Development'], ['talks', 'Talks'], ['marketing', 'Marketing & Coordination'], ['operations', 'Operations']];

function Slide({ dark = true, n, children, className = '' }: { dark?: boolean; n?: number; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rs ${dark ? 'rs--dark' : 'rs--light'} ${className}`}>
      {children}
      {n ? <span className="rs-n">{n}</span> : null}
    </section>
  );
}

function Divider({ title, n }: { title: string; n: number }) {
  return <Slide n={n}><img className="rs-logo" src={logo(true)} alt="TEDxGUC" /><h2 className="rs-divider">{title}</h2></Slide>;
}

function Photo({ src, className = '' }: { src?: string; className?: string }) {
  return src ? <img className={`rs-photo ${className}`} src={src} alt="" /> : <div className={`rs-photo rs-photo--empty ${className}`}>Photo</div>;
}

// ---- charts (plain SVG, no library) ------------------------------------------------
export function Pie({ data, title }: { data: { label: string; value: number }[]; title?: string }) {
  const items = data.filter((d) => d.value > 0);
  const total = items.reduce((s, d) => s + d.value, 0);
  let a = -Math.PI / 2;
  const arcs = items.map((d, i) => {
    const t = (d.value / total) * Math.PI * 2;
    const [x1, y1, x2, y2] = [Math.cos(a), Math.sin(a), Math.cos(a + t), Math.sin(a + t)];
    const path = items.length === 1 ? 'M0,-1 A1,1 0 1,1 -0.001,-1 Z' : `M0,0 L${x1},${y1} A1,1 0 ${t > Math.PI ? 1 : 0},1 ${x2},${y2} Z`;
    a += t; return <path key={d.label} d={path} fill={PALETTE[i % PALETTE.length]} stroke="#000" strokeWidth={0.012} />;
  });
  return (
    <figure className="rs-chart">
      {title && <figcaption>{title}</figcaption>}
      <div className="rs-pie">
        <svg viewBox="-1.05 -1.05 2.1 2.1">{total ? arcs : <circle r={1} fill="#333" />}<circle r={0.55} fill="currentColor" className="rs-pie__hole" /></svg>
        <ul>{items.map((d, i) => <li key={d.label}><i style={{ background: PALETTE[i % PALETTE.length] }} />{d.label}<b>{num(d.value)}{total ? ` · ${Math.round((100 * d.value) / total)}%` : ''}</b></li>)}</ul>
      </div>
    </figure>
  );
}

export function Bars({ data, title, unit = '' }: { data: { label: string; value: number; sub?: string }[]; title?: string; unit?: string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <figure className="rs-chart">
      {title && <figcaption>{title}</figcaption>}
      <div className="rs-bars">
        {data.map((d, i) => (
          <div key={d.label} className="rs-bar">
            <span className="rs-bar__label">{d.label}</span>
            <span className="rs-bar__track"><span style={{ width: `${(100 * d.value) / max}%`, background: i === 0 ? RED : undefined }} /></span>
            <b>{num(d.value)}{unit}{d.sub ? <small> {d.sub}</small> : null}</b>
          </div>
        ))}
      </div>
    </figure>
  );
}

function Kpis({ items }: { items: [string, string | number][] }) {
  return <div className="rs-kpis">{items.map(([k, v]) => <div key={k}><b>{typeof v === 'number' ? num(v) : v}</b><span>{k}</span></div>)}</div>;
}

// ---- the deck ----------------------------------------------------------------------
export function ReportSlides({ title, period, c, s }: { title: string; period: string; c: C; s: ReportStats }) {
  const out: React.ReactNode[] = [];
  let n = 0; const next = () => ++n;
  const m = s.meetings;
  const cover = c.cover ?? {};

  // Cover
  out.push(
    <Slide key="cover" className="rs-cover">
      <div className="rs-rings" aria-hidden="true" />
      <div className="rs-cover__faces">{s.board.filter((b) => b.photo).slice(0, 14).map((b, i) => <img key={i} src={b.photo!} alt="" style={{ ['--i' as string]: i, ['--k' as string]: Math.min(14, s.board.filter((x) => x.photo).length) }} />)}</div>
      <div className="rs-cover__text">
        {cover.badge && <b className="rs-cover__badge">{cover.badge}</b>}
        <h1>{cover.title || 'Semester Report'}</h1>
        <p>{cover.season || title} · {period}</p>
        <img src={logo(true)} alt="TEDxGUC" />
      </div>
    </Slide>,
  );

  // Mission & vision
  if (c.mission?.mission || c.mission?.vision) {
    out.push(<Divider key="d-mission" title="Mission & Vision" n={next()} />);
    out.push(
      <Slide key="mission" n={next()} className="rs-split">
        <div className="rs-split__media"><Photo src={c.mission.photos?.[0]} /><Photo src={c.mission.photos?.[1]} /></div>
        <div className="rs-split__text"><img className="rs-logo" src={logo(true)} alt="" />
          <h3>Mission</h3><p>{c.mission.mission}</p><h3>Vision</h3><p>{c.mission.vision}</p></div>
      </Slide>,
    );
  }

  // Semester in numbers
  out.push(<Divider key="d-numbers" title="The Semester in Numbers" n={next()} />);
  out.push(
    <Slide key="numbers" n={next()} dark={false}>
      <h2 className="rs-title">At a glance</h2>
      <Kpis items={[['Meetings', m.total], ['Events', s.events.length], ['Applications', s.recruitment.applications], ['New associates', s.recruitment.accepted], ['Orientation attendees', s.orientation], ['X Access partners', s.xaccess.partners]]} />
      <div className="rs-grid2">
        <Pie title="Meetings by type" data={[{ label: 'Board', value: m.board }, { label: 'Division', value: m.division }, { label: 'Team', value: m.team }, { label: 'General', value: m.general }, { label: 'Workshops & sessions', value: m.workshops }]} />
        <Bars title="Recruitment funnel" data={[{ label: 'Applied', value: s.recruitment.applications }, { label: 'Interviewed', value: s.recruitment.interviews }, { label: 'Accepted', value: s.recruitment.accepted }]} />
      </div>
    </Slide>,
  );

  // Phases (governance)
  const phases: C[] = c.phases?.items ?? [];
  if (phases.length) {
    out.push(<Divider key="d-phases" title="Board Meetings & Governance" n={next()} />);
    phases.forEach((p, i) => out.push(
      <Slide key={`phase-${i}`} n={next()} className="rs-phase">
        <div className="rs-phase__side"><h2>{p.title || `Phase ${i + 1}`}</h2><Photo src={p.photos?.[0]} /><Photo src={p.photos?.[1]} /></div>
        <div className="rs-phase__body">
          {p.heading && <h3>{p.heading}</h3>}
          {p.summary && <p>{p.summary}</p>}
          {lines(p.focus).length > 0 && <ul>{lines(p.focus).map((x) => <li key={x}>{x}</li>)}</ul>}
          {lines(p.activities).length > 0 && <><h4>Events & Activities</h4><ul>{lines(p.activities).map((x) => <li key={x}>{x}</li>)}</ul></>}
          {lines(p.governance).length > 0 && <><h4>Governance & Meetings</h4><ul>{lines(p.governance).map((x) => <li key={x}>{x}</li>)}</ul></>}
        </div>
      </Slide>,
    ));
  }

  // Board
  if (s.board.length) {
    out.push(
      <Slide key="board" n={next()} className="rs-board">
        <img className="rs-logo rs-logo--left" src={logo(true)} alt="" />
        <h2 className="rs-board__title">Meet the<br /><span>Board</span></h2>
        <div className="rs-board__grid">{s.board.map((b, i) => (
          <div key={i} className={`rs-person rs-person--${b.role}`}>
            {b.photo ? <img src={b.photo} alt="" /> : <span className="rs-person__ph">{b.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>}
            <b>{b.name}</b><small>{b.role === 'chairman' ? 'Chairman' : b.role === 'curator' ? `${b.division ?? ''} Curator` : `${b.team ?? ''} Executive`}</small>
          </div>))}</div>
      </Slide>,
    );
  }

  // Team overviews, one slide per division
  out.push(<Divider key="d-teams" title="Our Teams" n={next()} />);
  out.push(
    <Slide key="teams-all" n={next()} dark={false}>
      <h2 className="rs-title">Work across the teams</h2>
      <div className="rs-grid2">
        <Bars title="Tasks completed" data={[...s.teams].sort((a, b) => b.tasks_done - a.tasks_done).map((t) => ({ label: t.name, value: t.tasks_done }))} />
        <Bars title="Meeting attendance" unit="%" data={[...s.teams].sort((a, b) => (b.attendance ?? 0) - (a.attendance ?? 0)).map((t) => ({ label: t.name, value: t.attendance ?? 0 }))} />
      </div>
    </Slide>,
  );
  for (const [kind, label] of DIVISIONS) {
    const teams = s.teams.filter((t) => t.division_kind === kind);
    if (!teams.length) continue;
    const sec = c[`team_${kind}`] ?? {};
    out.push(
      <Slide key={`team-${kind}`} n={next()} className="rs-division">
        <div className="rs-division__head"><h2>{label}</h2>{sec.summary && <p>{sec.summary}</p>}</div>
        <div className="rs-division__teams">{teams.map((t: TeamStat) => (
          <article key={t.id}>
            <h3>{t.name}</h3>
            <Kpis items={[['Tasks done', t.tasks_done], ['Meetings', t.meetings], ['Attendance', t.attendance == null ? '–' : `${t.attendance}%`], ['Members', t.members]]} />
            {lines(sec[t.id]).length > 0 && <ul>{lines(sec[t.id]).map((x) => <li key={x}>{x}</li>)}</ul>}
          </article>))}
        </div>
        <Pie title="Spending by team" data={teams.map((t) => ({ label: t.name, value: t.spent }))} />
      </Slide>,
    );
  }

  // Events
  const events: C[] = c.events?.items ?? [];
  if (events.length) {
    out.push(<Divider key="d-events" title="Our Events" n={next()} />);
    out.push(
      <Slide key="events-chart" n={next()} dark={false}>
        <h2 className="rs-title">Events this semester</h2>
        <div className="rs-grid2">
          <Bars title="Attendees" data={events.map((e) => ({ label: e.title, value: Number(e.attendees) || 0 }))} />
          <Pie title="Money spent" data={events.map((e) => ({ label: e.title, value: Number(e.spent) || 0 }))} />
        </div>
      </Slide>,
    );
    events.forEach((e, i) => out.push(
      <Slide key={`event-${i}`} n={next()} className="rs-event">
        <Photo src={e.photo} className="rs-event__photo" />
        <div className="rs-event__body">
          <p className="rs-kicker">{[e.date, e.venue].filter(Boolean).join(' · ')}</p>
          <h2>{e.title}</h2>
          {e.notes && <p>{e.notes}</p>}
          <Kpis items={[['Attendees', Number(e.attendees) || 0], ['Spent (EGP)', short(Number(e.spent) || 0)], ['Speakers', Number(e.speakers) || 0], ['Sponsors', lines(e.sponsors).length]]} />
          {lines(e.activations).length > 0 && <><h4>Activations</h4><ul>{lines(e.activations).map((x) => <li key={x}>{x}</li>)}</ul></>}
          {lines(e.sponsors).length > 0 && <><h4>Sponsors</h4><p className="rs-tags">{lines(e.sponsors).map((x) => <span key={x}>{x}</span>)}</p></>}
        </div>
      </Slide>,
    ));
  }

  // Achievements
  const ach = lines(c.achievements?.items);
  if (ach.length) {
    out.push(<Divider key="d-ach" title="Achievements & Impact" n={next()} />);
    out.push(
      <Slide key="ach" n={next()} dark={false} className="rs-ach">
        <div><h2 className="rs-title">Key achievements<br /><small>(Semester highlights)</small></h2>
          <ol>{ach.map((x, i) => <li key={x}><b>{String(i + 1).padStart(2, '0')}</b>{x}</li>)}</ol></div>
        <Photo src={c.achievements?.photo} className="rs-ach__photo" />
      </Slide>,
    );
  }

  // Social media
  const social: C[] = (c.social?.platforms ?? []).filter((p: C) => p.name);
  if (social.length) {
    out.push(
      <Slide key="social" n={next()} className="rs-social">
        <h2 className="rs-title rs-title--onDark">Social Media</h2>
        <div className="rs-grid2">
          <div>{social.map((p) => (
            <div key={p.name} className="rs-platform"><h3>{p.name}</h3>
              <Kpis items={[['Views', Number(p.views) || 0], ['Followers', Number(p.followers) || 0], ['New followers', Number(p.new_followers) || 0]]} />
              {Number(p.last_views) > 0 && <p className="rs-delta">{Math.round((100 * (Number(p.views) - Number(p.last_views))) / Number(p.last_views))}% views vs last year ({num(Number(p.last_views))})</p>}
            </div>))}
            {c.social?.notes && <p>{c.social.notes}</p>}
          </div>
          {social.some((p) => Number(p.last_views) > 0)
            ? <Bars title="Views: this year vs last year" data={social.flatMap((p) => [{ label: `${p.name} now`, value: Number(p.views) || 0 }, { label: `${p.name} last year`, value: Number(p.last_views) || 0 }])} />
            : <Photo src={c.social?.photo} />}
        </div>
      </Slide>,
    );
  }

  // Media collage
  const photos: string[] = (c.media?.photos ?? []).filter(Boolean);
  if (photos.length) out.push(
    <Slide key="media" n={next()} dark={false} className="rs-media">
      <h2 className="rs-title">Our Media<br /><small>({c.media?.caption || 'Event highlights'})</small></h2>
      <div className="rs-collage">{photos.slice(0, 8).map((p, i) => <img key={i} src={p} alt="" style={{ ['--r' as string]: `${[-3, 2, -1, 3, -2, 1, -3, 2][i]}deg` }} />)}</div>
    </Slide>,
  );

  // Website
  out.push(
    <Slide key="website" n={next()} className="rs-web">
      <div>
        <h2 className="rs-title">Our<br />Website</h2>
        <h3>tedxguc.org</h3>
        {lines(c.website?.text).length ? <ul>{lines(c.website.text).map((x) => <li key={x}>{x}</li>)}</ul>
          : <ul><li>All TEDxGUC events, with their talks</li><li>About, Board and Join the team pages</li><li>Member portal for tasks, money, events, meetings and recruitment</li></ul>}
        <p className="rs-red">{s.website.first_year ? `${new Date().getFullYear() - s.website.first_year} years · ` : ''}{s.website.events} events · {s.website.talks} talks</p>
      </div>
      <Photo src={c.website?.photo} className="rs-web__shot" />
    </Slide>,
  );

  // Partners
  const sponsors: C[] = (c.partners?.items ?? []).filter((p: C) => p.name);
  if (sponsors.length) {
    const total = sponsors.reduce((t, p) => t + (Number(p.amount) || 0), 0);
    out.push(<Divider key="d-partners" title="Partners & Collaborations" n={next()} />);
    out.push(
      <Slide key="partners" n={next()} dark={false} className="rs-partners">
        <div>
          <h2 className="rs-title">Partners &amp;<br />Collaborations</h2>
          <h4>{c.partners?.heading || 'Main event sponsors'}</h4>
          <ul>{sponsors.map((p) => <li key={p.name}>{p.name}{Number(p.amount) ? ` – ${egp(Number(p.amount))}` : ''}</li>)}</ul>
          {c.partners?.note && <p className="rs-note">{c.partners.note}</p>}
        </div>
        <div className="rs-partners__side">
          <Pie title="Sponsor deals" data={sponsors.filter((p) => Number(p.amount) > 0).map((p) => ({ label: p.name, value: Number(p.amount) }))} />
          <p><b>Total sponsors: {sponsors.length}</b><br />Disclosed deals: {egp(total)}{Number(c.partners?.event_cost) ? <><br />Main event cost: {egp(Number(c.partners.event_cost))}{Number(c.partners?.last_cost) ? ` (vs ${egp(Number(c.partners.last_cost))} last year)` : ''}</> : null}</p>
        </div>
      </Slide>,
    );
  }

  // X Access
  out.push(
    <Slide key="xaccess" n={next()} dark={false} className="rs-xa">
      <div>
        <h2 className="rs-title">X Access</h2>
        <h3>A loyalty card for every TEDxGUC member</h3>
        <p>{c.xaccess?.text || `Backed by ${s.xaccess.partners}+ sponsors, the card gives members perks across partner brands and gives our sponsors steady exposure to the TEDxGUC community.`}</p>
        <h4>Partners include:</h4>
        <ul>{s.xaccess.names.slice(0, 6).map((x) => <li key={x}>{x}</li>)}{s.xaccess.partners > 6 && <li>and {s.xaccess.partners - 6}+ more</li>}</ul>
      </div>
      <div className="rs-xa__card"><img src={`${BASE_PATH}/brand/x-access-card-front.png`} alt="X Access card" /><b>{c.xaccess?.count || `${s.xaccess.partners}+`} sponsors</b></div>
    </Slide>,
  );

  // Milestones
  const ms: C[] = (c.milestones?.items ?? []).filter((x: C) => x.title);
  if (ms.length) {
    out.push(<Divider key="d-ms" title="Semester Overview" n={next()} />);
    out.push(
      <Slide key="ms" n={next()} className="rs-ms">
        <h2 className="rs-ms__side">Key season<br />milestones</h2>
        <ol>{ms.slice(0, 5).map((x, i) => <li key={i}><span>{String(i + 1).padStart(2, '0')}</span><Photo src={x.photo} /><p><b>{x.title} – </b>{x.text}</p></li>)}</ol>
      </Slide>,
    );
  }

  out.push(<Slide key="thanks" n={next()} className="rs-thanks"><h2>Thank you!</h2><img src={logo(true)} alt="TEDxGUC" /></Slide>);
  return <>{out}</>;
}
