import express from 'express';
import multer from 'multer';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { paystack } from './paystack.js';
import { sessions, csrf, limit, sniff, hashPassword, checkPassword, safeEqual } from './security.js';
import { layout, card, progress, field, select, form, esc, naira, CATEGORIES, STATES } from './views.js';

const MIN_GIFT = 500_00;
const MAX_GOAL = 500_000_00;

export function createApp(config) {
  const db = openDb(config.dataDir);
  const pay = paystack(config);
  const app = express();
  const dir = (...p) => path.join(config.dataDir, ...p);
  const q = (sql, ...a) => db.prepare(sql).all(...a);
  const one = (sql, ...a) => db.prepare(sql).get(...a);
  const run = (sql, ...a) => db.prepare(sql).run(...a);

  const page = (req, res, title, body, status = 200) =>
    res.status(status).send(layout({ title, body, session: req.session, demo: config.demo }));
  const fail = (req, res, message, status = 400) =>
    page(req, res, 'Something needs fixing', `<div class="panel"><h2>Something needs fixing</h2><p>${esc(message)}</p><p>Use your browser’s back button to try again.</p></div>`, status);

  const WISH = `SELECT w.*, t.name teacher, t.school, t.state, t.subaccount, t.status teacher_status,
    COALESCE((SELECT SUM(amount) FROM gifts g WHERE g.wish_id=w.id AND g.status='paid'),0) raised
    FROM wishes w JOIN teachers t ON t.id=w.teacher_id`;
  const liveWish = (id) => one(`${WISH} WHERE w.id=? AND w.status='live' AND t.status='verified'`, id);

  // Marks a gift paid only after Paystack itself confirms amount and currency. Safe to call twice.
  async function settle(reference) {
    const gift = one('SELECT * FROM gifts WHERE reference=?', reference);
    if (!gift || gift.status === 'paid') return gift;
    const t = await pay.verify(reference);
    if (t.status === 'success' && t.currency === 'NGN' && t.amount === gift.amount) {
      run("UPDATE gifts SET status='paid' WHERE reference=?", reference);
      gift.status = 'paid';
    }
    return gift;
  }

  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    res.set({
      'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; form-action 'self' https://checkout.paystack.com; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    });
    next();
  });

  // Webhook needs the raw body and no CSRF: its signature is the proof.
  app.post('/webhooks/paystack', express.raw({ type: '*/*' }), async (req, res) => {
    if (!pay.validSignature(req.body, req.get('x-paystack-signature'))) return res.sendStatus(401);
    const event = JSON.parse(req.body);
    if (event.event === 'charge.success') await settle(event.data.reference);
    res.sendStatus(200);
  });

  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));
  app.use(sessions(config.sessionSecret, config.production));
  app.use(express.urlencoded({ extended: false }));

  const upload = multer({ dest: dir('tmp'), limits: { fileSize: 50 * 1024 * 1024, files: 1, fields: 20 } });
  // Multer must parse the body before CSRF can be checked; the temp file is always cleaned up.
  const withFile = (name) => [upload.single(name), (req, res, next) => {
    res.on('finish', () => req.file && fs.rm(req.file.path, { force: true }, () => {}));
    next();
  }, csrf];
  const keep = (file, folder, allowed) => {
    const ext = file && sniff(file.path);
    if (!allowed.includes(ext)) return null;
    const name = `${crypto.randomUUID()}.${ext}`;
    fs.renameSync(file.path, dir(folder, name));
    return name;
  };

  const teacherOnly = (req, res, next) => {
    const t = req.session.teacher && one('SELECT * FROM teachers WHERE id=?', req.session.teacher);
    if (!t) return res.redirect('/login');
    req.teacher = t;
    next();
  };
  const adminOnly = (req, res, next) => (req.session.admin ? next() : res.redirect('/admin/login'));

  app.get('/', (req, res) => {
    const wishes = q(`${WISH} WHERE w.status='live' AND t.status='verified' ORDER BY (raised>=w.goal), w.id DESC LIMIT 60`);
    page(req, res, 'Grant a teacher’s wish', `<section class="hero"><h1>Teachers ask.<br><mark>You make it happen.</mark></h1>
<p>Watch a short video from a verified teacher and give any amount from ${naira(MIN_GIFT)}. Your gift goes to their bank account. We take 0%.</p>
<a class="btn" href="#wishes">See wishes</a></section>
<h2 id="wishes">Open wishes</h2>${wishes.length ? `<ul class="cards">${wishes.map(card).join('')}</ul>` : '<p class="panel">No wishes are live yet. Teachers, post the first one.</p>'}`);
  });

  app.get('/signup', async (req, res) => {
    const banks = await pay.banks();
    page(req, res, 'Teacher sign up', `<h1>Join as a teacher</h1><div class="panel">${form(req, '/signup',
      field('Full name', 'name', 'required maxlength="80"', 'As it appears on your bank account') +
      field('Email', 'email', 'type="email" required') +
      field('Password', 'password', 'type="password" required minlength="10"', 'At least 10 characters') +
      field('Phone number', 'phone', 'type="tel" required maxlength="20"') +
      field('School name', 'school', 'required maxlength="100"') +
      select('State', 'state', STATES.map((s) => [s, s])) +
      select('Bank', 'bank', banks.map((b) => [b.code, b.name])) +
      field('Account number', 'account', 'inputmode="numeric" pattern="[0-9]{10}" required', '10 digits. Gifts are paid here.') +
      field('Proof you teach there', 'proof', 'type="file" accept="image/jpeg,image/png,application/pdf" required', 'Staff ID or a signed letter from your school head. Only our review team sees it.'),
      'Send for verification', true)}</div>`);
  });

  app.post('/signup', limit(5, 36e5), withFile('proof'), async (req, res) => {
    const b = req.body;
    const need = ['name', 'email', 'password', 'phone', 'school', 'state', 'bank', 'account'];
    if (need.some((k) => !b[k]?.trim())) return fail(req, res, 'Fill in every field.');
    if (b.password.length < 10) return fail(req, res, 'Password needs at least 10 characters.');
    if (!/^\d{10}$/.test(b.account)) return fail(req, res, 'Account number must be 10 digits.');
    if (!STATES.includes(b.state)) return fail(req, res, 'Choose a state.');
    const email = b.email.trim().toLowerCase();
    if (one('SELECT 1 FROM teachers WHERE email=?', email)) return fail(req, res, 'That email is already registered. Log in instead.');
    let accountName;
    try { accountName = await pay.accountName(b.account, b.bank); }
    catch { return fail(req, res, 'We could not confirm that bank account. Check the number and bank.'); }
    const proof = keep(req.file, 'ids', ['jpg', 'png', 'pdf']);
    if (!proof) return fail(req, res, 'Proof must be a JPG, PNG or PDF.');
    const { lastInsertRowid } = run(
      'INSERT INTO teachers (name,email,pass,phone,school,state,id_file,bank_code,account_number,account_last4,account_name) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
      b.name.trim().slice(0, 80), email, hashPassword(b.password), b.phone.slice(0, 20), b.school.trim().slice(0, 100), b.state,
      proof, b.bank, b.account, b.account.slice(-4), accountName);
    req.saveSession({ csrf: req.session.csrf, teacher: Number(lastInsertRowid) });
    res.redirect('/pending');
  });

  app.get('/pending', teacherOnly, (req, res) => page(req, res, 'Account submitted', '<div class="panel"><p>Your details are waiting for verification. We will review your school proof and bank details.</p></div>'));
  app.get('/login', (req, res) => page(req, res, 'Teacher login', `<h1>Welcome back</h1><div class="panel">${form(req, '/login', field('Email', 'email', 'type="email" required') + field('Password', 'password', 'type="password" required'), 'Log in :)')}</div>`));
  app.post('/login', csrf, (req, res) => {
    const t = one("SELECT * FROM teachers WHERE email=? AND status='verified'", (req.body.email || '').trim().toLowerCase());
    if (!t || !checkPassword(req.body.password || '', t.pass)) return fail(req, res, 'Email or password is incorrect.', 401);
    req.saveSession({ csrf: req.session.csrf, teacher: t.id });
    res.redirect('/');
  });
  app.post('/logout', csrf, (req, res) => req.destroySession());

  app.get('/wishes/:id', (req, res) => {
    const w = liveWish(req.params.id);
    if (!w) return fail(req, res, 'That wish is not available.', 404);
    const gifts = q("SELECT id, donor_name, amount, anonymous, created FROM gifts WHERE wish_id=? AND status='paid' ORDER BY created DESC", w.id);
    const donations = gifts.map((g) => `<p>${esc(g.anonymous ? 'Someone kind' : g.donor_name)} gave ${naira(g.amount)}</p>`).join('');
    const methods = Array.isArray(w.allowed_fulfillment_methods) ? w.allowed_fulfillment_methods : ['platform_delivery','donor_delivery','direct_to_teacher'];
    const methodOptions = methods.map((m) => [m, ({platform_delivery:'ChalkWish purchases and delivers',donor_delivery:'I will deliver the gift myself',direct_to_teacher:'Send money directly to the teacher'})[m] || m]);
    page(req, res, w.title, `<a href="/">← All wishes</a><section class="hero"><p class="tag">${esc(w.category)} · ${esc(w.state)}</p><h1>${esc(w.title)}</h1><p>${esc(w.teacher)} · ${esc(w.school)}</p><p>${esc(w.story)}</p>${progress(w)}</section>
      <div class="panel"><h2>Make this wish happen</h2>${form(req, `/wishes/${w.id}/give`, field('Your name','name','required maxlength="60"') + field('Email','email','type="email" required') + field('Amount (₦)','amount','type="number" min="500" step="1" required') + select('How should this gift be fulfilled?','fulfillment_method',methodOptions) + '<label><input type="checkbox" name="anonymous" value="1"> Give anonymously</label>', 'Continue securely')}</div>
      <section><h2>Recent gifts</h2>${donations || '<p>Be the first to support this teacher.</p>'}</section>
      <details><summary>Report this wish</summary>${form(req, `/wishes/${w.id}/report`, field('What is wrong?','reason','required maxlength="300"'), 'Send report')}</details>`);
  });

  app.post('/wishes/:id/give', limit(20, 9e5), csrf, async (req, res) => {
    const w = liveWish(req.params.id);
    if (!w) return fail(req, res, 'That wish is not available.', 404);
    const amount = Math.round(Number(req.body.amount) * 100);
    const left = w.goal - w.raised;
    const name = req.body.name?.trim().slice(0, 60);
    const email = req.body.email?.trim();
    if (!name || !/^\S+@\S+\.\S+$/.test(email || '')) return fail(req, res, 'Enter your name and a valid email.');
    if (!(amount >= MIN_GIFT && amount <= left) || left <= 0) return fail(req, res, `Give between ${naira(MIN_GIFT)} and ${naira(Math.max(left, 0))}.`);
    const reference = `cw_${crypto.randomUUID()}`;
    run('INSERT INTO gifts (reference,wish_id,donor_name,donor_email,anonymous,amount) VALUES (?,?,?,?,?,?)',
      reference, w.id, name, email, req.body.anonymous ? 1 : 0, amount);
    try {
      res.redirect(303, await pay.initialize({ reference, email, amount, subaccount: w.subaccount, callback_url: `${config.baseUrl}/payment/callback` }));
    } catch (e) {
      console.error(e);
      fail(req, res, 'We could not reach the payment service. You have not been charged.', 502);
    }
  });

  app.get('/payment/callback', async (req, res) => {
    const gift = await settle(String(req.query.reference || ''));
    if (!gift) return fail(req, res, 'Unknown payment.', 404);
    page(req, res, 'Thank you', gift.status === 'paid'
      ? `<section class="hero"><h1>Thank you, ${esc(gift.donor_name)}.</h1><p>You gave ${naira(gift.amount)}.</p><a class="btn" href="/wishes/${gift.wish_id}">Back to the wish</a></section>`
      : `<div class="panel"><h2>Payment not confirmed yet</h2><p>If you were charged, this page will update once Paystack confirms. Do not pay again. Reference: ${esc(gift.reference)}</p></div>`);
  });

  if (config.demo) {
    app.get('/demo-checkout/:ref', (req, res) => page(req, res, 'Demo checkout',
      `<div class="panel"><h2>Demo checkout</h2><p>Live mode sends the giver to Paystack here.</p><a class="btn" href="/payment/callback?reference=${esc(req.params.ref)}">Pretend to pay</a></div>`));
  }

  app.post('/wishes/:id/report', limit(5, 36e5), csrf, (req, res) => {
    if (!liveWish(req.params.id) || !req.body.reason?.trim()) return fail(req, res, 'Could not send that report.');
    run('INSERT INTO reports (wish_id,reason) VALUES (?,?)', Number(req.params.id), req.body.reason.trim().slice(0, 300));
    page(req, res, 'Report sent', '<p class="panel">Thank you. We will look into it.</p>');
  });

  app.get('/rules', (req, res) => page(req, res, 'Rules and privacy', `<div class="panel"><h1>Rules and privacy</h1>
<p><strong>Teachers:</strong> ask only for what you need for your class or your work, tell the truth, never show or name pupils, and use gifts for the stated purpose.</p>
<p><strong>Givers:</strong> we check that a person teaches where they say. We cannot guarantee how a gift is spent. Gifts are voluntary and go straight to the teacher.</p>
<p><strong>Data:</strong> we keep your contact details, bank details needed for payment and your proof of employment. You can ask us to delete them.</p>
<p><em>Draft wording. Have a lawyer review it before launch.</em></p></div>`));

  app.get('/admin/login', (req, res) => page(req, res, 'Admin', `<h1>Admin</h1><div class="panel">${form(req, '/admin/login', field('Password', 'password', 'type="password" required'), 'Log in')}</div>`));
  app.post('/admin/login', limit(5, 9e5), csrf, (req, res) => {
    if (!safeEqual(req.body.password || '', config.adminPassword)) return fail(req, res, 'Wrong password.', 401);
    req.saveSession({ csrf: req.session.csrf, admin: true });
    res.redirect('/admin');
  });

  const decide = (kind, id) => `<div class="row">${['approve', 'reject'].map((a) => `<form method="post" action="/admin/${kind}/${id}/${a}"><input type="hidden" name="_csrf" value="__CSRF__"><button class="btn small">${a}</button></form>`).join('')}</div>`;
  app.get('/admin', adminOnly, (req, res) => {
    const teachers = q("SELECT * FROM teachers WHERE status='pending'");
    const wishes = q(`${WISH} WHERE w.status='pending' AND t.status='verified'`);
    const live = q(`${WISH} WHERE w.status='live'`);
    const reports = q('SELECT r.*, w.title FROM reports r JOIN wishes w ON w.id=r.wish_id ORDER BY r.id DESC LIMIT 50');
    const body = `<h1>Review</h1><h2>Teachers</h2>${teachers.map((t) => `<div class="panel"><h3>${esc(t.name)}</h3><p>${esc(t.school)}, ${esc(t.state)} · ${esc(t.phone)} · ${esc(t.email)}</p>
<p>Bank account name: <strong>${esc(t.account_name)}</strong> (ending ${t.account_last4})</p><p><a href="/admin/proof/${t.id}">View proof</a></p>${decide('teachers', t.id)}</div>`).join('') || '<p>None waiting.</p>'}
<h2>Wishes</h2>${wishes.map((w) => `<div class="panel"><h3>${esc(w.title)} (${naira(w.goal)})</h3><p>${esc(w.teacher)}: ${esc(w.story)}</p><video src="/media/${w.id}" controls width="280"></video>${decide('wishes', w.id)}</div>`).join('') || '<p>None waiting.</p>'}
<h2>Live</h2>${live.map((w) => `<div class="panel"><p>${esc(w.title)}</p><form method="post" action="/admin/wishes/${w.id}/close"><input type="hidden" name="_csrf" value="__CSRF__"><button class="btn small">Take down</button></form></div>`).join('') || '<p>None.</p>'}
<h2>Reports</h2>${reports.map((r) => `<p>${esc(r.title)}: ${esc(r.reason)}</p>`).join('') || '<p>None.</p>'}`;
    page(req, res, 'Admin', body.replaceAll('__CSRF__', req.session.csrf));
  });
  app.get('/admin/proof/:id', adminOnly, (req, res) => {
    const t = one('SELECT id_file FROM teachers WHERE id=?', req.params.id);
    if (!t) return res.sendStatus(404);
    res.sendFile(dir('ids', t.id_file));
  });
  app.post('/admin/teachers/:id/:action', adminOnly, csrf, async (req, res) => {
    const t = one("SELECT * FROM teachers WHERE id=? AND status='pending'", req.params.id);
    if (!t) return res.redirect('/admin');
    if (req.params.action === 'approve') {
      const code = await pay.subaccount({ school: `${t.name} (${t.school})`, bankCode: t.bank_code, accountNumber: t.account_number });
      // Full account number is no longer needed once Paystack holds it.
      run("UPDATE teachers SET status='verified', subaccount=?, account_number=NULL WHERE id=?", code, t.id);
    } else if (req.params.action === 'reject') {
      run("UPDATE teachers SET status='rejected', account_number=NULL WHERE id=?", t.id);
    }
    res.redirect('/admin');
  });
  app.post('/admin/wishes/:id/:action', adminOnly, csrf, (req, res) => {
    const to = { approve: ['pending', 'live'], reject: ['pending', 'rejected'], close: ['live', 'closed'] }[req.params.action];
    if (to) run('UPDATE wishes SET status=? WHERE id=? AND status=?', to[1], req.params.id, to[0]);
    res.redirect('/admin');
  });

  app.use((req, res) => fail(req, res, 'Page not found.', 404));
  app.use((err, req, res, _next) => {
    console.error(err);
    const tooBig = err.code === 'LIMIT_FILE_SIZE';
    res.status(tooBig ? 413 : 500).send(tooBig ? 'That file is over 50MB. Go back and choose a smaller one.' : 'Something went wrong. Please try again.');
  });
  app.locals.db = db;
  return app;
}
