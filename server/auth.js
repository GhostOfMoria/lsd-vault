// Band member accounts and sign-in sessions.
import crypto from 'node:crypto';
import { fail, parseCookies } from './util.js';

const COOKIE = 'vault_sid';
const MAX_AGE_MS = 30 * 864e5;
const DUMMY = { salt: '00', hash: '00'.repeat(64) };

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

export function checkPassword(password, user) {
  const u = user || DUMMY;
  const h = crypto.scryptSync(String(password), u.salt, 64);
  return crypto.timingSafeEqual(h, Buffer.from(u.hash, 'hex')) && !!user;
}

export function validatePassword(pw) {
  if (typeof pw !== 'string' || pw.length < 10) fail(400, 'Use at least 10 characters for the password.');
  if (pw.length > 200) fail(400, 'That password is too long.');
}

function setCookie(res, value, maxAgeSec, secure) {
  res.setHeader('Set-Cookie', `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure ? '; Secure' : ''}`);
}

export function startSession(db, res, user, secure) {
  const sid = crypto.randomBytes(32).toString('base64url');
  db.data.sessions[sid] = { userId: user.id, created: Date.now(), seen: Date.now() };
  db.save();
  setCookie(res, sid, MAX_AGE_MS / 1000, secure);
}

export function sessionUser(db, req) {
  const sid = parseCookies(req.headers.cookie)[COOKIE];
  if (!sid || !Object.hasOwn(db.data.sessions, sid)) return null;
  const s = db.data.sessions[sid];
  const now = Date.now();
  if (now - s.seen > MAX_AGE_MS) { delete db.data.sessions[sid]; db.save(); return null; }
  if (now - s.seen > 3_600_000) { s.seen = now; db.save(); }
  return db.data.users.find(u => u.id === s.userId) || null;
}

export function endSession(db, req, res, secure) {
  const sid = parseCookies(req.headers.cookie)[COOKIE];
  if (sid && Object.hasOwn(db.data.sessions, sid)) { delete db.data.sessions[sid]; db.save(); }
  setCookie(res, '', 0, secure);
}

export function endUserSessions(db, userId, keepSid) {
  for (const [sid, s] of Object.entries(db.data.sessions)) if (s.userId === userId && sid !== keepSid) delete db.data.sessions[sid];
  db.save();
}

export const currentSid = req => parseCookies(req.headers.cookie)[COOKIE];

// At most 8 wrong passwords per address and email in 15 minutes.
const attempts = new Map();
export function throttle(key) {
  const now = Date.now();
  const recent = (attempts.get(key) || []).filter(t => now - t < 15 * 60_000);
  if (recent.length >= 8) fail(429, 'Too many tries. Wait 15 minutes and try again.');
  return {
    failed() { recent.push(now); attempts.set(key, recent); },
    ok() { attempts.delete(key); }
  };
}

export const publicUser = u => ({ id: u.id, name: u.name, email: u.email, role: u.role, createdAt: u.createdAt });
