import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Copy, FilePlus2, FileText, Pencil, Trash2 } from 'lucide-react';
import { Alert, Button, EmptyState, PageHeader, Spinner } from '../ui';
import { formatDate } from '../lib/format';
import { createWriteDoc, deleteWriteDoc, duplicateWriteDoc, findWriteDocByPdf, listWriteDocs, renameWriteDoc } from '../write/store';

export default function WriteHome() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [docs, setDocs] = useState(null);
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState(null); // { id, title }

  const refresh = useCallback(async () => { try { setDocs(await listWriteDocs()); } catch (e) { setError(e.message); setDocs([]); } }, []);
  useEffect(() => { refresh(); }, [refresh]);

  // /write?pdf=<library id> (the "Edit text" button in the Library) opens the document that PDF came from
  useEffect(() => {
    const pdf = params.get('pdf');
    if (!pdf) return;
    findWriteDocByPdf(pdf).then((d) => { if (d) nav(`/write/${d.id}`, { replace: true }); else setError('No editable document is linked to that PDF. It may have been created before documents were saved, or deleted.'); }).catch((e) => setError(e.message));
  }, [params, nav]);

  const act = (fn) => async (...a) => { try { setError(''); await fn(...a); await refresh(); } catch (e) { setError(e.message); } };
  const create = async () => { try { nav(`/write/${(await createWriteDoc()).id}`); } catch (e) { setError(e.message); } };
  const rename = act(async () => { await renameWriteDoc(renaming.id, renaming.title); setRenaming(null); });
  const copy = act((id) => duplicateWriteDoc(id));
  const remove = act(async (d) => { if (window.confirm(`Delete “${d.title}”? This cannot be undone. A PDF you already saved to the Library is kept.`)) await deleteWriteDoc(d.id); });

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Write documents" description="Create a document from a blank page, format it like a word processor, and export it as a PDF. Everything is stored in this browser."
        actions={<Button variant="primary" onClick={create}><FilePlus2 size={16} /> Create New Document</Button>} />
      {error && <Alert>{error}</Alert>}
      {docs === null && <Spinner />}
      {docs?.length === 0 && <EmptyState title="No documents yet">Click “Create New Document” to start with a blank page.</EmptyState>}
      {docs?.length > 0 && (
        <ul className="divide-y divide-line overflow-hidden rounded-ui border border-line bg-surface">
          {docs.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 p-3">
              <FileText size={20} className="shrink-0 text-muted" aria-hidden />
              <div className="min-w-0 flex-1">
                {renaming?.id === d.id ? (
                  <form onSubmit={(e) => { e.preventDefault(); rename(); }} className="flex gap-2">
                    <input autoFocus aria-label="Document name" className="w-full rounded-ui border border-line bg-surface px-2 py-1 text-sm" value={renaming.title} maxLength={120} onChange={(e) => setRenaming({ id: d.id, title: e.target.value })} onKeyDown={(e) => { if (e.key === 'Escape') setRenaming(null); }} />
                    <Button size="sm" variant="primary" type="submit">Save</Button><Button size="sm" onClick={() => setRenaming(null)}>Cancel</Button>
                  </form>
                ) : (<>
                  <Link to={`/write/${d.id}`} className="block truncate font-medium hover:underline">{d.title}</Link>
                  <p className="text-xs text-muted">Last modified {formatDate(d.updatedAt)} · {d.words || 0} {d.words === 1 ? 'word' : 'words'}</p>
                </>)}
              </div>
              {renaming?.id !== d.id && (
                <div className="flex gap-1">
                  <Link to={`/write/${d.id}`}><Button size="sm">Open</Button></Link>
                  <Button size="icon" variant="ghost" aria-label={`Rename ${d.title}`} onClick={() => setRenaming({ id: d.id, title: d.title })}><Pencil size={16} /></Button>
                  <Button size="icon" variant="ghost" aria-label={`Duplicate ${d.title}`} onClick={() => copy(d.id)}><Copy size={16} /></Button>
                  <Button size="icon" variant="ghost" aria-label={`Delete ${d.title}`} onClick={() => remove(d)}><Trash2 size={16} /></Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
