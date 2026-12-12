-- AlterTable
ALTER TABLE "delivery_channels" ADD COLUMN "prep_minutes" INTEGER NOT NULL DEFAULT 30;

-- AlterTable
ALTER TABLE "delivery_outbox" ADD COLUMN "next_attempt_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "payload" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "delivery_channels" ADD CONSTRAINT "delivery_channels_prep_minutes_range"
  CHECK (prep_minutes BETWEEN 5 AND 180);
