CREATE TABLE "board_chat_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"name" varchar(200) NOT NULL,
	"mime" varchar(100) NOT NULL,
	"size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "board_chat_group_members" (
	"group_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_chat_group_members_group_id_profile_id_pk" PRIMARY KEY("group_id","profile_id")
);
--> statement-breakpoint
CREATE TABLE "board_chat_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(80) NOT NULL,
	"emoji" varchar(16) DEFAULT '🐙' NOT NULL,
	"is_general" boolean DEFAULT false NOT NULL,
	"is_public" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "board_chat_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"author_name" varchar(60) NOT NULL,
	"author_color" varchar(12) NOT NULL,
	"text" varchar(8000) DEFAULT '' NOT NULL,
	"attachments" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reactions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "board_chat_files" ADD CONSTRAINT "board_chat_files_group_id_board_chat_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."board_chat_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_chat_group_members" ADD CONSTRAINT "board_chat_group_members_group_id_board_chat_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."board_chat_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_chat_group_members" ADD CONSTRAINT "board_chat_group_members_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_chat_groups" ADD CONSTRAINT "board_chat_groups_created_by_board_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."board_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_chat_messages" ADD CONSTRAINT "board_chat_messages_group_id_board_chat_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."board_chat_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_chat_messages" ADD CONSTRAINT "board_chat_messages_author_id_board_profiles_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_chat_files_group_id_index" ON "board_chat_files" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "board_chat_group_members_profile_id_index" ON "board_chat_group_members" USING btree ("profile_id");--> statement-breakpoint
CREATE INDEX "board_chat_messages_group_id_created_at_index" ON "board_chat_messages" USING btree ("group_id","created_at");