import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(crypto.scrypt);

export async function hashPassword(plain: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(plain, salt, 64)) as Buffer;
  return `$scrypt$n=16384,r=8,p=1$${salt}$${derived.toString('hex')}`;
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  if (!hash.startsWith('$scrypt$')) return false;
  const parts = hash.split('$');
  if (parts.length !== 5) return false;
  const salt = parts[3];
  const expectedHex = parts[4];
  if (!salt || !expectedHex) return false;
  const derived = (await scryptAsync(plain, salt, 64)) as Buffer;
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(derived, expectedBuf);
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function signHmacHex(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function verifyHmacHex(payload: string, signatureHex: string, secret: string): boolean {
  const expected = signHmacHex(payload, secret);
  if (expected.length !== signatureHex.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected, 'utf8'), Buffer.from(signatureHex, 'utf8'));
}
