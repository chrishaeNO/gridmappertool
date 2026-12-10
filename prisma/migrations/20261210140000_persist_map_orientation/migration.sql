-- Keep existing maps and transforms unchanged. Uploaded maps can now record
-- their source north direction; map captures additionally retain attribution.
ALTER TABLE "grid_maps"
ADD COLUMN "transformVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "northOffset" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN "compassLetters" JSONB NOT NULL DEFAULT '{"north": false, "south": false, "east": false, "west": false}',
ADD COLUMN "mapSource" JSONB;
