// Daam sirf server par tay hote hain. index.html mein daam badlein to yahan bhi badlein.
const CURATED = [1160,880,740,1440,840,700,760,2320];
const price = (id) => id <= CURATED.length ? CURATED[id - 1] : Math.round((7.5 + (((id - 1) * 2.35) % 24.5)) * 16) * 5;
const enc = new TextEncoder();
const json = (d, status = 200) => Response.json(d, { status, headers: { 'Cache-Control': 'no-store' } });
async function validSig(secret, message, hex) {
  if (!secret || typeof hex !== 'string' || !/^[0-9a-f]{64}$/.test(hex)) return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const sig = new Uint8Array(hex.match(/../g).map((h) => parseInt(h, 16)));
  return crypto.subtle.verify('HMAC', key, sig, enc.encode(message));
}
const markPaid = (env, orderId, paymentId) =>
  env.DB.prepare("UPDATE orders SET status='paid', payment_id=?1 WHERE id=?2 AND status='created'").bind(paymentId, orderId).run();
async function createOrder(body, env) {
  const { items, customer: c = {} } = body;
  const bad = () => json({ error: 'Cart sahi nahi hai.' }, 400);
  if (!Array.isArray(items) || !items.length || items.length > 50) return bad();
  let sub = 0; const lines = [];
  for (const i of items) {
    if (!Number.isInteger(i?.id) || i.id < 1 || i.id > 10000 || !Number.isInteger(i.qty) || i.qty < 1 || i.qty > 20) return bad();
    sub += price(i.id) * i.qty; lines.push({ id: i.id, qty: i.qty, price: price(i.id) });
  }
  const str = (v, max) => typeof v === 'string' && v.trim().length >= 2 && v.length <= max;
  if (!str(c.name, 80) || !str(c.email, 120) || !str(c.address, 300) || !/^[6-9]\d{9}$/.test(c.phone)) return json({ error: 'Naam, email, 10 digit mobile aur address sahi bharein.' }, 400);
  const amount = Math.round(sub * 105); // paise, 5% tax ke saath
  const r = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + btoa(`${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`), 'Content-Type': 'application/json' },
    body: JSON.stringify({ amount, currency: 'INR' })
  });
  if (!r.ok) return json({ error: 'Payment shuru nahi ho paya.' }, 502);
  const order = await r.json();
  await env.DB.prepare('INSERT INTO orders (id, amount, items, customer) VALUES (?1, ?2, ?3, ?4)')
    .bind(order.id, amount, JSON.stringify(lines), JSON.stringify({ name: c.name, email: c.email, phone: c.phone, address: c.address })).run();
  return json({ orderId: order.id, amount, key: env.RAZORPAY_KEY_ID });
}
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (request.method !== 'POST') return json({ error: 'Not allowed' }, 405);
    try {
      const raw = await request.text();
      if (raw.length > 20000) return json({ error: 'Request bahut badi hai.' }, 413);
      if (url.pathname === '/api/webhook') {
        if (!(await validSig(env.RAZORPAY_WEBHOOK_SECRET, raw, request.headers.get('X-Razorpay-Signature')))) return json({ error: 'Bad signature' }, 401);
        const ev = JSON.parse(raw);
        const p = ev.payload?.payment?.entity;
        if (ev.event === 'order.paid' && p) await markPaid(env, p.order_id, p.id);
        return json({ ok: true });
      }
      if (request.headers.get('Origin') !== url.origin) return json({ error: 'Not allowed' }, 403);
      if (env.LIMIT && !(await env.LIMIT.limit({ key: request.headers.get('CF-Connecting-IP') || 'x' })).success) return json({ error: 'Bahut zyada requests. Thoda rukein.' }, 429);
      const body = JSON.parse(raw);
      if (url.pathname === '/api/order') return await createOrder(body, env);
      if (url.pathname === '/api/verify') {
        const { razorpay_order_id: o, razorpay_payment_id: p, razorpay_signature: s } = body;
        const row = await env.DB.prepare('SELECT id FROM orders WHERE id=?1').bind(String(o)).first();
        if (!row || !(await validSig(env.RAZORPAY_KEY_SECRET, `${row.id}|${p}`, s))) return json({ error: 'Payment verify nahi hua.' }, 400);
        await markPaid(env, row.id, p);
        return json({ ok: true });
      }
      return json({ error: 'Not found' }, 404);
    } catch (err) {
      console.error(err.message);
      return json({ error: 'Server error' }, 500);
    }
  }
};
