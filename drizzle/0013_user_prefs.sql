CREATE TABLE "board_user_prefs" (
	"profile_id" uuid PRIMARY KEY NOT NULL,
	"background" varchar(32) NOT NULL,
	"gradient" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "board_user_prefs" ADD CONSTRAINT "board_user_prefs_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;