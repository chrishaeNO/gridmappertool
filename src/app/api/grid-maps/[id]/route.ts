import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getUserFromRequest } from '@/lib/auth';
import { gridMapUpdateSchema } from '@/lib/validation';
import { verifyMapAccessToken } from '@/lib/map-access';
import { Prisma } from '@/generated/prisma';

const privateHeaders = { 'Cache-Control': 'private, no-store' };

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const gridMap = await prisma.gridMap.findUnique({
      where: { id }
    });

    if (!gridMap) {
      return NextResponse.json(
        { error: 'Map not found' },
        { status: 404 }
      );
    }

    // Check if map is shared or user owns it
    const user = await getUserFromRequest(request);
    if (!gridMap.shared && (!user || gridMap.userId !== user.id)) {
      return NextResponse.json(
        { error: 'Access denied' },
        { status: 403 }
      );
    }

    const accessCookie = request.cookies.get(`grid-map-access-${id}`)?.value;
    const hasAccess = Boolean(accessCookie && gridMap.accessCode && verifyMapAccessToken(accessCookie, id, gridMap.accessCode));
    const isOwner = Boolean(user && gridMap.userId === user.id);
    if (!isOwner && gridMap.accessCode && !hasAccess) {
      return NextResponse.json({
        id: gridMap.id,
        shared: true,
        requiresAccessCode: true,
      }, { headers: privateHeaders });
    }

    return NextResponse.json(
      isOwner
        ? gridMap
        : {
            ...gridMap,
            accessCode: null,
            requiresAccessCode: false,
          },
      { headers: privateHeaders }
    );
  } catch (error) {
    console.error('Error fetching grid map:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json(
        { error: 'Not authenticated' },
        { status: 401 }
      );
    }

    const mapData = await request.json().catch(() => null);
    const validationResult = gridMapUpdateSchema.safeParse(mapData);
    if (!validationResult.success) {
      return NextResponse.json(
        { error: 'Invalid input data', details: validationResult.error.errors },
        { status: 400 }
      );
    }

    // Check if user owns the map
    const existingMap = await prisma.gridMap.findUnique({
      where: { id }
    });

    if (!existingMap || existingMap.userId !== user.id) {
      return NextResponse.json(
        { error: 'Map not found or access denied' },
        { status: 404 }
      );
    }

    const { mapSource, ...settings } = validationResult.data;
    const processedData = {
      ...settings,
      ...(mapSource !== undefined && { mapSource: mapSource === null ? Prisma.DbNull : mapSource }),
    };

    const updatedMap = await prisma.gridMap.update({
      where: { id, userId: user.id },
      data: processedData
    });

    return NextResponse.json(updatedMap, { headers: privateHeaders });
  } catch (error) {
    console.error('Error updating grid map:', error instanceof Error ? error.message : error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}

// PUT remains supported for existing clients; both methods update only supplied fields.
export const PATCH = PUT;

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json(
        { error: 'Not authenticated' },
        { status: 401 }
      );
    }

    // Check if user owns the map
    const existingMap = await prisma.gridMap.findUnique({
      where: { id }
    });

    if (!existingMap || existingMap.userId !== user.id) {
      return NextResponse.json(
        { error: 'Map not found or access denied' },
        { status: 404 }
      );
    }

    await prisma.gridMap.delete({
      where: { id }
    });

    return NextResponse.json({ message: 'Map deleted successfully' });
  } catch (error) {
    console.error('Error deleting grid map:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
