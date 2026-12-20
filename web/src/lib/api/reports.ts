// Semester reports (Chairman + Curators): slides filled from the portal and by hand.
import { DEMO } from '../env';
import { db } from '../supabase';
import { toApiError } from './errors';

export type ReportRow = { id: string; title: string; period_from: string; period_to: string; content: Record<string, unknown>; updated_at: string; updated_by: string | null };
export type TeamStat = { id: string; name: string; division: string; division_kind: string; tasks_done: number; tasks_open: number; meetings: number; attendance: number | null; spent: number; members: number; applications: number; accepted: number };
export type EventStat = { id: string; title: string; date: string; venue: string | null; registered: number; checked_in: number; spent: number; speakers: number };
export type ReportStats = {
  meetings: { board: number; division: number; team: number; general: number; workshops: number; total: number };
  events: EventStat[];
  sponsorships: { name: string; amount: number }[];
  recruitment: { applications: number; interviews: number; accepted: number };
  orientation: number;
  xaccess: { partners: number; names: string[] };
  website: { events: number; talks: number; first_year: number | null };
  teams: TeamStat[];
  board: { name: string; photo: string | null; role: string; team: string | null; division: string | null }[];
};

export interface ReportsApi {
  list(): Promise<ReportRow[]>;
  create(title: string, from: string, to: string): Promise<string>;
  rename(id: string, title: string, from: string, to: string): Promise<void>;
  remove(id: string): Promise<void>;
  saveSection(id: string, key: string, value: unknown): Promise<void>;
  stats(from: string, to: string): Promise<ReportStats>;
}

async function run<T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw toApiError(error);
  return data as T;
}

const live: ReportsApi = {
  async list() { return run(db().from('reports').select('id, title, period_from, period_to, content, updated_at, updated_by').order('period_to', { ascending: false })); },
  async create(title, from, to) { return (await run<{ id: string }>(db().from('reports').insert({ title, period_from: from, period_to: to }).select('id').single())).id; },
  async rename(id, title, from, to) { await run(db().from('reports').update({ title, period_from: from, period_to: to }).eq('id', id)); },
  async remove(id) { await run(db().from('reports').delete().eq('id', id)); },
  async saveSection(id, key, value) { await run(db().rpc('save_report_section', { p_report_id: id, p_key: key, p_value: value })); },
  async stats(from, to) { return run(db().rpc('report_stats', { p_from: from, p_to: to })); },
};

// ---------------------------------------------------------------- demo
let mem: ReportRow[] = [];
const teamsDemo: [string, string, string][] = [
  ['Associates\' Experience', 'Organizational Development', 'org_development'], ['Associates\' Development', 'Organizational Development', 'org_development'],
  ['Coaching', 'Talks', 'talks'], ['Research and Production', 'Talks', 'talks'],
  ['Campaigns and Copyrights', 'Marketing & Coordination', 'marketing'], ['Media and Design', 'Marketing & Coordination', 'marketing'],
  ['Logistics and Planning', 'Operations', 'operations'], ['Partnerships', 'Operations', 'operations'],
];
const demo: ReportsApi = {
  async list() { return mem; },
  async create(title, from, to) { const id = `r-${Date.now()}`; mem = [{ id, title, period_from: from, period_to: to, content: {}, updated_at: new Date().toISOString(), updated_by: null }, ...mem]; return id; },
  async rename(id, title, from, to) { const r = mem.find((x) => x.id === id); if (r) Object.assign(r, { title, period_from: from, period_to: to }); },
  async remove(id) { mem = mem.filter((x) => x.id !== id); },
  async saveSection(id, key, value) { const r = mem.find((x) => x.id === id); if (r) { r.content = { ...r.content, [key]: value }; r.updated_at = new Date().toISOString(); } },
  async stats() {
    return {
      meetings: { board: 11, division: 12, team: 18, general: 3, workshops: 34, total: 78 },
      events: [
        { id: 'e1', title: 'Loose Ends', date: '2026-11-08T15:00:00Z', venue: 'GUC Main Stage', registered: 1150, checked_in: 940, spent: 288000, speakers: 8 },
        { id: 'e2', title: 'TED Tuesday #1', date: '2026-10-13T12:00:00Z', venue: 'H18', registered: 140, checked_in: 112, spent: 4500, speakers: 0 },
        { id: 'e3', title: 'Orientation Day', date: '2026-12-12T09:00:00Z', venue: 'H21', registered: 598, checked_in: 510, spent: 6200, speakers: 0 },
      ],
      sponsorships: [{ name: 'Soueast', amount: 285000 }, { name: 'Dermecy Labs', amount: 60000 }, { name: 'Linlins Kufe', amount: 60000 }, { name: 'BTech', amount: 50000 }, { name: 'MYVI', amount: 39900 }],
      recruitment: { applications: 612, interviews: 471, accepted: 140 },
      orientation: 598,
      xaccess: { partners: 62, names: ['What The Crust', 'Crispy Hen', 'Kippis', 'Mulliri', 'Garnell', 'Orglam'] },
      website: { events: 14, talks: 84, first_year: 2013 },
      teams: teamsDemo.map(([name, division, kind], i) => ({ id: `t${i}`, name, division, division_kind: kind, tasks_done: [24, 31, 18, 27, 42, 55, 38, 21][i], tasks_open: [3, 5, 2, 4, 6, 8, 5, 3][i],
        meetings: [6, 7, 9, 8, 10, 11, 12, 7][i], attendance: [91, 86, 94, 88, 83, 79, 90, 85][i], spent: [3000, 5200, 1800, 2400, 15600, 22800, 198000, 4100][i], members: [14, 16, 12, 13, 18, 22, 25, 11][i],
        applications: [52, 61, 70, 58, 96, 120, 88, 67][i], accepted: [14, 16, 12, 13, 20, 24, 26, 15][i] })),
      board: [{ name: 'Nour Hassan', photo: null, role: 'chairman', team: null, division: null }, { name: 'Hamza El-Sayed', photo: null, role: 'curator', team: null, division: 'Operations' }, { name: 'Youssef Adel', photo: null, role: 'curator', team: null, division: 'Marketing & Coordination' }, { name: 'Nada Sherif', photo: null, role: 'executive', team: 'Media and Design', division: 'Marketing & Coordination' }],
    };
  },
};

export const reportsApi: ReportsApi = DEMO ? demo : live;
