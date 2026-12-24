CREATE TABLE "board_backups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"kind" varchar(10) NOT NULL,
	"title" varchar(120) NOT NULL,
	"document" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "board_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"session_hash" varchar(64) NOT NULL,
	"name" varchar(120) DEFAULT 'Устройство' NOT NULL,
	"user_agent" varchar(240) DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "board_devices_session_hash_unique" UNIQUE("session_hash")
);
--> statement-breakpoint
CREATE TABLE "board_drafts" (
	"project_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"base_revision" integer NOT NULL,
	"document" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_drafts_project_id_profile_id_pk" PRIMARY KEY("project_id","profile_id")
);
--> statement-breakpoint
CREATE TABLE "board_pair_codes" (
	"code_hash" varchar(64) PRIMARY KEY NOT NULL,
	"profile_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "board_profiles" ADD COLUMN "recovery_hash" varchar(64);--> statement-breakpoint
ALTER TABLE "board_projects" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "board_projects" ADD COLUMN "publish_token" varchar(64);--> statement-breakpoint
ALTER TABLE "board_projects" ADD COLUMN "published_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "board_projects" ADD COLUMN "published_revision" integer;--> statement-breakpoint
ALTER TABLE "board_projects" ADD COLUMN "published_document" jsonb;--> statement-breakpoint
ALTER TABLE "board_backups" ADD CONSTRAINT "board_backups_project_id_board_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."board_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_devices" ADD CONSTRAINT "board_devices_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_drafts" ADD CONSTRAINT "board_drafts_project_id_board_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."board_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_drafts" ADD CONSTRAINT "board_drafts_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_pair_codes" ADD CONSTRAINT "board_pair_codes_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_backups_project_id_created_at_index" ON "board_backups" USING btree ("project_id","created_at");--> statement-breakpoint
CREATE INDEX "board_devices_profile_id_index" ON "board_devices" USING btree ("profile_id");--> statement-breakpoint
CREATE INDEX "board_pair_codes_profile_id_index" ON "board_pair_codes" USING btree ("profile_id");--> statement-breakpoint
ALTER TABLE "board_profiles" ADD CONSTRAINT "board_profiles_recovery_hash_unique" UNIQUE("recovery_hash");--> statement-breakpoint
ALTER TABLE "board_projects" ADD CONSTRAINT "board_projects_publish_token_unique" UNIQUE("publish_token");
--> statement-breakpoint
INSERT INTO "board_devices" ("profile_id", "session_hash", "name", "expires_at") SELECT "id", "session_hash", 'Основное устройство', "expires_at" FROM "board_profiles" ON CONFLICT DO NOTHING;