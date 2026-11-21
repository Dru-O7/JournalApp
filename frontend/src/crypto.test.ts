import { describe, expect, it } from 'vitest';
import {
  createRecovery,
  decryptDraft,
  decryptEntry,
  encryptDraft,
  deriveKeys,
  deriveRecoveryKeys,
  encryptEntry,
  generateDataKey,
  generateRecoveryCode,
  normaliseRecoveryCode,
  passwordProblem,
  unwrapDataKey,
  wrapDataKey,
} from './crypto';

// Lower iteration count keeps the suite fast; the derivation logic is identical.
const IT = 1000;

describe('key derivation', () => {
  it('is deterministic, case-insensitive in the username, and separates auth from encryption', async () => {
    const a = await deriveKeys('Alice', 'correct horse battery', IT);
    const b = await deriveKeys('alice', 'correct horse battery', IT);
    expect(a.authKey).toMatch(/^[0-9a-f]{64}$/);
    expect(a.authKey).toBe(b.authKey);
    expect((await deriveKeys('alice', 'other password!!', IT)).authKey).not.toBe(a.authKey);
    expect((await deriveKeys('bob', 'correct horse battery', IT)).authKey).not.toBe(a.authKey);
  });

  it('never exposes the key-encryption key', async () => {
    const { kek } = await deriveKeys('alice', 'correct horse battery', IT);
    expect(kek.extractable).toBe(false);
  });
});

describe('data key wrapping', () => {
  it('unwraps with the right password and fails with the wrong one', async () => {
    const dek = await generateDataKey();
    const right = await deriveKeys('alice', 'correct horse battery', IT);
    const wrapped = await wrapDataKey(dek, right.kek);

    const unwrapped = await unwrapDataKey(wrapped, right.kek);
    expect(unwrapped.extractable).toBe(false);

    const wrong = await deriveKeys('alice', 'wrong password!!', IT);
    await expect(unwrapDataKey(wrapped, wrong.kek)).rejects.toThrow();
  });

  it('re-wrapping on password change keeps old entries readable', async () => {
    const dek = await generateDataKey();
    const oldKeys = await deriveKeys('alice', 'old password 123', IT);
    const wrappedOld = await wrapDataKey(dek, oldKeys.kek);
    const live = await unwrapDataKey(wrappedOld, oldKeys.kek);
    const entry = await encryptEntry(live, 'e1', { title: 'T', content: 'C', rating: 4, feelings: ['Proud'] });

    // password change: unwrap (extractable) with old KEK, wrap with new KEK
    const extractable = await unwrapDataKey(wrappedOld, oldKeys.kek, true);
    const newKeys = await deriveKeys('alice2', 'new password 456', IT);
    const wrappedNew = await wrapDataKey(extractable, newKeys.kek);
    const liveNew = await unwrapDataKey(wrappedNew, newKeys.kek);

    expect(await decryptEntry(liveNew, 'e1', entry.ciphertext, entry.iv)).toEqual({
      title: 'T',
      content: 'C',
      rating: 4,
      feelings: ['Proud'],
    });
  });
});

describe('entry encryption', () => {
  it('round-trips, hides the plaintext, and uses a fresh IV each time', async () => {
    const dek = await generateDataKey();
    const plain = { title: 'Dear diary', content: 'A secret thought 🌙', rating: 2 as const, feelings: ['Anxious', 'Tired'] };
    const a = await encryptEntry(dek, 'id-1', plain);
    const b = await encryptEntry(dek, 'id-1', plain);
    expect(a.ciphertext).not.toContain('secret');
    expect(atob(a.ciphertext)).not.toContain('secret');
    expect(a.iv).not.toBe(b.iv);
    expect(await decryptEntry(dek, 'id-1', a.ciphertext, a.iv)).toEqual(plain);
  });

  it('ignores unknown feelings, invalid ratings and the old sentiment field', async () => {
    const dek = await generateDataKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const raw = JSON.stringify({ t: 't', c: 'c', s: 'HAPPY', r: 7, f: ['Tired', 'Made-up', 'Proud', 'Tired'] });
    const ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode('journal-app/entry/v1/id-1') },
      dek,
      new TextEncoder().encode(raw),
    );
    const b64 = (b: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(b)));
    expect(await decryptEntry(dek, 'id-1', b64(ct), b64(iv))).toEqual({ title: 't', content: 'c', rating: null, feelings: ['Proud', 'Tired'] });
  });

  it('rejects ciphertext moved to another entry id (server cannot swap entries)', async () => {
    const dek = await generateDataKey();
    const a = await encryptEntry(dek, 'id-1', { title: 't', content: 'c', rating: null, feelings: [] });
    await expect(decryptEntry(dek, 'id-2', a.ciphertext, a.iv)).rejects.toThrow();
  });

  it('rejects tampered ciphertext', async () => {
    const dek = await generateDataKey();
    const a = await encryptEntry(dek, 'id-1', { title: 't', content: 'c', rating: null, feelings: [] });
    const bytes = Uint8Array.from(atob(a.ciphertext), (c) => c.charCodeAt(0));
    bytes[0] ^= 1;
    const tampered = btoa(String.fromCharCode(...bytes));
    await expect(decryptEntry(dek, 'id-1', tampered, a.iv)).rejects.toThrow();
  });

  it("another user's key cannot decrypt", async () => {
    const mine = await generateDataKey();
    const theirs = await generateDataKey();
    const a = await encryptEntry(mine, 'id-1', { title: 't', content: 'c', rating: null, feelings: [] });
    await expect(decryptEntry(theirs, 'id-1', a.ciphertext, a.iv)).rejects.toThrow();
  });
});

describe('password rules', () => {
  it('requires length and rejects passwords containing the username', () => {
    expect(passwordProblem('short', 'alice')).not.toBeNull();
    expect(passwordProblem('alice-is-great', 'alice')).not.toBeNull();
    expect(passwordProblem('a long passphrase', 'alice')).toBeNull();
  });
});

describe('draft encryption', () => {
  it('round-trips for its owner only, and cannot pass as an entry', async () => {
    const dek = await generateDataKey();
    const plain = { title: 'Half-written', content: 'not saved yet', rating: 3 as const, feelings: ['Tired'] };
    const d = await encryptDraft(dek, 'user-1', plain);
    expect(atob(d.ciphertext)).not.toContain('not saved');
    expect(await decryptDraft(dek, 'user-1', d.ciphertext, d.iv)).toEqual(plain);
    await expect(decryptDraft(dek, 'user-2', d.ciphertext, d.iv)).rejects.toThrow();
    await expect(decryptEntry(dek, 'user-1', d.ciphertext, d.iv)).rejects.toThrow();
  });
});

describe('recovery code', () => {
  it('is 8 groups of 4 unambiguous characters and different every time', () => {
    const a = generateRecoveryCode();
    expect(a).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){7}[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(generateRecoveryCode()).not.toBe(a);
  });

  it('forgives case, spaces, dashes and look-alike letters, and rejects anything else', () => {
    const code = '7K3M-Q9TB-0000-1111-ABCD-EFGH-JKMN-PQRS';
    expect(normaliseRecoveryCode(' 7k3m q9tb oooo iLiI abcd efgh jkmn pqrs ')).toBe(normaliseRecoveryCode(code));
    expect(normaliseRecoveryCode('7K3M-Q9TB')).toBeNull();
    expect(normaliseRecoveryCode(code.replace('A', 'U'))).toBeNull();
  });

  it('unwraps the same data key as the password, and a wrong code cannot', async () => {
    const dek = await generateDataKey();
    const entry = await encryptEntry(dek, 'e1', { title: 'T', content: 'kept', rating: null, feelings: [] });
    const { code, recovery } = await createRecovery(dek);

    const { authKey, kek } = await deriveRecoveryKeys(code.toLowerCase());
    expect(authKey).toBe(recovery.authKey);
    const recovered = await unwrapDataKey(recovery, kek);
    expect((await decryptEntry(recovered, 'e1', entry.ciphertext, entry.iv)).content).toBe('kept');

    const wrong = await deriveRecoveryKeys(generateRecoveryCode());
    await expect(unwrapDataKey(recovery, wrong.kek)).rejects.toThrow();
  });
});
