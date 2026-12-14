// 결과 화면용: 참여 인원은 항상, 권역별 득표는 '공개(revealed)' 상태이거나 운영 키가 있을 때만
const CHOICES = ['강원권 통일+센터', '경기권 통일+센터', '인천권 통일+센터', '충청권 통일+센터', '호남권 통일+센터'];
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
async function sheet(body) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 25000);
  try {
    const r = await fetch(process.env.SHEET_URL, { method: 'POST', redirect: 'follow', signal: ctl.signal, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ secret: process.env.SHEET_SECRET, ...body }) });
    return JSON.parse(await r.text());
  } finally { clearTimeout(t); }
}
const isAdmin = k => !!process.env.RESULT_ADMIN_KEY && k === process.env.RESULT_ADMIN_KEY;
export const maxDuration = 30;
export async function GET(req) {
  const key = new URL(req.url).searchParams.get('key') || '';
  try {
    const j = await sheet({ type: 'tally' });
    if (!j.ok) return json({ error: 'store' }, 500);
    const show = j.state === 'revealed' || j.state === 'winner' || isAdmin(key);
    const out = { state: j.state, voters: j.voters, admin: isAdmin(key) };
    if (show) out.counts = CHOICES.map(c => ({ name: c, votes: j.counts[c] || 0 }));
    return json(out);
  } catch (e) { return json({ error: 'store' }, 500); }
}
export async function POST(req) {
  let b; try { b = await req.json(); } catch { return json({ error: 'bad json' }, 400); }
  if (!isAdmin(b?.key)) return json({ error: 'forbidden' }, 403);
  if (!['open', 'closed', 'revealed', 'winner'].includes(b.state)) return json({ error: 'state' }, 400);
  try { const j = await sheet({ type: 'votestate', state: b.state }); return j.ok ? json({ ok: true, state: j.state }) : json({ error: 'store' }, 500); }
  catch (e) { return json({ error: 'store' }, 500); }
}
