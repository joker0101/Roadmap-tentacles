CREATE TABLE "board_recovery_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"ticket_id" uuid,
	"performed_by" varchar(120) NOT NULL,
	"performed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"consent_at" timestamp with time zone,
	"reason" text DEFAULT '' NOT NULL,
	"visible_to_user" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "board_recovery_tickets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"email" varchar(254) NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"status" varchar(24) DEFAULT 'awaiting_consent' NOT NULL,
	"consent_token_hash" varchar(64) NOT NULL,
	"consent_link_expires_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consent_at" timestamp with time zone,
	"consent_ip" varchar(64),
	"consent_user_agent" varchar(400),
	"consent_text_version" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "board_server_settings" (
	"key" varchar(64) PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "board_user_keys" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"public_key" text NOT NULL,
	"encrypted_private_key" jsonb NOT NULL,
	"salt" text NOT NULL,
	"kdf_params" jsonb NOT NULL,
	"escrowed_private_key" text NOT NULL,
	"escrow_nonce" text DEFAULT '' NOT NULL,
	"escrow_version" integer DEFAULT 1 NOT NULL,
	"consent_text_version" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "board_node_locks" ADD COLUMN "device" varchar(120) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "board_node_locks" ADD COLUMN "user_agent" varchar(400) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "board_recovery_log" ADD CONSTRAINT "board_recovery_log_user_id_board_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."board_profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_recovery_log" ADD CONSTRAINT "board_recovery_log_ticket_id_board_recovery_tickets_id_fk" FOREIGN KEY ("ticket_id") REFERENCES "public"."board_recovery_tickets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_recovery_tickets" ADD CONSTRAINT "board_recovery_tickets_user_id_board_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_user_keys" ADD CONSTRAINT "board_user_keys_user_id_board_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_recovery_tickets_user_id_created_at_index" ON "board_recovery_tickets" USING btree ("user_id","created_at");
