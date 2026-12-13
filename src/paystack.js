import crypto from 'node:crypto';

const DEMO_BANKS = [
  { code: '044', name: 'Access Bank' }, { code: '011', name: 'First Bank' },
  { code: '058', name: 'GTBank' }, { code: '033', name: 'UBA' }, { code: '057', name: 'Zenith Bank' },
];

export function paystack({ paystackKey, demo }) {
  async function call(path, body) {
    const res = await fetch(`https://api.paystack.co${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${paystackKey}`, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.status) throw new Error(`Paystack ${path.split('?')[0]}: ${json.message || res.status}`);
    return json.data;
  }

  if (demo) {
    const started = new Map();
    return {
      banks: async () => DEMO_BANKS,
      accountName: async () => 'DEMO ACCOUNT NAME',
      subaccount: async () => 'ACCT_demo',
      initialize: async (t) => { started.set(t.reference, t); return `/demo-checkout/${t.reference}`; },
      verify: async (ref) => ({ status: 'success', currency: 'NGN', amount: started.get(ref)?.amount }),
      validSignature: () => false,
    };
  }

  let banks;
  return {
    banks: async () => (banks ??= await call('/bank?country=nigeria&perPage=100')),
    accountName: async (num, code) =>
      (await call(`/bank/resolve?account_number=${encodeURIComponent(num)}&bank_code=${encodeURIComponent(code)}`)).account_name,
    // percentage_charge 0 = the platform takes nothing.
    subaccount: async ({ school, bankCode, accountNumber }) =>
      (await call('/subaccount', { business_name: school, settlement_bank: bankCode, account_number: accountNumber, percentage_charge: 0 })).subaccount_code,
    initialize: async (t) => (await call('/transaction/initialize', { ...t, currency: 'NGN', bearer: 'subaccount' })).authorization_url,
    verify: (ref) => call(`/transaction/verify/${encodeURIComponent(ref)}`),
    validSignature: (raw, sig) =>
      safe(sig || '', crypto.createHmac('sha512', paystackKey).update(raw).digest('hex')),
  };
}
const safe = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
