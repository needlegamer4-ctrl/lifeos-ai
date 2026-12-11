import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebaseAdmin.ts';

export interface AuthenticatedRequest extends Request {
  user?: DecodedIdToken;
}

const ADMIN_EMAIL = 'needlegamer4@gmail.com';

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication token is empty.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    if (!decoded.email_verified) {
      res.status(403).json({ error: 'Please verify your email address before continuing.' });
      return;
    }
    req.user = decoded;
    next();
  } catch (error) {
    console.error('Firebase token verification error:', error);
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
  }
}

export function requireAdmin(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): void {
  if (!req.user || req.user.email !== ADMIN_EMAIL || !req.user.email_verified) {
    res.status(403).json({ error: 'Administrator privileges required.' });
    return;
  }
  next();
}

export function rateLimitAI(maxPerMinute = 30) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const uid = req.user?.uid ?? req.ip ?? 'anonymous';
    const now = Date.now();
    const bucket = rateBuckets.get(uid);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(uid, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }
    if (bucket.count >= maxPerMinute) {
      res.status(429).json({
        error: 'AI request rate limit reached. Please wait a minute before sending another request.',
      });
      return;
    }
    bucket.count += 1;
    next();
  };
}
