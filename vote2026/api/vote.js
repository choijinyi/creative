// 우수 발표 권역 투표 — 서로 다른 2곳, 기기당 1회. 구글 시트(Apps Script)의 '투표' 탭에 한 줄씩 저장
const CHOICES = ['강원권 통일+센터', '경기권 통일+센터', '인천권 통일+센터', '충청권 통일+센터', '호남권 통일+센터'];
const PICKS = 2;
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
const kst = d => new Date(d.getTime() + 9 * 3600e3).toISOString().replace('T', ' ').slice(0, 19);

async function sheet(body) {
  const url = process.env.SHEET_URL, secret = process.env.SHEET_SECRET;
  if (!url || !secret) return { ok: false, error: 'config' };
  for (let a = 1; a <= 2; a++) {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 40000);
      const r = await fetch(url, { method: 'POST', redirect: 'follow', signal: ctl.signal, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ secret, ...body }) });
      clearTimeout(t);
      const j = JSON.parse(await r.text());
      if (j.ok || j.error === 'dup' || j.error === 'closed') return j;
      console.error('sheet', a, j);
    } catch (e) { console.error('sheet err', a, e?.message); }
    if (a === 1) await new Promise(r => setTimeout(r, 800));
  }
  return { ok: false, error: 'store' };
}

export const maxDuration = 60;
export async function POST(req) {
  let b; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  const device = String(b?.device || '').replace(/[^\w-]/g, '').slice(0, 64);
  const picks = Array.isArray(b?.picks) ? b.picks.map(String) : [];
  if (device.length < 8) return json({ error: 'device' }, 400);
  if (picks.length !== PICKS || new Set(picks).size !== PICKS || !picks.every(p => CHOICES.includes(p))) return json({ error: 'picks' }, 400);
  const r = await sheet({ type: 'vote', device, picks, at_kst: kst(new Date()) });
  if (r.ok) return json({ ok: true });
  if (r.error === 'dup') return json({ error: 'dup' }, 409);
  if (r.error === 'closed') return json({ error: 'closed' }, 403);
  return json({ error: 'store' }, 500);
}
