import { createHmac } from 'node:crypto';
import jwt, { type JwtPayload } from 'jsonwebtoken';

function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET environment variable is required');
  return secret;
}

// Access is bound to the current code. Changing a code invalidates previously
// issued cookies without putting the code itself in the token or URL.
function accessVersion(mapId: string, accessCode: string): string {
  return createHmac('sha256', getJwtSecret())
    .update(mapId).update('\0').update(accessCode).digest('hex');
}

export function generateMapAccessToken(mapId: string, accessCode: string): string {
  return jwt.sign(
    { mapId, purpose: 'grid-map-access', accessVersion: accessVersion(mapId, accessCode) },
    getJwtSecret(),
    { expiresIn: '7d', algorithm: 'HS256' },
  );
}

export function verifyMapAccessToken(token: string, mapId: string, accessCode: string): boolean {
  try {
    const payload = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    return typeof payload !== 'string' &&
      (payload as JwtPayload).mapId === mapId &&
      (payload as JwtPayload).purpose === 'grid-map-access' &&
      (payload as JwtPayload).accessVersion === accessVersion(mapId, accessCode);
  } catch {
    return false;
  }
}
