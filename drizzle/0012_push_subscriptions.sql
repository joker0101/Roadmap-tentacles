CREATE TABLE "board_push_subscriptions" (
	"endpoint_hash" varchar(64) PRIMARY KEY NOT NULL,
	"profile_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "board_push_subscriptions" ADD CONSTRAINT "board_push_subscriptions_profile_id_board_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."board_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "board_push_subscriptions" ADD CONSTRAINT "board_push_subscriptions_device_id_board_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."board_devices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "board_push_subscriptions_profile_id_index" ON "board_push_subscriptions" USING btree ("profile_id");--> statement-breakpoint
CREATE INDEX "board_push_subscriptions_device_id_index" ON "board_push_subscriptions" USING btree ("device_id");