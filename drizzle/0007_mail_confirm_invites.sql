ALTER TYPE "public"."email_mail_type" ADD VALUE 'invite';--> statement-breakpoint
ALTER TYPE "public"."email_mail_type" ADD VALUE 'emailConfirm';--> statement-breakpoint
ALTER TYPE "public"."email_mail_type" ADD VALUE 'securityAlert';--> statement-breakpoint
ALTER TABLE "board_profiles" ADD COLUMN "email_verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "board_profiles" ADD COLUMN "email_pending_enc" varchar(400);--> statement-breakpoint
ALTER TABLE "board_profiles" ADD COLUMN "email_code_hash" varchar(64);--> statement-breakpoint
ALTER TABLE "board_profiles" ADD COLUMN "email_code_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "board_profiles" ADD COLUMN "email_code_attempts" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE "board_profiles" SET "email_verified" = true WHERE "email_enc" IS NOT NULL;
