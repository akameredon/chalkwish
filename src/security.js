import crypto from 'node:crypto';
import fs from 'node:fs';

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `${salt.toString('hex')}:${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
export function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  return crypto.timingSafeEqual(crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}
export function safeEqual(a, b) {
  const h = (v) => crypto.createHash('sha256').update(String(v)).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}

const hmac = (secret, v) => crypto.createHmac('sha256', secret).update(v).digest('base64url');

// Signed, expiring cookie session. Every visitor gets one so forms can carry a CSRF token.
export function sessions(secret, secure) {
  return (req, res, next) => {
    const raw = /(?:^|;\s*)cw=([^;]+)/.exec(req.headers.cookie || '')?.[1] || '';
    const [body, sig] = raw.split('.');
    let s = null;
    if (body && sig && safeEqual(sig, hmac(secret, body))) {
      const parsed = JSON.parse(Buffer.from(body, 'base64url'));
      if (parsed.exp > Date.now()) s = parsed;
    }
    const save = (data) => {
      const b = Buffer.from(JSON.stringify({ ...data, exp: Date.now() + 7 * 864e5 })).toString('base64url');
      res.cookie('cw', `${b}.${hmac(secret, b)}`, { httpOnly: true, sameSite: 'lax', secure, maxAge: 7 * 864e5, encode: String });
      req.session = data;
    };
    req.saveSession = save;
    if (s) req.session = s;
    else save({ csrf: crypto.randomBytes(18).toString('base64url') });
    next();
  };
}

export function csrf(req, res, next) {
  if (safeEqual(req.body?._csrf || '', req.session.csrf)) return next();
  res.status(403).send('This form expired. Go back, reload the page and try again.');
}

// In-memory limiter: fine for one PM2 instance.
export function limit(max, windowMs) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const list = (hits.get(req.ip) || []).filter((t) => now - t < windowMs);
    if (list.length >= max) return res.status(429).send('Too many attempts. Please wait a few minutes.');
    list.push(now);
    hits.set(req.ip, list);
    next();
  };
}

// Check file contents, not the name or the browser-supplied type.
export function sniff(file) {
  const buf = Buffer.alloc(12);
  const fd = fs.openSync(file, 'r');
  fs.readSync(fd, buf, 0, 12, 0);
  fs.closeSync(fd);
  if (buf.toString('latin1', 4, 8) === 'ftyp') return 'mp4'; // mp4 and mov
  if (buf.readUInt32BE(0) === 0x1a45dfa3) return 'webm';
  if (buf.readUInt16BE(0) === 0xffd8) return 'jpg';
  if (buf.readUInt32BE(0) === 0x89504e47) return 'png';
  if (buf.toString('latin1', 0, 4) === '%PDF') return 'pdf';
  return null;
}
