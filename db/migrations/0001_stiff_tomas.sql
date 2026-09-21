CREATE TYPE "public"."calling_mode" AS ENUM('computer', 'android', 'both');--> statement-breakpoint
CREATE TYPE "public"."device_status" AS ENUM('online', 'offline', 'busy');--> statement-breakpoint
CREATE TYPE "public"."device_type" AS ENUM('computer', 'android');--> statement-breakpoint
CREATE TYPE "public"."schedule_status" AS ENUM('scheduled', 'queued', 'assigned', 'initiating', 'ringing', 'connected', 'ai_active', 'completed', 'no_answer', 'busy', 'failed', 'cancelled');--> statement-breakpoint
ALTER TYPE "public"."call_source" ADD VALUE 'android';--> statement-breakpoint
CREATE TABLE "ai_call_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"agent_id" uuid,
	"phone_number" text NOT NULL,
	"customer_name" text,
	"calling_mode" "calling_mode" DEFAULT 'computer' NOT NULL,
	"assigned_device_id" uuid,
	"fallback_policy" text DEFAULT 'none' NOT NULL,
	"scheduled_at" timestamp with time zone NOT NULL,
	"repeat_interval" text DEFAULT 'none' NOT NULL,
	"custom_instructions" text,
	"call_settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" "schedule_status" DEFAULT 'scheduled' NOT NULL,
	"execution_lock" text,
	"locked_at" timestamp with time zone,
	"executed_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"result_call_id" uuid,
	"error_message" text,
	"retry_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_calling_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"device_type" "device_type" DEFAULT 'android' NOT NULL,
	"device_name" text NOT NULL,
	"device_token" text NOT NULL,
	"status" "device_status" DEFAULT 'offline' NOT NULL,
	"battery_level" integer,
	"network_type" text,
	"sim_info" text,
	"last_heartbeat_at" timestamp with time zone,
	"capabilities" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_calling_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"auto_calling_enabled" boolean DEFAULT true NOT NULL,
	"default_calling_mode" "calling_mode" DEFAULT 'computer' NOT NULL,
	"default_device_id" uuid,
	"fallback_policy" text DEFAULT 'none' NOT NULL,
	"concurrency_limit" integer DEFAULT 2 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_calls" ADD COLUMN "calling_mode" "calling_mode" DEFAULT 'computer' NOT NULL;--> statement-breakpoint
ALTER TABLE "ai_calls" ADD COLUMN "device_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_calls" ADD COLUMN "device_name" text;--> statement-breakpoint
ALTER TABLE "ai_calls" ADD COLUMN "schedule_id" uuid;--> statement-breakpoint
ALTER TABLE "ai_call_schedules" ADD CONSTRAINT "ai_call_schedules_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_call_schedules" ADD CONSTRAINT "ai_call_schedules_agent_id_ai_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "public"."ai_agents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_call_schedules" ADD CONSTRAINT "ai_call_schedules_assigned_device_id_ai_calling_devices_id_fk" FOREIGN KEY ("assigned_device_id") REFERENCES "public"."ai_calling_devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_calling_devices" ADD CONSTRAINT "ai_calling_devices_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_calling_settings" ADD CONSTRAINT "ai_calling_settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_calling_settings" ADD CONSTRAINT "ai_calling_settings_default_device_id_ai_calling_devices_id_fk" FOREIGN KEY ("default_device_id") REFERENCES "public"."ai_calling_devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_call_schedules_workspace_idx" ON "ai_call_schedules" USING btree ("workspace_id","scheduled_at");--> statement-breakpoint
CREATE INDEX "ai_call_schedules_status_idx" ON "ai_call_schedules" USING btree ("workspace_id","status");--> statement-breakpoint
CREATE INDEX "ai_calling_devices_workspace_idx" ON "ai_calling_devices" USING btree ("workspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_calling_devices_token_idx" ON "ai_calling_devices" USING btree ("device_token");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_calling_settings_workspace_idx" ON "ai_calling_settings" USING btree ("workspace_id");--> statement-breakpoint
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_device_id_ai_calling_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."ai_calling_devices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_calls" ADD CONSTRAINT "ai_calls_schedule_id_ai_call_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."ai_call_schedules"("id") ON DELETE set null ON UPDATE no action;