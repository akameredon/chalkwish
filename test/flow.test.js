import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const settings = () => ({
  demo: true, production: false, adminPassword: 'admin-password-123', sessionSecret: 'x'.repeat(40),
  dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'cw-')), baseUrl: 'http://localhost', paystackKey: '',
});

async function start(config) {
  const app = createApp(config);
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://localhost:${server.address().port}`;
  const client = () => {
    let cookie = '';
    const req = async (url, init = {}) => {
      const res = await fetch(base + url, { redirect: 'manual', ...init, headers: { cookie, ...init.headers } });
      const set = res.headers.getSetCookie().at(-1);
      if (set) cookie = set.split(';')[0];
      return res;
    };
    const token = async () => /name="_csrf" value="([^"]+)"/.exec(await (await req('/login')).text())[1];
    const post = async (url, fields, file) => {
      const all = { _csrf: await token(), ...fields };
      if (!file) return req(url, { method: 'POST', body: new URLSearchParams(all) });
      const fd = new FormData();
      for (const [k, v] of Object.entries(all)) fd.set(k, v);
      fd.set(file.field, new Blob([file.bytes]), file.name);
      return req(url, { method: 'POST', body: fd });
    };
    return { req, post };
  };
  return { app, client, close: () => server.close() };
}

const png = { field: 'proof', name: 'id.png', bytes: Buffer.from('89504e470d0a1a0a00000000', 'hex') };
const mp4 = { field: 'video', name: 'v.mp4', bytes: Buffer.from('000000186674797069736f6d', 'hex') };
const signup = { name: 'Ada Obi', email: 'ada@example.com', password: 'long-password-1', phone: '08000000000', school: 'Demo Primary', state: 'Imo', bank: '058', account: '0123456789' };
const wish = { title: '<script>alert(1)</script> books', story: 'For class', category: 'Books', goal: '20000', consent: 'on' };

test('wish is hidden until approved, then can be funded exactly once per payment', async () => {
  const { app, client, close } = await start(settings());
  const teacher = client(), admin = client(), donor = client();
  assert.equal((await teacher.post('/signup', signup, png)).status, 302);
  assert.equal((await teacher.post('/wishes', wish, mp4)).status, 302);
  assert.equal((await donor.req('/wishes/1')).status, 404);
  assert.equal((await donor.req('/media/1')).status, 404);
  assert.equal((await donor.req('/admin/proof/1')).status, 302);

  assert.equal((await admin.post('/admin/login', { password: 'admin-password-123' })).status, 302);
  await admin.post('/admin/teachers/1/approve', {});
  await admin.post('/admin/wishes/1/approve', {});
  assert.equal(app.locals.db.prepare('SELECT account_number FROM teachers').get().account_number, null);

  const html = await (await donor.req('/wishes/1')).text();
  assert.ok(!html.includes('<script>alert'));
  assert.equal((await donor.req('/media/1')).status, 200);

  const give = { name: 'Tobi', email: 't@example.com' };
  assert.equal((await donor.post('/wishes/1/give', { ...give, amount: '30000' })).status, 400);
  assert.equal((await donor.post('/wishes/1/give', { ...give, amount: '-5' })).status, 400);
  const res = await donor.post('/wishes/1/give', { ...give, amount: '5000' });
  assert.equal(res.status, 303);
  const ref = res.headers.get('location').split('/').pop();
  await donor.req(`/payment/callback?reference=${ref}`);
  await donor.req(`/payment/callback?reference=${ref}`);
  assert.match(await (await donor.req('/wishes/1')).text(), /₦5,000<\/strong> of ₦20,000/);
  close();
});

test('forged requests and fake uploads are rejected', async () => {
  const { client, close } = await start(settings());
  const c = client();
  assert.equal((await c.req('/login', { method: 'POST', body: new URLSearchParams({ email: 'a@b.co' }) })).status, 403);
  assert.equal((await c.post('/signup', signup, { ...png, bytes: Buffer.from('<html>not an image</html>') })).status, 400);
  assert.equal((await c.req('/webhooks/paystack', { method: 'POST', body: '{}' })).status, 401);
  close();
});

test('live webhook accepts only a real Paystack signature', async () => {
  const { client, close } = await start({ ...settings(), demo: false, paystackKey: 'sk_test_key' });
  const body = JSON.stringify({ event: 'other' });
  const sig = crypto.createHmac('sha512', 'sk_test_key').update(body).digest('hex');
  const send = (s) => client().req('/webhooks/paystack', { method: 'POST', body, headers: { 'x-paystack-signature': s } });
  assert.equal((await send(sig)).status, 200);
  assert.equal((await send('0'.repeat(128))).status, 401);
  close();
});

test('refuses to start half-configured', () => {
  assert.throws(() => loadConfig({ sessionSecret: '', adminPassword: '' }));
  assert.throws(() => loadConfig({ ...settings(), demo: true, production: true }));
});
