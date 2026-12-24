CREATE TABLE "board_reset_codes" (
	"profile_id" uuid PRIMARY KEY NOT NULL,
	"code_hash" varchar(64) NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "board_support_tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid,
	"author_name" varchar(60) NOT NULL,
	"subject" varchar(120) NOT NULL,
	"text" varchar(4000) NOT NULL,
	"status" varchar(12) DEFAULT 'open' NOT NULL,
	"reply" varchar(4000),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"replied_at" timestamp with time zone,
	"seen_by_author" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
ALTER TABLE "board_profiles" ADD COLUMN "login" varchar(40);--> statement-breakpoint
ALTER TABLE "board_profiles" ADD COLUMN "password_hash" varchar(200);--> statement-breakpoint
ALTER TABLE "board_profiles" ADD COLUMN "secret_question" varchar(120);--> statement-breakpoint
ALTER TABLE "board_profiles" ADD COLUMN "secret_hash" varchar(200);--> statement-breakpoint
ALTER TABLE "board_profiles" ADD COLUMN "email_enc" varchar(400);--> statement-breakpoint
ALTER TABLE "board_profiles" ADD COLUMN "avatar" varchar(120);--> statement-breakpoint
ALTER TABLE "board_profiles" ADD COLUMN "is_admin" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "board_reset_codes" ADD CONSTRAINT "board_reset_codes_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_support_tickets" ADD CONSTRAINT "board_support_tickets_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_support_tickets_profile_id_index" ON "board_support_tickets" USING btree ("profile_id");--> statement-breakpoint
CREATE INDEX "board_support_tickets_status_index" ON "board_support_tickets" USING btree ("status");--> statement-breakpoint
ALTER TABLE "board_profiles" ADD CONSTRAINT "board_profiles_login_unique" UNIQUE("login");