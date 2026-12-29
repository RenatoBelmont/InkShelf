/**
 * Vault encryption, all in Web Crypto:
 * - a random 256-bit AES-GCM data key encrypts each item (a fresh 96-bit IV per write,
 *   the item id as additional data, so a file cannot be swapped for another);
 * - the data key is stored wrapped twice: with a key derived from the password
 *   (PBKDF2-SHA-256, 600 000 rounds) and with one derived from the recovery key.
 * Nothing secret is ever written in the clear, and a wrong password fails the GCM check.
 */
const enc = new TextEncoder();
const dec = new TextDecoder();
const subtle = crypto.subtle;
export const PW_ROUNDS = 600_000;
const REC_ROUNDS = 100_000; // the recovery key is random, so fewer rounds are enough

export const b64 = (buf) => {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(s);
};
export const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

async function kek(secret, salt, rounds) {
  const base = await subtle.importKey('raw', enc.encode(secret), 'PBKDF2', false, ['deriveKey']);
  return subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, base, { name: 'AES-GCM', length: 256 }, false, ['wrapKey', 'unwrapKey']);
}
async function wrap(key, secret, rounds) {
  const salt = rand(16);
  const iv = rand(12);
  const ct = await subtle.wrapKey('raw', key, await kek(secret, salt, rounds), { name: 'AES-GCM', iv });
  return { salt: b64(salt), iv: b64(iv), ct: b64(ct), rounds };
}
async function unwrap(w, secret) {
  const k = await kek(secret, unb64(w.salt), w.rounds);
  return subtle.unwrapKey('raw', unb64(w.ct), k, { name: 'AES-GCM', iv: unb64(w.iv) }, { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt', 'wrapKey']);
}

/** Recovery keys look like 7KQ2-M9XD-…: 24 symbols of a 32-letter alphabet with no 0/O or 1/I (120 bits). */
const ALPHA = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export function newRecoveryKey() {
  const r = rand(24);
  const s = [...r].map((b) => ALPHA[b & 31]).join('');
  return s.match(/.{4}/g).join('-');
}
/** Accepts the key typed with spaces, lower case or without dashes. */
export const normRecovery = (s) => String(s || '').toUpperCase().replace(/[^0-9A-Z]/g, '');

/** Creates a new vault: returns the meta to store, the data key and the recovery key to show once. */
export async function createVault(password, hint = '') {
  const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt', 'wrapKey']);
  const recovery = newRecoveryKey();
  const meta = { v: 1, created: Date.now(), hint: hint || '', pw: await wrap(key, password, PW_ROUNDS), rec: await wrap(key, normRecovery(recovery), REC_ROUNDS) };
  return { meta, key, recovery };
}

/** The data key, or null when the password is wrong. */
export async function openWithPassword(meta, password) {
  try {
    return await unwrap(meta.pw, password);
  } catch {
    return null;
  }
}
export async function openWithRecovery(meta, recovery) {
  try {
    return await unwrap(meta.rec, normRecovery(recovery));
  } catch {
    return null;
  }
}
export async function rewrapPassword(meta, key, password, hint = meta.hint) {
  return { ...meta, hint: hint || '', pw: await wrap(key, password, PW_ROUNDS) };
}
export async function rewrapRecovery(meta, key) {
  const recovery = newRecoveryKey();
  return { meta: { ...meta, rec: await wrap(key, normRecovery(recovery), REC_ROUNDS) }, recovery };
}

export async function encryptItem(key, id, obj) {
  const iv = rand(12);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(id) }, key, enc.encode(JSON.stringify(obj)));
  return { iv: b64(iv), ct: b64(ct) };
}
export async function decryptItem(key, id, blob) {
  const pt = await subtle.decrypt({ name: 'AES-GCM', iv: unb64(blob.iv), additionalData: enc.encode(id) }, key, unb64(blob.ct));
  return JSON.parse(dec.decode(pt));
}

/** A rough 0–4 strength score and a word for it. */
export function strength(pw) {
  if (!pw) return { score: 0, label: '' };
  let pool = 0;
  if (/[a-z]/.test(pw)) pool += 26;
  if (/[A-Z]/.test(pw)) pool += 26;
  if (/\d/.test(pw)) pool += 10;
  if (/[^a-zA-Z0-9]/.test(pw)) pool += 33;
  const uniq = new Set(pw).size;
  const bits = Math.min(pw.length, uniq * 2) * Math.log2(pool || 1);
  const score = bits < 28 ? 0 : bits < 40 ? 1 : bits < 56 ? 2 : bits < 72 ? 3 : 4;
  return { score, label: ['Muito fraca', 'Fraca', 'Razoável', 'Boa', 'Forte'][score] };
}
