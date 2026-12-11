// 2026 역사·평화·통일교육 포럼 참가 등록(출석) — 이름 찾기·등록(POST), 관리자 현황(GET ?key=)
// 명단은 공개 저장소에 두지 않는다. 관리 비밀번호로 올린 비공개 Blob(gzip+base64 JSON: [번호, 구분, 이름, 소속])에서 읽는다.
import { put, list, get } from '@vercel/blob';
import { gunzipSync } from 'node:zlib';

const PREFIX = 'forum2026-checkin/';
const KINDS = ['교원', '교육전문직원', '학생', '내빈', '기타'];

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const kst = (d) => new Date(d.getTime() + 9 * 3600e3).toISOString().replace('T', ' ').slice(0, 19);
const norm = (s) => String(s || '').replace(/\s+/g, '').normalize('NFC');
const cell = (v) => {
  const s = v == null ? '' : String(v);
  const safe = /^[=+\-@]/.test(s) ? "'" + s : s;
  return /[",\n\r]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
};

const ROSTER_PATH = 'forum2026-meta/roster.b64';
let ROSTER = null, ROSTER_AT = 0;
const parseRoster = (raw) => JSON.parse(gunzipSync(Buffer.from(raw, 'base64')).toString('utf8'))
  .map(([id, kind, name, org]) => ({ id, kind, name, org }));
async function roster() {
  if (ROSTER && Date.now() - ROSTER_AT < 300e3) return ROSTER;
  const g = await get(ROSTER_PATH, { access: 'private' }).catch(() => null);
  if (!g || g.statusCode !== 200) return ROSTER || [];
  ROSTER = parseRoster(await new Response(g.stream).text()); ROSTER_AT = Date.now();
  return ROSTER;
}
const adminKey = () => process.env.CHECKIN_ADMIN_KEY || process.env.SURVEY_ADMIN_KEY;

async function listAll(prefix) {
  const out = []; let cursor;
  do {
    const r = await list({ prefix, cursor, limit: 1000 });
    out.push(...r.blobs); cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  return out;
}
async function readJSON(pathname) {
  const g = await get(pathname, { access: 'private' });
  if (!g || g.statusCode !== 200) return null;
  try { return JSON.parse(await new Response(g.stream).text()); } catch { return null; }
}
const stamp = (d) => d.toISOString().replace(/[:.]/g, '-');

async function post(request) {
  let b;
  try { b = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  if (!b || typeof b !== 'object') return json({ error: 'bad body' }, 400);
  if (b.website) return json({ ok: true });
  if (b.action === 'roster') {
    if (!adminKey() || b.key !== adminKey()) return json({ error: 'forbidden' }, 403);
    const n = parseRoster(String(b.data || '')).length;
    await put(ROSTER_PATH, String(b.data), { access: 'private', addRandomSuffix: false, allowOverwrite: true, contentType: 'text/plain' });
    ROSTER = null; return json({ ok: true, count: n });
  }
  const R = await roster();

  if (b.action === 'find') {
    const n = norm(b.name);
    if (n.length < 2 || n.length > 20) return json({ error: 'name' }, 400);
    const hits = R.filter((p) => norm(p.name) === n).map((p) => ({ id: p.id, kind: p.kind, org: p.org }));
    return json({ hits });
  }

  if (b.action === 'in') {
    const p = R.find((x) => x.id === Number(b.id));
    if (!p || norm(p.name) !== norm(b.name)) return json({ error: 'not found' }, 404);
    const pre = PREFIX + 'r' + String(p.id).padStart(3, '0') + '-';
    const prev = await list({ prefix: pre, limit: 1 });
    if (prev.blobs.length) {
      const first = await readJSON(prev.blobs[0].pathname);
      return json({ ok: true, already: true, id: p.id, name: p.name, org: p.org, at: first ? kst(new Date(first.at)) : '' });
    }
    const now = new Date();
    await put(pre + stamp(now) + '.json', JSON.stringify({ at: now.toISOString(), id: p.id, name: p.name, org: p.org, kind: p.kind, via: 'qr' }),
      { access: 'private', addRandomSuffix: true, contentType: 'application/json' });
    return json({ ok: true, already: false, id: p.id, name: p.name, org: p.org, at: kst(now) });
  }

  if (b.action === 'walkin') {
    const name = String(b.name || '').trim().slice(0, 20), org = String(b.org || '').trim().slice(0, 60);
    const kind = KINDS.includes(b.kind) ? b.kind : '기타';
    if (norm(name).length < 2 || !org) return json({ error: 'fields' }, 400);
    const now = new Date();
    await put(PREFIX + 'w-' + stamp(now) + '.json', JSON.stringify({ at: now.toISOString(), id: '', name, org, kind, via: 'walkin' }),
      { access: 'private', addRandomSuffix: true, contentType: 'application/json' });
    return json({ ok: true, name, org, at: kst(now) });
  }
  return json({ error: 'action' }, 400);
}

async function report(request) {
  const url = new URL(request.url);
  const key = adminKey();
  if (!key || url.searchParams.get('key') !== key) return json({ error: 'forbidden' }, 403);
  const blobs = await listAll(PREFIX);
  const recs = [];
  for (let i = 0; i < blobs.length; i += 25) {
    const part = await Promise.all(blobs.slice(i, i + 25).map((bl) => readJSON(bl.pathname)));
    recs.push(...part.filter(Boolean));
  }
  recs.sort((a, b) => a.at.localeCompare(b.at));
  const firstById = new Map();
  for (const r of recs) if (r.id !== '' && !firstById.has(r.id)) firstById.set(r.id, r);
  const R = await roster();
  const people = R.map((p) => ({ ...p, at: firstById.has(p.id) ? kst(new Date(firstById.get(p.id).at)) : '' }));
  const walkins = recs.filter((r) => r.via === 'walkin').map((r) => ({ ...r, at: kst(new Date(r.at)) }));
  if (url.searchParams.get('format') === 'csv') {
    const head = ['명찰 번호', '구분', '이름', '소속', '등록 시각(KST)', '비고'];
    const lines = [head.map(cell).join(',')];
    people.forEach((p) => lines.push([p.id, p.kind, p.name, p.org, p.at, p.at ? '' : '미등록'].map(cell).join(',')));
    walkins.forEach((w) => lines.push(['', w.kind, w.name, w.org, w.at, '명단 외 현장 등록'].map(cell).join(',')));
    return new Response('﻿' + lines.join('\r\n') + '\r\n', {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store',
        'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent('포럼_참가등록_현황.csv') },
    });
  }
  return json({ total: R.length, checked: firstById.size, walkin: walkins.length, people, walkins });
}

async function wrap(fn, request) {
  try { return await fn(request); }
  catch (e) { console.error(e); return json({ error: 'server' }, 500); }
}
export const maxDuration = 60;
export function POST(request) { return wrap(post, request); }
export function GET(request) { return wrap(report, request); }
