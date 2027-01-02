ALTER TYPE "public"."email_mail_type" ADD VALUE 'survey';--> statement-breakpoint
ALTER TYPE "public"."email_mail_type" ADD VALUE 'surveyOwner';--> statement-breakpoint
CREATE TABLE "board_survey_responses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"mode" varchar(12) NOT NULL,
	"profile_id" uuid,
	"name" varchar(60),
	"email_enc" varchar(400),
	"text" varchar(2000) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seen_by_owner" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "board_survey_responses" ADD CONSTRAINT "board_survey_responses_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_survey_responses_created_at_index" ON "board_survey_responses" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "board_survey_responses_profile_id_index" ON "board_survey_responses" USING btree ("profile_id");