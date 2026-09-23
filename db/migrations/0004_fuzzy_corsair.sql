CREATE TABLE "ai_voice_contacts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"phone_number" text NOT NULL,
	"aliases" text[] DEFAULT '{}' NOT NULL,
	"relationship" text,
	"notes" text,
	"preferred_calling_mode" "calling_mode" DEFAULT 'android' NOT NULL,
	"preferred_device_id" uuid,
	"call_count" integer DEFAULT 0 NOT NULL,
	"last_called_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_voice_contacts" ADD CONSTRAINT "ai_voice_contacts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_voice_contacts" ADD CONSTRAINT "ai_voice_contacts_preferred_device_id_ai_calling_devices_id_fk" FOREIGN KEY ("preferred_device_id") REFERENCES "public"."ai_calling_devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_voice_contacts_workspace_idx" ON "ai_voice_contacts" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "ai_voice_contacts_name_idx" ON "ai_voice_contacts" USING btree ("workspace_id","name");