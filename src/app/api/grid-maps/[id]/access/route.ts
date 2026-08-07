import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const accessCode = typeof body.accessCode === 'string' ? body.accessCode : '';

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

    const response = NextResponse.json({ verified: true });
    response.cookies.set(`grid-map-access-${id}`, gridMap.accessCode, {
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
