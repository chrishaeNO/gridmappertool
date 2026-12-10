import { z } from 'zod';

const finiteNumber = z.number().finite();
const color = z.string().regex(/^#[0-9A-F]{6}$/i);
const point = z.object({ x: finiteNumber, y: finiteNumber });
const rotation = finiteNumber.min(-360).max(360);
const sliceName = z.string().max(100);
const sliceIndex = z.string().regex(/^(0|[1-9]\d?)$/);

export const compassLettersSchema = z.object({
  north: z.boolean(), south: z.boolean(), east: z.boolean(), west: z.boolean(),
});

export const mapSourceSchema = z.object({
  provider: z.string().trim().min(1).max(80),
  attribution: z.string().trim().min(1).max(1000),
  locationName: z.string().trim().max(300).optional(),
  northOffset: rotation.optional(),
  bounds: z.object({
    west: finiteNumber.min(-180).max(180),
    south: finiteNumber.min(-85.051129).max(85.051129),
    east: finiteNumber.min(-180).max(180),
    north: finiteNumber.min(-85.051129).max(85.051129),
  }).refine(bounds => bounds.north > bounds.south && bounds.east > bounds.west, {
    message: 'Kartutsnittet må ha positiv bredde og høyde.',
  }).optional(),
});

// Persist only these allowlisted properties. Keeping an object schema separate
// lets partial sharing updates omit every unrelated map setting.
const gridMapFields = z.object({
  name: z.string().trim().min(1).max(100),
  imageSrc: z.string().min(1).max(24 * 1024 * 1024),
  imageFile: z.object({
    name: z.string().max(255), size: finiteNumber.nonnegative(), type: z.string().max(100),
  }).optional(),
  imageDimensions: z.object({
    width: finiteNumber.positive().max(65536),
    height: finiteNumber.positive().max(65536),
  }),
  splitCols: finiteNumber.int().min(1).max(10),
  splitRows: finiteNumber.int().min(1).max(10),
  gridOffset: point,
  panOffset: point,
  imageZoom: finiteNumber.min(0.1).max(10),
  imageRotation: rotation.optional(),
  transformVersion: z.union([z.literal(1), z.literal(2)]).optional(),
  northOffset: rotation.optional(),
  compassLetters: compassLettersSchema.optional(),
  mapSource: mapSourceSchema.nullable().optional(),
  showReferencePoints: z.boolean(),
  gridColor: color,
  labelColor: color,
  referenceColors: z.object({ top: color, right: color, bottom: color, left: color }),
  sliceNames: z.union([z.record(sliceIndex, sliceName), z.array(sliceName).max(100)]).optional(),
  sliceImageSettings: z.record(sliceIndex, z.object({
    zoom: finiteNumber.min(0.1).max(10),
    panOffset: point,
    rotation: rotation.optional(),
  })).optional(),
  cellSize: finiteNumber.positive().max(10000).optional(),
  unit: z.enum(['px', 'mm']).optional(),
  dpi: finiteNumber.int().min(1).max(2400).optional(),
  backgroundColor: color.optional(),
  gridThickness: finiteNumber.positive().max(20).optional(),
  showCenterCoords: z.boolean().optional(),
  showScaleBar: z.boolean().optional(),
  shared: z.boolean().optional(),
});

export const gridMapSchema = gridMapFields;
export const gridMapUpdateSchema = gridMapFields.extend({
  accessCode: z.string().trim().min(1).max(128).nullable().optional(),
}).partial();

// User registration validation
export const registerSchema = z.object({
  name: z.string().min(1).max(50),
  email: z.string().email(),
  password: z.string().min(8).max(128),
});

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const passwordResetSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8).max(128),
});

export const emailSchema = z.object({ email: z.string().email() });

export type GridMapInput = z.infer<typeof gridMapSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type PasswordResetInput = z.infer<typeof passwordResetSchema>;
export type EmailInput = z.infer<typeof emailSchema>;
