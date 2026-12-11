// 2026 역사·평화·통일교육 포럼 만족도 설문 — 응답 저장(POST)과 관리자 CSV 내려받기(GET ?key=)
import { put, list, get } from '@vercel/blob';

const PREFIX = 'forum2026-survey/';
const POS = ['교장/교감', '교사', '수석교사', '교육전문직원', '학생', '기타'];
const NO = '참여 안 함';
const S1 = ['참여', NO];
const S2 = ['학생 체험 발표', '역사 수업 사례 나눔', '평화·통일 수업 사례 나눔', NO];
const S3 = ['교육지원청 성과 공유', '역사교육자료센터 활용 수업', '역사교육자료센터 활용 수업방안', '롤게임 통일 토론', '자료 전시 관람', NO];
const QS = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'];
const QLABEL = ['역량강화 도움', '첫째마당 만족', '둘째마당 만족', '셋째마당 만족', '운영 만족', '전반 만족'];

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

const kst = (d) => new Date(d.getTime() + 9 * 3600e3).toISOString().replace('T', ' ').slice(0, 19);
const cell = (v) => {
  const s = v == null ? '' : String(v);
  const safe = /^[=+\-@]/.test(s) ? "'" + s : s; // 엑셀 수식 주입 방지
  return /[",\n\r]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe;
};

async function toBlob(rec, now) {
  try {
    const name = PREFIX + now.toISOString().replace(/[:.]/g, '-') + '.json';
    await put(name, JSON.stringify(rec), { access: 'private', addRandomSuffix: true, contentType: 'application/json' });
    return true;
  } catch (e) { console.error('blob save failed', e?.message); return false; }
}

// 구글 시트(Apps Script 웹앱)로 한 줄 추가 — SHEET_URL·SHEET_SECRET 환경변수가 있을 때만
async function toSheet(rec) {
  const url = process.env.SHEET_URL, secret = process.env.SHEET_SECRET;
  if (!url || !secret) return false;
  const body = JSON.stringify({ secret, row: { ...rec, at_kst: kst(new Date(rec.at)) } });
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 45000);
      const res = await fetch(url, { method: 'POST', redirect: 'follow', signal: ctl.signal,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body });
      clearTimeout(t);
      const txt = await res.text();
      if (txt.includes('"ok":true')) return true;
      console.error('sheet append failed', attempt, res.status, txt.slice(0, 200));
    } catch (e) { console.error('sheet append error', attempt, e?.message); if (e?.name === 'AbortError') return false; }
    if (attempt === 1) await new Promise((r) => setTimeout(r, 800));
  }
  return false;
}

async function save(request) {
  let b;
  try { b = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  if (!b || typeof b !== 'object') return json({ error: 'bad body' }, 400);
  if (b.website) return json({ ok: true }); // 스팸 봇: 저장하지 않고 성공처럼 응답
  if (!POS.includes(b.position) || !S1.includes(b.s1) || !S2.includes(b.s2) || !S3.includes(b.s3)) return json({ error: 'invalid' }, 400);
  const went = { q2: b.s1 !== NO, q3: b.s2 !== NO, q4: b.s3 !== NO };
  if (!went.q2 && !went.q3 && !went.q4) return json({ error: 'no session' }, 400);
  const scores = {};
  for (const q of QS) {
    if (q in went && !went[q]) { scores[q] = ''; continue; } // 참여하지 않은 마당은 빈칸
    const n = Number(b[q]);
    if (!Number.isInteger(n) || n < 1 || n > 5) return json({ error: 'invalid ' + q }, 400);
    scores[q] = n;
  }
  const now = new Date();
  const rec = {
    at: now.toISOString(),
    position: b.position,
    position_etc: b.position === '기타' ? String(b.position_etc || '').slice(0, 40) : '',
    s1: b.s1,
    s2: b.s2,
    s3: b.s3,
    ...scores,
    comment: String(b.comment || '').slice(0, 2000),
  };
  const [blobOk, sheetOk] = await Promise.all([toBlob(rec, now), toSheet(rec)]);
  if (!blobOk && !sheetOk) return json({ error: 'store' }, 500);
  return json({ ok: true });
}

async function readAll() {
  const blobs = [];
  let cursor;
  do {
    const r = await list({ prefix: PREFIX, cursor, limit: 1000 });
    blobs.push(...r.blobs);
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  const out = [];
  for (let i = 0; i < blobs.length; i += 20) {
    const part = await Promise.all(blobs.slice(i, i + 20).map(async (bl) => {
      const g = await get(bl.pathname, { access: 'private' });
      if (!g || g.statusCode !== 200) return null;
      try { return JSON.parse(await new Response(g.stream).text()); } catch { return null; }
    }));
    out.push(...part.filter(Boolean));
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

async function exportData(request) {
  const url = new URL(request.url);
  const key = process.env.SURVEY_ADMIN_KEY;
  if (!key || url.searchParams.get('key') !== key) return json({ error: 'forbidden' }, 403);
  const rows = await readAll();
  if (url.searchParams.get('format') === 'json') return json({ count: rows.length, rows });
  if (url.searchParams.get('format') === 'count') return json({ count: rows.length });
  const head = ['번호', '응답시각(KST)', '직위', '직위(기타)', '첫째 마당', '둘째 마당 세션', '셋째 마당 세션', ...QLABEL, '자유 의견'];
  const lines = [head.map(cell).join(',')];
  rows.forEach((r, i) => lines.push([i + 1, kst(new Date(r.at)), r.position, r.position_etc, r.s1 || '', r.s2, r.s3, ...QS.map((q) => r[q]), r.comment].map(cell).join(',')));
  const body = '﻿' + lines.join('\r\n') + '\r\n';
  return new Response(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent('포럼_만족도_원자료.csv'),
      'Cache-Control': 'no-store',
    },
  });
}

async function wrap(fn, request) {
  try { return await fn(request); }
  catch (e) { console.error(e); return json({ error: 'server' }, 500); }
}
export const maxDuration = 60;
export function POST(request) { return wrap(save, request); }
export function GET(request) { return wrap(exportData, request); }
