import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { generateMapAccessToken } from '@/lib/map-access';
import { mapAccessRateLimit } from '@/lib/rate-limit';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const rateLimitResult = mapAccessRateLimit(request);
    if (!rateLimitResult.success) {
      return NextResponse.json(
        { error: 'Too many access-code attempts' },
        { status: 429 }
      );
    }

    const { id } = await params;
    const body = await request.json();
    const accessCode = typeof body?.accessCode === 'string' ? body.accessCode.trim() : '';
    if (!accessCode || accessCode.length > 128) {
      return NextResponse.json({ error: 'Invalid access code' }, { status: 400 });
    }

    const gridMap = await prisma.gridMap.findUnique({
      where: { id },
      select: { shared: true, accessCode: true },
    });

    if (!gridMap || !gridMap.shared || !gridMap.accessCode) {
      return NextResponse.json({ error: 'Map not found' }, { status: 404 });
    }

    if (accessCode !== gridMap.accessCode) {
      return NextResponse.json({ error: 'Invalid access code' }, { status: 401 });
    }

    const response = NextResponse.json({ verified: true }, { headers: { 'Cache-Control': 'private, no-store' } });
    response.cookies.set(`grid-map-access-${id}`, generateMapAccessToken(id, gridMap.accessCode), {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: 60 * 60 * 24 * 7,
      path: '/',
    });
    return response;
  } catch {
    return NextResponse.json({ error: 'Invalid request' }, { status: 400 });
  }
}
