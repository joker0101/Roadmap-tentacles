CREATE TABLE "board_node_locks" (
	"project_id" uuid NOT NULL,
	"node_id" varchar(100) NOT NULL,
	"profile_id" uuid NOT NULL,
	"client_id" varchar(64) DEFAULT '' NOT NULL,
	"acquired_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "board_node_locks_project_id_node_id_pk" PRIMARY KEY("project_id","node_id")
);
--> statement-breakpoint
ALTER TABLE "board_node_locks" ADD CONSTRAINT "board_node_locks_project_id_board_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."board_projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_node_locks" ADD CONSTRAINT "board_node_locks_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_node_locks_project_id_expires_at_index" ON "board_node_locks" USING btree ("project_id","expires_at");