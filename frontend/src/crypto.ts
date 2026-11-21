/**
 * Client-side encryption. Nothing in this file talks to the network.
 *
 *   password ──PBKDF2-SHA256 (600k, salt = app + username)──▶ master key
 *   master key ──HKDF "auth"──▶ authKey   (sent to the server, which stores only bcrypt(authKey))
 *   master key ──HKDF "kek" ──▶ KEK       (never leaves the browser)
 *   KEK wraps a random 256-bit data key (DEK); the server stores only the wrapped DEK.
 *   DEK encrypts each entry with AES-256-GCM, binding the entry id as associated data.
 *
 *   An optional recovery code (160 random bits) wraps the same DEK through its own HKDF-derived key,
 *   so a forgotten password can be reset without the server ever holding a usable key.
 *
 * The server and database therefore never hold anything that decrypts journal entries.
 * Consequence: a user who forgets their password and has no recovery code loses their entries.
 */

import { isRating, normaliseFeelings, type Rating } from './mood';

export const KDF_ITERATIONS = 600_000;
const enc = new TextEncoder();
const dec = new TextDecoder();
const subtle = globalThis.crypto.subtle;

export interface EntryPlaintext {
  title: string;
  content: string;
  rating: Rating | null;
  feelings: string[];
}

export interface DerivedKeys {
  /** 64 lowercase hex chars; proves knowledge of the password without revealing it. */
  authKey: string;
  /** Key-encryption key; wraps/unwraps the data key. Non-extractable. */
  kek: CryptoKey;
}

export interface WrappedKey {
  wrappedKey: string;
  wrappedKeyIv: string;
}

// ---------- encoding helpers ----------

export function toBase64(bytes: ArrayBuffer | Uint8Array): string {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let s = '';
  for (let i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]);
  return btoa(s);
}

export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const s = atob(b64);
  const u8 = new Uint8Array(new ArrayBuffer(s.length));
  for (let i = 0; i < s.length; i++) u8[i] = s.charCodeAt(i);
  return u8;
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomIv(): Uint8Array<ArrayBuffer> {
  return globalThis.crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
}

// ---------- key derivation ----------

const hkdf = (info: string) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode(info) });

export async function deriveKeys(username: string, password: string, iterations = KDF_ITERATIONS): Promise<DerivedKeys> {
  const passwordKey = await subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const master = await subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(`journal-app/v1/${username.toLowerCase()}`), iterations },
    passwordKey,
    256,
  );
  const hkdfBase = await subtle.importKey('raw', master, 'HKDF', false, ['deriveBits', 'deriveKey']);

  const authKey = toHex(await subtle.deriveBits(hkdf('journal-app/auth'), hkdfBase, 256));
  const kek = await subtle.deriveKey(hkdf('journal-app/kek'), hkdfBase, { name: 'AES-GCM', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);
  return { authKey, kek };
}

// ---------- data key ----------

const DEK_AAD = enc.encode('journal-app/dek/v1');

/** A fresh data key. Extractable only so that it can be wrapped once; use the unwrapped (non-extractable) copy afterwards. */
export function generateDataKey(): Promise<CryptoKey> {
  return subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
}

export async function wrapDataKey(dataKey: CryptoKey, kek: CryptoKey): Promise<WrappedKey> {
  const iv = randomIv();
  const wrapped = await subtle.wrapKey('raw', dataKey, kek, { name: 'AES-GCM', iv, additionalData: DEK_AAD });
  return { wrappedKey: toBase64(wrapped), wrappedKeyIv: toBase64(iv) };
}

/** Throws if the password (and hence the KEK) is wrong: AES-GCM authentication fails. */
export function unwrapDataKey(w: WrappedKey, kek: CryptoKey, extractable = false): Promise<CryptoKey> {
  return subtle.unwrapKey(
    'raw',
    fromBase64(w.wrappedKey),
    kek,
    { name: 'AES-GCM', iv: fromBase64(w.wrappedKeyIv), additionalData: DEK_AAD },
    { name: 'AES-GCM', length: 256 },
    extractable,
    ['encrypt', 'decrypt'],
  );
}

// ---------- recovery code ----------

/** Crockford base32: no I, L, O or U, so the code is easy to read back and type. */
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const RECOVERY_CHARS = 32; // 160 bits

export interface RecoveryKey {
  authKey: string;
  wrappedKey: string;
  wrappedKeyIv: string;
}

/** A new random code, shown as 8 groups of 4 characters, e.g. 7K3M-…. */
export function generateRecoveryCode(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(20));
  let out = '';
  let value = 0;
  let bits = 0;
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  return out.match(/.{4}/g)!.join('-');
}

/** Canonical form of a typed code (case, spaces, dashes and look-alike letters forgiven), or null if invalid. */
export function normaliseRecoveryCode(input: string): string | null {
  const s = input.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return s.length === RECOVERY_CHARS && [...s].every((c) => CROCKFORD.includes(c)) ? s : null;
}

/** The two keys a recovery code yields: one proves it to the server, the other wraps the data key. */
export async function deriveRecoveryKeys(code: string): Promise<DerivedKeys> {
  const normalised = normaliseRecoveryCode(code);
  if (!normalised) throw new Error('That is not a valid recovery code.');
  // The code is already high-entropy, so no slow password hashing is needed.
  const base = await subtle.importKey('raw', enc.encode(normalised), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const authKey = toHex(await subtle.deriveBits(hkdf('journal-app/recovery-auth'), base, 256));
  const kek = await subtle.deriveKey(hkdf('journal-app/recovery-kek'), base, { name: 'AES-GCM', length: 256 }, false, [
    'wrapKey',
    'unwrapKey',
  ]);
  return { authKey, kek };
}

/** Makes a new code for an extractable data key: the code to show once, and what the server stores. */
export async function createRecovery(dataKey: CryptoKey): Promise<{ code: string; recovery: RecoveryKey }> {
  const code = generateRecoveryCode();
  const { authKey, kek } = await deriveRecoveryKeys(code);
  return { code, recovery: { authKey, ...(await wrapDataKey(dataKey, kek)) } };
}

// ---------- entries ----------

const entryAad = (entryId: string) => enc.encode(`journal-app/entry/v1/${entryId}`);
const draftAad = (userId: string) => enc.encode(`journal-app/draft/v1/${userId}`);

async function seal(dataKey: CryptoKey, aad: Uint8Array<ArrayBuffer>, entry: EntryPlaintext) {
  const iv = randomIv();
  const ct = await subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad },
    dataKey,
    enc.encode(JSON.stringify({ t: entry.title, c: entry.content, r: entry.rating, f: entry.feelings })),
  );
  return { ciphertext: toBase64(ct), iv: toBase64(iv) };
}

async function unseal(dataKey: CryptoKey, aad: Uint8Array<ArrayBuffer>, ciphertext: string, iv: string): Promise<EntryPlaintext> {
  const pt = await subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv), additionalData: aad }, dataKey, fromBase64(ciphertext));
  const o = JSON.parse(dec.decode(pt)) as { t?: unknown; c?: unknown; r?: unknown; f?: unknown };
  return {
    title: typeof o.t === 'string' ? o.t : '',
    content: typeof o.c === 'string' ? o.c : '',
    rating: isRating(o.r) ? o.r : null,
    feelings: normaliseFeelings(o.f),
  };
}

export function encryptEntry(dataKey: CryptoKey, entryId: string, entry: EntryPlaintext) {
  return seal(dataKey, entryAad(entryId), entry);
}

/** Throws if the ciphertext was modified or moved to another entry id. */
export function decryptEntry(dataKey: CryptoKey, entryId: string, ciphertext: string, iv: string): Promise<EntryPlaintext> {
  return unseal(dataKey, entryAad(entryId), ciphertext, iv);
}

/** Unsaved editor drafts kept in this browser; bound to the user so they only open for their owner. */
export function encryptDraft(dataKey: CryptoKey, userId: string, entry: EntryPlaintext) {
  return seal(dataKey, draftAad(userId), entry);
}

export function decryptDraft(dataKey: CryptoKey, userId: string, ciphertext: string, iv: string): Promise<EntryPlaintext> {
  return unseal(dataKey, draftAad(userId), ciphertext, iv);
}

// ---------- password rules ----------

export const MIN_PASSWORD_LENGTH = 10;

export function passwordProblem(password: string, username: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters.`;
  if (password.toLowerCase().includes(username.toLowerCase()) && username.length >= 3)
    return 'Your password should not contain your username.';
  return null;
}
