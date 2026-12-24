CREATE TABLE "board_attachments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" varchar(200) NOT NULL,
	"mime" varchar(100) NOT NULL,
	"size" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "board_invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"role" varchar(10) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked" boolean DEFAULT false NOT NULL,
	CONSTRAINT "board_invites_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "board_members" (
	"project_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"role" varchar(10) NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_members_project_id_profile_id_pk" PRIMARY KEY("project_id","profile_id")
);
--> statement-breakpoint
CREATE TABLE "board_presence" (
	"project_id" uuid NOT NULL,
	"profile_id" uuid NOT NULL,
	"node_id" varchar(100),
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_presence_project_id_profile_id_pk" PRIMARY KEY("project_id","profile_id")
);
--> statement-breakpoint
CREATE TABLE "board_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(60) NOT NULL,
	"color" varchar(12) NOT NULL,
	"session_hash" varchar(64) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "board_profiles_session_hash_unique" UNIQUE("session_hash")
);
--> statement-breakpoint
CREATE TABLE "board_projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(120) NOT NULL,
	"description" varchar(400) DEFAULT '' NOT NULL,
	"color" varchar(12) DEFAULT '#a78bfa' NOT NULL,
	"document" jsonb NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "board_versions" (
	"project_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"operation_id" uuid NOT NULL,
	"author_name" varchar(60) NOT NULL,
	"label" varchar(120) NOT NULL,
	"document" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "board_versions_project_id_revision_pk" PRIMARY KEY("project_id","revision")
);
--> statement-breakpoint
ALTER TABLE "board_attachments" ADD CONSTRAINT "board_attachments_project_id_board_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."board_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_invites" ADD CONSTRAINT "board_invites_project_id_board_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."board_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_members" ADD CONSTRAINT "board_members_project_id_board_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."board_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_members" ADD CONSTRAINT "board_members_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_presence" ADD CONSTRAINT "board_presence_project_id_board_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."board_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_presence" ADD CONSTRAINT "board_presence_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_versions" ADD CONSTRAINT "board_versions_project_id_board_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."board_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_attachments_project_id_index" ON "board_attachments" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "board_invites_project_id_index" ON "board_invites" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "board_members_profile_id_index" ON "board_members" USING btree ("profile_id");--> statement-breakpoint
CREATE INDEX "board_versions_project_id_operation_id_index" ON "board_versions" USING btree ("project_id","operation_id");