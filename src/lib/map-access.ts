import jwt, { JwtPayload } from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET;

function getJwtSecret(): string {
  if (!JWT_SECRET) {
    throw new Error('JWT_SECRET environment variable is required');
  }

  return JWT_SECRET;
}

export function generateMapAccessToken(mapId: string): string {
  return jwt.sign(
    { mapId, purpose: 'grid-map-access' },
    getJwtSecret(),
    { expiresIn: '7d' }
  );
}

export function verifyMapAccessToken(token: string, mapId: string): boolean {
  try {
    const payload = jwt.verify(token, getJwtSecret());
    return typeof payload !== 'string' &&
      payload instanceof Object &&
      (payload as JwtPayload).mapId === mapId &&
      (payload as JwtPayload).purpose === 'grid-map-access';
  } catch {
    return false;
  }
}
