import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getUserFromRequest } from '@/lib/auth';
import { gridMapSchema } from '@/lib/validation';
import { apiRateLimit } from '@/lib/rate-limit';
import { Prisma } from '@/generated/prisma';

export async function POST(request: NextRequest) {
  try {
    // Rate limiting
    const rateLimitResult = apiRateLimit(request);
    if (!rateLimitResult.success) {
      return NextResponse.json(
        { error: 'Too many requests' },
        { status: 429 }
      );
    }

    const user = await getUserFromRequest(request);
    
    if (!user) {
      return NextResponse.json(
        { error: 'Not authenticated' },
        { status: 401 }
      );
    }
    
    // Check map limit (10 maps per user)
    const existingMapsCount = await prisma.gridMap.count({
      where: { userId: user.id }
    });

    if (existingMapsCount >= 10) {
      return NextResponse.json(
        { error: 'Map limit reached. You can only create up to 10 maps.' },
        { status: 403 }
      );
    }

    const mapData = await request.json().catch(() => null);
    
    // Validate input data
    const validationResult = gridMapSchema.safeParse(mapData);
    if (!validationResult.success) {
      return NextResponse.json(
        { 
          error: 'Invalid input data',
          details: validationResult.error.errors
        },
        { status: 400 }
      );
    }
    // Remove fields that shouldn't be set directly
    const { shared: _shared, mapSource, ...safeMapData } = validationResult.data;
    
    const processedData = {
      ...safeMapData,
      ...(mapSource !== undefined && { mapSource: mapSource === null ? Prisma.DbNull : mapSource }),
      userId: user.id,
      shared: false,
    };
    
    const gridMap = await prisma.gridMap.create({
      data: processedData
    });

    return NextResponse.json(gridMap, { status: 201 });
  } catch (error) {
    console.error('Error creating grid map:', error instanceof Error ? error.message : error);
    
    return NextResponse.json(
      { 
        error: 'Internal server error',
      },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await getUserFromRequest(request);
    if (!user) {
      return NextResponse.json(
        { error: 'Not authenticated' },
        { status: 401 }
      );
    }

    const gridMaps = await prisma.gridMap.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      // The dashboard needs a list, not every full-resolution map image.
      // Fetch the complete document only when its editor/viewer is opened.
      select: { id: true, name: true, createdAt: true, shared: true, accessCode: true },
    });

    return NextResponse.json(gridMaps, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    console.error('Error fetching grid maps:', error);
    return NextResponse.json(
      { error: 'Internal server error' },
      { status: 500 }
    );
  }
}
