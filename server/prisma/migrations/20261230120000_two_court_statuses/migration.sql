BEGIN;

CREATE TYPE "CourtStatus_new" AS ENUM ('active', 'offline');
ALTER TABLE "courts" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "courts" ALTER COLUMN "status" TYPE "CourtStatus_new"
  USING ("status"::text::"CourtStatus_new");
DROP TYPE "CourtStatus";
ALTER TYPE "CourtStatus_new" RENAME TO "CourtStatus";
ALTER TABLE "courts" ALTER COLUMN "status" SET DEFAULT 'active';

COMMIT;
