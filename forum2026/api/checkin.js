// 2026 역사·평화·통일교육 포럼 참가 등록 — 이름·소속을 받아 구글 시트 '참가등록' 탭에 바로 한 줄 추가
// (만족도 설문과 같은 Apps Script 웹 앱: SHEET_URL·SHEET_SECRET, type:'checkin')
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const kst = (d) => new Date(d.getTime() + 9 * 3600e3).toISOString().replace('T', ' ').slice(0, 19);

async function toSheet(row) {
  const url = process.env.SHEET_URL, secret = process.env.SHEET_SECRET;
  if (!url || !secret) return false;
  const body = JSON.stringify({ secret, type: 'checkin', row });
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 45000);
      const res = await fetch(url, { method: 'POST', redirect: 'follow', signal: ctl.signal,
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body });
      clearTimeout(t);
      const txt = await res.text();
      if (txt.includes('"ok":true')) return true;
      console.error('checkin sheet failed', attempt, res.status, txt.slice(0, 200));
    } catch (e) { console.error('checkin sheet error', attempt, e?.message); if (e?.name === 'AbortError') return false; }
    if (attempt === 1) await new Promise((r) => setTimeout(r, 800));
  }
  return false;
}

async function save(request) {
  let b;
  try { b = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  if (!b || typeof b !== 'object') return json({ error: 'bad body' }, 400);
  if (b.website) return json({ ok: true });
  const name = String(b.name || '').trim().slice(0, 20), org = String(b.org || '').trim().slice(0, 60);
  if (name.replace(/\s+/g, '').length < 2 || !org) return json({ error: 'fields' }, 400);
  const at = kst(new Date());
  if (!(await toSheet({ at_kst: at, name, org }))) return json({ error: 'store' }, 500);
  return json({ ok: true, name, org, at });
}

export const maxDuration = 60;
export async function POST(request) {
  try { return await save(request); } catch (e) { console.error(e); return json({ error: 'server' }, 500); }
}
