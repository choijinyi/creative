// 2026 역사·평화·통일교육 포럼 참가 등록 — 이름·소속을 받아 바로 저장(POST), 스태프 현황(GET ?key=)
import { put, list, get } from '@vercel/blob';

const PREFIX = 'forum2026-checkin/';
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const kst = (d) => new Date(d.getTime() + 9 * 3600e3).toISOString().replace('T', ' ').slice(0, 19);
const cell = (v) => {
  const s = v == null ? '' : String(v);
  const safe = /^[=+\-@]/.test(s) ? "'" + s : s;
  return /[",\n\r]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
};
const adminKey = () => process.env.CHECKIN_ADMIN_KEY || process.env.SURVEY_ADMIN_KEY;

async function save(request) {
  let b;
  try { b = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  if (!b || typeof b !== 'object') return json({ error: 'bad body' }, 400);
  if (b.website) return json({ ok: true });
  const name = String(b.name || '').trim().slice(0, 20), org = String(b.org || '').trim().slice(0, 60);
  if (name.replace(/\s+/g, '').length < 2 || !org) return json({ error: 'fields' }, 400);
  const now = new Date();
  await put(PREFIX + now.toISOString().replace(/[:.]/g, '-') + '.json', JSON.stringify({ at: now.toISOString(), name, org }),
    { access: 'private', addRandomSuffix: true, contentType: 'application/json' });
  return json({ ok: true, name, org, at: kst(now) });
}

async function report(request) {
  const url = new URL(request.url);
  if (!adminKey() || url.searchParams.get('key') !== adminKey()) return json({ error: 'forbidden' }, 403);
  const blobs = []; let cursor;
  do { const r = await list({ prefix: PREFIX, cursor, limit: 1000 }); blobs.push(...r.blobs); cursor = r.hasMore ? r.cursor : undefined; } while (cursor);
  const rows = [];
  for (let i = 0; i < blobs.length; i += 25) {
    const part = await Promise.all(blobs.slice(i, i + 25).map(async (bl) => {
      const g = await get(bl.pathname, { access: 'private' });
      if (!g || g.statusCode !== 200) return null;
      try { return JSON.parse(await new Response(g.stream).text()); } catch { return null; }
    }));
    rows.push(...part.filter(Boolean));
  }
  rows.sort((a, b) => a.at.localeCompare(b.at));
  const out = rows.map((r, i) => ({ no: i + 1, at: kst(new Date(r.at)), name: r.name, org: r.org }));
  if (url.searchParams.get('format') === 'csv') {
    const lines = [['번호', '등록 시각(KST)', '이름', '소속'].map(cell).join(',')];
    out.forEach((r) => lines.push([r.no, r.at, r.name, r.org].map(cell).join(',')));
    return new Response('﻿' + lines.join('\r\n') + '\r\n', {
      headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Cache-Control': 'no-store',
        'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent('포럼_참가등록.csv') },
    });
  }
  return json({ count: out.length, rows: out });
}

async function wrap(fn, request) {
  try { return await fn(request); }
  catch (e) { console.error(e); return json({ error: 'server' }, 500); }
}
export const maxDuration = 60;
export function POST(request) { return wrap(save, request); }
export function GET(request) { return wrap(report, request); }
