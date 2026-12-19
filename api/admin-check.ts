import type { VercelRequest, VercelResponse } from '@vercel/node';
import crypto from 'node:crypto';

function safeComparePassword(provided: string, expected: string): boolean {
  const hashA = crypto.createHash('sha256').update(provided, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(expected, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function parseJsonBody(body: unknown): Record<string, unknown> {
  if (!body) return {};
  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }
  if (typeof body === 'object') {
    return body as Record<string, unknown>;
  }
  return {};
}

export default function handler(req: VercelRequest, res: VercelResponse): void {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method not allowed' });
    return;
  }

  const expectedPassword = process.env.ADMIN_PASSWORD;
  if (!expectedPassword || expectedPassword.trim().length === 0) {
    res.status(500).json({ ok: false, error: 'ADMIN_PASSWORD is not configured on server' });
    return;
  }

  const payload = parseJsonBody(req.body);
  const providedPassword = typeof payload.password === 'string' ? payload.password : '';

  if (!providedPassword) {
    res.status(200).json({ ok: false });
    return;
  }

  const ok = safeComparePassword(providedPassword, expectedPassword);
  res.status(200).json({ ok });
}
