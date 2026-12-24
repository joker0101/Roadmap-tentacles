CREATE TABLE "board_action_tokens" (
	"token_hash" varchar(64) PRIMARY KEY NOT NULL,
	"kind" varchar(24) NOT NULL,
	"profile_id" uuid NOT NULL,
	"ref_id" uuid,
	"data" text,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "board_audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"profile_id" uuid NOT NULL,
	"actor" varchar(10) DEFAULT 'user' NOT NULL,
	"type" varchar(40) NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"ip" varchar(64),
	"device" varchar(120),
	"ticket_id" uuid
);
--> statement-breakpoint
CREATE TABLE "board_dialog_keys" (
	"group_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"key_version" integer NOT NULL,
	"wrapped_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_dialog_keys_group_id_user_id_key_version_pk" PRIMARY KEY("group_id","user_id","key_version")
);
--> statement-breakpoint
CREATE TABLE "board_known_devices" (
	"profile_id" uuid NOT NULL,
	"client_id" varchar(64) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_known_devices_profile_id_client_id_pk" PRIMARY KEY("profile_id","client_id")
);
--> statement-breakpoint
CREATE TABLE "board_login_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"code_hash" varchar(64) NOT NULL,
	"poll_hash" varchar(64) NOT NULL,
	"purpose" varchar(10) NOT NULL,
	"public_key" text NOT NULL,
	"device" varchar(120) NOT NULL,
	"ip" varchar(64) NOT NULL,
	"region" varchar(120) NOT NULL,
	"status" varchar(10) DEFAULT 'waiting' NOT NULL,
	"profile_id" uuid,
	"sealed_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "board_login_requests_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "board_login_requests_code_hash_unique" UNIQUE("code_hash"),
	CONSTRAINT "board_login_requests_poll_hash_unique" UNIQUE("poll_hash")
);
--> statement-breakpoint
CREATE TABLE "board_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"kind" varchar(24) NOT NULL,
	"title" varchar(160) NOT NULL,
	"text" text NOT NULL,
	"ref_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "board_chat_groups" ALTER COLUMN "title" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "board_chat_messages" ALTER COLUMN "text" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "board_chat_messages" ALTER COLUMN "text" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "board_support_tickets" ALTER COLUMN "text" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "board_support_tickets" ALTER COLUMN "reply" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "board_chat_groups" ADD COLUMN "key_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "board_recovery_tickets" ADD COLUMN "lost_email_enc" text;--> statement-breakpoint
ALTER TABLE "board_recovery_tickets" ADD COLUMN "contact_email_enc" text;--> statement-breakpoint
ALTER TABLE "board_recovery_tickets" ADD COLUMN "answers" text;--> statement-breakpoint
ALTER TABLE "board_recovery_tickets" ADD COLUMN "word_ok" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "board_recovery_tickets" ADD COLUMN "email_ok" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "board_recovery_tickets" ADD COLUMN "checks" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "board_recovery_tickets" ADD COLUMN "wait_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "board_recovery_tickets" ADD COLUMN "wait_skipped_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "board_recovery_tickets" ADD COLUMN "view_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "board_user_keys" ADD COLUMN "word_wrap" text;--> statement-breakpoint
ALTER TABLE "board_user_keys" ADD COLUMN "mail_copy" text;--> statement-breakpoint
ALTER TABLE "board_action_tokens" ADD CONSTRAINT "board_action_tokens_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_audit_log" ADD CONSTRAINT "board_audit_log_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_dialog_keys" ADD CONSTRAINT "board_dialog_keys_group_id_board_chat_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."board_chat_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_dialog_keys" ADD CONSTRAINT "board_dialog_keys_user_id_board_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_known_devices" ADD CONSTRAINT "board_known_devices_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_login_requests" ADD CONSTRAINT "board_login_requests_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_notices" ADD CONSTRAINT "board_notices_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_action_tokens_profile_id_index" ON "board_action_tokens" USING btree ("profile_id");--> statement-breakpoint
CREATE INDEX "board_audit_log_profile_id_at_index" ON "board_audit_log" USING btree ("profile_id","at");--> statement-breakpoint
CREATE INDEX "board_audit_log_at_index" ON "board_audit_log" USING btree ("at");--> statement-breakpoint
CREATE INDEX "board_dialog_keys_user_id_index" ON "board_dialog_keys" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "board_login_requests_expires_at_index" ON "board_login_requests" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "board_notices_profile_id_created_at_index" ON "board_notices" USING btree ("profile_id","created_at");--> statement-breakpoint
INSERT INTO "board_known_devices" ("profile_id", "client_id") SELECT "profile_id", "client_id" FROM "board_devices" WHERE "client_id" IS NOT NULL ON CONFLICT DO NOTHING;--> statement-breakpoint
CREATE FUNCTION "board_forbid_change"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Журнал нельзя изменять и удалять'; END $$;--> statement-breakpoint
CREATE TRIGGER "board_audit_log_keep" BEFORE UPDATE OR DELETE ON "board_audit_log" FOR EACH ROW EXECUTE FUNCTION "board_forbid_change"();--> statement-breakpoint
CREATE TRIGGER "board_audit_log_keep_all" BEFORE TRUNCATE ON "board_audit_log" FOR EACH STATEMENT EXECUTE FUNCTION "board_forbid_change"();--> statement-breakpoint
CREATE TRIGGER "board_recovery_log_keep" BEFORE UPDATE OR DELETE ON "board_recovery_log" FOR EACH ROW EXECUTE FUNCTION "board_forbid_change"();--> statement-breakpoint
CREATE TRIGGER "board_recovery_log_keep_all" BEFORE TRUNCATE ON "board_recovery_log" FOR EACH STATEMENT EXECUTE FUNCTION "board_forbid_change"();
