// Document storage for the Write editor. Uses the existing "prefs" object store (no schema change):
//   wmeta:<id>  small record shown in the document list
//   wdoc:<id>   { json, settings } the structured document (source of truth)
import { tx, req } from '../services/storage/db';
import { EMPTY_DOC, mergeSettings } from './pageSettings';

const META = 'wmeta:', DOC = 'wdoc:';
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export async function listWriteDocs() {
  const rows = await tx('prefs', 'readonly', (p) => req(p.getAll(IDBKeyRange.bound(META, `${META}\uffff`))));
  return rows.map((r) => r.value).sort((a, b) => b.updatedAt - a.updatedAt);
}
export const getWriteMeta = (id) => tx('prefs', 'readonly', (p) => req(p.get(META + id))).then((r) => r?.value || null);

export async function getWriteDoc(id) {
  const [meta, doc] = await tx('prefs', 'readonly', (p) => Promise.all([req(p.get(META + id)), req(p.get(DOC + id))]));
  if (!meta?.value || !doc?.value) return null;
  return { meta: meta.value, json: doc.value.json || EMPTY_DOC, settings: mergeSettings(doc.value.settings) };
}

export async function createWriteDoc(title = 'Untitled document') {
  const id = newId(), now = Date.now();
  const meta = { id, title, createdAt: now, updatedAt: now, pdfId: null, words: 0 };
  await tx('prefs', 'readwrite', (p) => Promise.all([req(p.put({ key: META + id, value: meta })), req(p.put({ key: DOC + id, value: { json: EMPTY_DOC, settings: mergeSettings() } }))]));
  return meta;
}

/** Saves content and refreshes metadata in one transaction. `patch` may carry title / pdfId. */
export async function saveWriteDoc(id, { json, settings, words = 0, ...patch }) {
  return tx('prefs', 'readwrite', async (p) => {
    const old = (await req(p.get(META + id)))?.value;
    if (!old) throw new Error('This document no longer exists.');
    const meta = { ...old, ...patch, words, updatedAt: Date.now() };
    await Promise.all([req(p.put({ key: META + id, value: meta })), req(p.put({ key: DOC + id, value: { json, settings } }))]);
    return meta;
  });
}
export async function patchWriteMeta(id, patch) {
  return tx('prefs', 'readwrite', async (p) => {
    const old = (await req(p.get(META + id)))?.value;
    if (!old) return null;
    const meta = { ...old, ...patch };
    await req(p.put({ key: META + id, value: meta }));
    return meta;
  });
}
export const renameWriteDoc = (id, title) => patchWriteMeta(id, { title: title.trim() || 'Untitled document', updatedAt: Date.now() });

export async function duplicateWriteDoc(id) {
  const src = await getWriteDoc(id);
  if (!src) throw new Error('This document no longer exists.');
  const copyId = newId(), now = Date.now();
  const meta = { ...src.meta, id: copyId, title: `${src.meta.title} (copy)`, createdAt: now, updatedAt: now, pdfId: null };
  await tx('prefs', 'readwrite', (p) => Promise.all([req(p.put({ key: META + copyId, value: meta })), req(p.put({ key: DOC + copyId, value: { json: src.json, settings: src.settings } }))]));
  return meta;
}
export const deleteWriteDoc = (id) => tx('prefs', 'readwrite', (p) => Promise.all([req(p.delete(META + id)), req(p.delete(DOC + id))]));
export async function findWriteDocByPdf(pdfId) { return (await listWriteDocs()).find((d) => d.pdfId === pdfId) || null; }
