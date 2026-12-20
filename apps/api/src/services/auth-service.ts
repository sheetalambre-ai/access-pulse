import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { env } from '../config/env.js';
import type { StorageBundle } from '../storage/index.js';
import type { StoredUserAccount } from '../storage/types.js';
import { ServiceError } from './errors.js';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  displayName: string;
}

interface SignedTokenPayload {
  uid: string;
  email: string;
  displayName: string;
  iat: number;
  exp: number;
}

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

let cachedFallbackSecret: string | null = null;

function resolveAuthSecret(dataDir?: string): string {
  if (env.AUTH_SECRET && env.AUTH_SECRET.trim().length >= 16) {
    return env.AUTH_SECRET.trim();
  }
  const secretFile = path.join(dataDir ?? env.LOCAL_DATA_DIR, '.auth-secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    fs.mkdirSync(path.dirname(secretFile), { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { encoding: 'utf-8', mode: 0o600 });
    return generated;
  } catch {
    if (!cachedFallbackSecret) {
      cachedFallbackSecret = crypto.randomBytes(32).toString('hex');
    }
    return cachedFallbackSecret;
  }
}

export function hashPassword(password: string, salt = crypto.randomBytes(16).toString('hex')): {
  passwordHash: string;
  salt: string;
} {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { passwordHash: hash, salt };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHash, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function signSessionToken(
  user: AuthenticatedUser,
  options?: { dataDir?: string; nowMs?: number; ttlMs?: number },
): { token: string; expiresAt: string } {
  const nowMs = options?.nowMs ?? Date.now();
  const expMs = nowMs + (options?.ttlMs ?? SESSION_TTL_MS);
  const payload: SignedTokenPayload = {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    iat: nowMs,
    exp: expMs,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const secret = resolveAuthSecret(options?.dataDir);
  const signature = crypto
    .createHmac('sha256', secret)
    .update(`v1.${encodedPayload}`)
    .digest('base64url');

  return {
    token: `v1.${encodedPayload}.${signature}`,
    expiresAt: new Date(expMs).toISOString(),
  };
}

export function verifySessionToken(
  token: string,
  options?: { dataDir?: string; nowMs?: number },
): AuthenticatedUser | null {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;
  const encodedPayload = parts[1]!;
  const providedSig = parts[2]!;

  const secret = resolveAuthSecret(options?.dataDir);
  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(`v1.${encodedPayload}`)
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf-8');
  const b = Buffer.from(expectedSig, 'utf-8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf-8'),
    ) as SignedTokenPayload;
    const nowMs = options?.nowMs ?? Date.now();
    if (!parsed.uid || !parsed.email || typeof parsed.exp !== 'number' || parsed.exp <= nowMs) {
      return null;
    }
    return {
      uid: parsed.uid,
      email: parsed.email,
      displayName: parsed.displayName || parsed.email,
    };
  } catch {
    return null;
  }
}

export async function registerContributor(
  input: { email: string; password: string; displayName: string },
  storage: StorageBundle,
  options?: { dataDir?: string },
): Promise<{ user: AuthenticatedUser; token: string; expiresAt: string }> {
  if (!storage.repo.getUserByEmail || !storage.repo.createUser) {
    throw new ServiceError('User storage is not available.', 500, 'AUTH_STORAGE_UNAVAILABLE');
  }

  const email = input.email.trim().toLowerCase();
  const displayName = input.displayName.trim();
  const existing = await storage.repo.getUserByEmail(email);
  if (existing) {
    throw new ServiceError(
      'An account with this email already exists. Please sign in instead.',
      409,
      'EMAIL_EXISTS',
    );
  }

  const { passwordHash, salt } = hashPassword(input.password);
  const uid = `usr_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const account: StoredUserAccount = {
    uid,
    email,
    displayName,
    passwordHash,
    salt,
    createdAt: new Date().toISOString(),
  };

  await storage.repo.createUser(account);
  const user: AuthenticatedUser = { uid, email, displayName };
  const signed = signSessionToken(user, { dataDir: options?.dataDir });
  return { user, ...signed };
}

export async function loginContributor(
  input: { email: string; password: string },
  storage: StorageBundle,
  options?: { dataDir?: string },
): Promise<{ user: AuthenticatedUser; token: string; expiresAt: string }> {
  if (!storage.repo.getUserByEmail) {
    throw new ServiceError('User storage is not available.', 500, 'AUTH_STORAGE_UNAVAILABLE');
  }

  const email = input.email.trim().toLowerCase();
  const existing = await storage.repo.getUserByEmail(email);
  if (!existing || !verifyPassword(input.password, existing.salt, existing.passwordHash)) {
    throw new ServiceError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  const user: AuthenticatedUser = {
    uid: existing.uid,
    email: existing.email,
    displayName: existing.displayName,
  };
  const signed = signSessionToken(user, { dataDir: options?.dataDir });
  return { user, ...signed };
}

export async function authenticateRequest(
  req: FastifyRequest,
  storage: StorageBundle,
  options?: { dataDir?: string },
): Promise<AuthenticatedUser | null> {
  const header = req.headers.authorization;
  if (!header || !header.toLowerCase().startsWith('bearer ')) return null;
  const rawToken = header.slice(7).trim();
  if (!rawToken) return null;

  const decoded = verifySessionToken(rawToken, { dataDir: options?.dataDir });
  if (!decoded) return null;

  if (storage.repo.getUserByUid) {
    const stored = await storage.repo.getUserByUid(decoded.uid);
    if (!stored) return null;
    return {
      uid: stored.uid,
      email: stored.email,
      displayName: stored.displayName,
    };
  }
  return decoded;
}

export async function requireAuth(
  req: FastifyRequest,
  reply: FastifyReply,
  storage: StorageBundle,
  options?: { dataDir?: string },
): Promise<AuthenticatedUser | null> {
  const user = await authenticateRequest(req, storage, options);
  if (!user) {
    await reply.code(401).send({
      error: 'Authentication required. Please sign in to continue.',
      code: 'AUTH_REQUIRED',
    });
    return null;
  }
  return user;
}
