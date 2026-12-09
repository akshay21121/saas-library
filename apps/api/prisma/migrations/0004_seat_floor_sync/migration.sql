-- Persist previous visual canvas placement when a seat is removed from the floor plan,
-- and scope seat_number uniqueness per (tenant_id, floor_id) with a partial index for NULL floor_id.

ALTER TABLE "seats"
ADD COLUMN IF NOT EXISTS "last_placement" JSONB;

DROP INDEX IF EXISTS "seats_tenant_id_seat_number_key";

CREATE UNIQUE INDEX IF NOT EXISTS "seats_tenant_id_floor_id_seat_number_key"
ON "seats"("tenant_id", "floor_id", "seat_number");

CREATE UNIQUE INDEX IF NOT EXISTS "seats_tenant_id_null_floor_seat_number_key"
ON "seats"("tenant_id", "seat_number")
WHERE "floor_id" IS NULL;
