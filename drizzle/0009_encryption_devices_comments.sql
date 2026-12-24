ALTER TYPE "public"."email_mail_type" ADD VALUE IF NOT EXISTS 'recovery';--> statement-breakpoint
ALTER TYPE "public"."email_mail_type" ADD VALUE IF NOT EXISTS 'commentMention';--> statement-breakpoint
CREATE TABLE "board_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"node_id" varchar(100) NOT NULL,
	"author_id" uuid,
	"author_name" varchar(60) NOT NULL,
	"parent_id" uuid,
	"text" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "board_map_keys" (
	"project_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"key_version" integer NOT NULL,
	"wrapped_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_map_keys_project_id_user_id_key_version_pk" PRIMARY KEY("project_id","user_id","key_version")
);
--> statement-breakpoint
ALTER TABLE "board_backups" ALTER COLUMN "title" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "board_projects" ALTER COLUMN "title" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "board_devices" ADD COLUMN "client_id" varchar(64);--> statement-breakpoint
ALTER TABLE "board_projects" ADD COLUMN "key_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "board_projects" ADD COLUMN "publish_key_enc" text;--> statement-breakpoint
ALTER TABLE "board_recovery_tickets" ADD COLUMN "reset_token_hash" varchar(64);--> statement-breakpoint
ALTER TABLE "board_recovery_tickets" ADD COLUMN "reset_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "board_recovery_tickets" ADD COLUMN "reset_wrapped" jsonb;--> statement-breakpoint
ALTER TABLE "board_user_keys" ADD COLUMN "seed_confirmed" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "board_comments" ADD CONSTRAINT "board_comments_project_id_board_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."board_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_comments" ADD CONSTRAINT "board_comments_author_id_board_profiles_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."board_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_comments" ADD CONSTRAINT "board_comments_parent_id_board_comments_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."board_comments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_map_keys" ADD CONSTRAINT "board_map_keys_project_id_board_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."board_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_map_keys" ADD CONSTRAINT "board_map_keys_user_id_board_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_comments_project_id_node_id_created_at_index" ON "board_comments" USING btree ("project_id","node_id","created_at");--> statement-breakpoint
CREATE INDEX "board_map_keys_user_id_index" ON "board_map_keys" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "board_devices_profile_client_uq" ON "board_devices" USING btree ("profile_id","client_id");