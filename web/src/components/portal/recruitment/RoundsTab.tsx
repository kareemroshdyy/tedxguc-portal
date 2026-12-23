'use client';
// Recruitment rounds (FR-4.1): the Chairman opens and closes them.
import { Copy, Download, Pencil, Plus, QrCode, RefreshCw, Trash2 } from 'lucide-react';
import QRCode from 'qrcode';
import { useCallback, useEffect, useState } from 'react';
import { useToast } from '@/components/Toast';
import { Button, Chip, EmptyState, Modal, Segmented, Skeleton, TextInput } from '@/components/ui';
import { recruitmentApi } from '@/lib/api/phase2b';
import { BASE_PATH } from '@/lib/env';
import { fmtDate, fromLocalInput, toLocalInput } from '@/lib/format';
import type { Cycle, CycleKind } from '@/lib/types';

const state = (c: Cycle) => {
  const now = Date.now();
  if (now < new Date(c.opens_at).getTime()) return <Chip kind="soft">Opens {fmtDate(c.opens_at)}</Chip>;
  if (now > new Date(c.closes_at).getTime()) return <Chip kind="void">Closed</Chip>;
  return <Chip kind="ok">Open</Chip>;
};

export function RoundsTab() {
  const toast = useToast();
  const [deleting, setDeleting] = useState<Cycle | null>(null);
  const [removing, setRemoving] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [cycles, setCycles] = useState<Cycle[] | null>(null);
  const [editing, setEditing] = useState<Cycle | 'new' | null>(null);
  const load = useCallback(() => recruitmentApi.listCycles().then(setCycles).catch(() => setCycles([])), []);
  useEffect(() => { load(); }, [load]);
  const remove = async () => {
    if (!deleting || removing) return;
    setRemoving(true); setDeleteError(null);
    try {
      await recruitmentApi.deleteCycle(deleting.id);
      setCycles(rows => rows?.filter(c => c.id !== deleting.id) ?? null);
      setDeleting(null); toast('ok', 'Round deleted.');
    } catch (e) { setDeleteError(e instanceof Error ? e.message : 'Could not delete this round. Please try again.'); }
    finally { setRemoving(false); }
  };
  // The join page only opens from this link (or its QR code); it isn't in the site menu.
  const joinQr = (c: Cycle) => setQrFor(c);
  const [qrFor, setQrFor] = useState<Cycle | null>(null);
  return (
    <div className="grid gap-s4">
      <Button className="justify-self-start" onClick={() => setEditing('new')}><Plus aria-hidden="true" />New round</Button>
      {cycles === null ? <Skeleton kind="rows" n={3} /> : cycles.length === 0 ? <EmptyState title="No rounds yet." /> : (
        <ul className="grid gap-s2">
          {cycles.map((c) => (
            <li key={c.id} className="tx-card grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_auto] gap-s3 items-center" style={{ padding: '12px 16px' }}>
              <span className="grid grid-cols-1 min-w-0">
                <span className="font-semibold truncate">{c.name}</span>
                <span className="text-caption text-ink-3">{c.kind === 'board' ? 'Board' : 'Associates'} · {fmtDate(c.opens_at)} – {fmtDate(c.closes_at)}{c.rejections_released_at ? ' · rejections sent' : ''}</span>
              </span>
              <span className="flex flex-wrap items-center gap-s2">{state(c)}{c.kind === 'associates' && <Button small variant="secondary" onClick={() => joinQr(c)}><QrCode size={16} aria-hidden="true" />Join link + QR</Button>}<button className="tx-iconbtn" aria-label={`Edit ${c.name}`} onClick={() => setEditing(c)}><Pencil size={18} /></button><Button small variant="danger" aria-label={'Delete ' + c.name} onClick={() => { setDeleteError(null); setDeleting(c); }}><Trash2 size={16} aria-hidden="true" />Delete</Button></span>
            </li>
          ))}
        </ul>
      )}
      {qrFor && <JoinLink cycle={qrFor} onClose={() => setQrFor(null)} />}
      {deleting && <Modal open title={'Delete ' + deleting.name + '?'} onClose={() => { if (!removing) setDeleting(null); }} actions={<><Button variant="secondary" disabled={removing} onClick={() => setDeleting(null)}>Keep round</Button><Button variant="danger" loading={removing} onClick={remove}>Delete round</Button></>}>
        <p>This permanently deletes the round and ALL its applicants, answers, interview scores, referrals, board plans, roles and interview availability. This cannot be undone. Existing member accounts are kept.</p>
        {deleteError && <p className="text-bad mt-s3" role="alert">{deleteError}</p>}
      </Modal>}
      {editing && <RoundModal cycle={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}

function RoundModal({ cycle, onClose, onSaved }: { cycle: Cycle | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(cycle?.name ?? '');
  const [kind, setKind] = useState<CycleKind>(cycle?.kind ?? 'associates');
  const [opens, setOpens] = useState(cycle ? toLocalInput(cycle.opens_at) : '');
  const [closes, setCloses] = useState(cycle ? toLocalInput(cycle.closes_at) : '');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!name.trim() || !opens || !closes || closes <= opens) { toast('bad', 'Add a name, and a close date after the open date.'); return; }
    setBusy(true);
    try { await recruitmentApi.saveCycle({ id: cycle?.id, name: name.trim(), kind, opens_at: fromLocalInput(opens), closes_at: fromLocalInput(closes) }); toast('ok', 'Round saved.'); onSaved(); }
    catch (e) { toast('bad', 'That didn’t save.', (e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} title={cycle ? `Edit ${cycle.name}` : 'New recruitment round'}
      actions={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button onClick={save} loading={busy}>Save</Button></>}>
      <div className="grid gap-s4">
        <TextInput label="Name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Associates · Fall 2027" />
        <div className="grid gap-s4 sm:grid-cols-2">
          <TextInput label="Opens" type="datetime-local" value={opens} onChange={(e) => setOpens(e.target.value)} />
          <TextInput label="Closes" type="datetime-local" value={closes} onChange={(e) => setCloses(e.target.value)} />
        </div>
        <p className="text-caption text-ink-3">After opening, Curators add their teams’ roles and questions in “Roles”.</p>
      </div>
    </Modal>
  );
}

// The round's join link and QR. Generating a new one stops the old link and QR.
function JoinLink({ cycle, onClose }: { cycle: Cycle; onClose: () => void }) {
  const toast = useToast();
  const [code, setCode] = useState<string | null | undefined>(undefined);
  const [png, setPng] = useState('');
  const [busy, setBusy] = useState(false);
  const url = code ? `${location.origin}${BASE_PATH}/join/?r=${code}` : '';
  useEffect(() => { recruitmentApi.getJoinCode(cycle.id).then(setCode).catch(() => setCode(null)); }, [cycle.id]);
  useEffect(() => { if (url) QRCode.toDataURL(url, { margin: 2, width: 1024, errorCorrectionLevel: 'M' }).then(setPng); else setPng(''); }, [url]);
  const generate = async () => {
    if (code && !confirm('Generate a new link? The current link and QR stop working right away.')) return;
    setBusy(true);
    try { setCode(await recruitmentApi.rotateJoinCode(cycle.id)); toast('ok', 'New join link ready.', code ? 'The old link and QR no longer open the form.' : undefined); }
    catch (e) { toast('bad', 'Couldn’t generate a link.', (e as Error).message); }
    finally { setBusy(false); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(url); toast('ok', 'Link copied.'); } catch { toast('bad', 'Couldn’t copy.'); } };
  const download = () => { const a = document.createElement('a'); a.href = png; a.download = `TEDxGUC join QR - ${cycle.name}.png`; a.click(); };
  return (
    <Modal open title={`Join link · ${cycle.name}`} onClose={onClose}
      actions={<><Button variant="secondary" onClick={onClose}>Close</Button><Button loading={busy} onClick={generate}><RefreshCw size={16} aria-hidden="true" />{code ? 'Generate new link' : 'Generate link'}</Button></>}>
      {code === undefined ? <Skeleton h={200} /> : code ? (
        <div className="grid gap-s3 justify-items-center">
          {png && <img src={png} alt={`Join QR for ${cycle.name}`} className="w-[240px] h-[240px] bg-white p-s2" />}
          <p className="text-body-sm [overflow-wrap:anywhere] text-center">{url}</p>
          <div className="flex flex-wrap gap-s2 justify-center"><Button small variant="secondary" onClick={copy}><Copy size={16} aria-hidden="true" />Copy link</Button><Button small variant="secondary" onClick={download}><Download size={16} aria-hidden="true" />Download QR</Button></div>
          <p className="caption text-ink-3 text-center">Generating a new link stops this one and its QR.</p>
        </div>
      ) : <p className="text-body-sm">No link yet. Generate one to get the link and QR. Links shared before today keep working until you generate one.</p>}
    </Modal>
  );
}
