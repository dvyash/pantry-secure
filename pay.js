(() => {
  const $ = (id) => document.getElementById(id);
  document.querySelector('.security-banner span:last-child').textContent = 'Payment Razorpay par hota hai. Card details is website tak nahi aati.';
  document.querySelector('.trust-item').textContent = '🔒 Payments by Razorpay';
  $('paySubmitBtn').textContent = 'Pay now';
  const sub = document.querySelector('input[name="purchaseMode"][value="subscription"]');
  if (sub) sub.closest('label').hidden = true;
  const phone = document.createElement('input');
  phone.type = 'tel'; phone.placeholder = '10 digit mobile number'; phone.id = 'custPhone';
  phone.style.cssText = 'width:100%;padding:10px;margin-bottom:10px';
  $('checkoutError').before(phone);
  const api = async (path, body) => {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Server error. Dobara koshish karein.');
    return d;
  };
  const say = (t) => { $('checkoutError').textContent = t; };
  document.addEventListener('submit', async (e) => {
    if (e.target.id !== 'checkoutForm') return;
    e.preventDefault(); e.stopPropagation();
    const instant = state.instantBuyItem;
    const items = instant ? [{ id: instant.id, qty: 1 }] : state.cart.map((i) => ({ id: i.id, qty: i.qty }));
    const customer = { name: $('custName').value.trim(), email: $('custEmail').value.trim(), phone: phone.value.trim(), address: $('codAddress').value.trim() };
    const btn = $('paySubmitBtn'); btn.disabled = true; say('');
    try {
      const o = await api('/api/order', { items, customer });
      new Razorpay({
        key: o.key, order_id: o.orderId, amount: o.amount, currency: 'INR', name: 'Pantry & Palate',
        prefill: { name: customer.name, email: customer.email, contact: customer.phone },
        modal: { ondismiss: () => { btn.disabled = false; } },
        handler: async (res) => {
          try {
            await api('/api/verify', res);
            if (!instant) { state.cart = []; renderCart(); }
            say(`Payment verified. Order ID: ${o.orderId}`);
          } catch (err) { say(`${err.message} Paisa kata ho to Order ID ${o.orderId} sambhal kar rakhein.`); }
          btn.disabled = false;
        }
      }).open();
    } catch (err) { say(err.message); btn.disabled = false; }
  }, true);
})();
