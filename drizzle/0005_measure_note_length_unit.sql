ALTER TABLE "measurement" ADD COLUMN IF NOT EXISTS "note" text;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN IF NOT EXISTS "length_unit" text DEFAULT 'cm' NOT NULL;
