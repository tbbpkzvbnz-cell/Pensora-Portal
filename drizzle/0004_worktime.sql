CREATE TYPE "public"."absence_status" AS ENUM('beantragt', 'genehmigt', 'abgelehnt', 'storniert');--> statement-breakpoint
CREATE TYPE "public"."absence_type" AS ENUM('ferien', 'krankheit', 'unfall', 'feiertag', 'sonstiges');--> statement-breakpoint
CREATE TABLE "time_absences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"type" "absence_type" NOT NULL,
	"status" "absence_status" NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"half_day" boolean DEFAULT false NOT NULL,
	"note" text,
	"requested_by" uuid NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "time_vacation_entitlements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"year" integer NOT NULL,
	"days" numeric(5, 1) NOT NULL,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "time_breaks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_day_id" uuid NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "time_work_days" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"work_date" date NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"auto_closed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "time_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"valid_from" date NOT NULL,
	"mon_minutes" integer NOT NULL,
	"tue_minutes" integer NOT NULL,
	"wed_minutes" integer NOT NULL,
	"thu_minutes" integer NOT NULL,
	"fri_minutes" integer NOT NULL,
	"sat_minutes" integer NOT NULL,
	"sun_minutes" integer NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "time_absences" ADD CONSTRAINT "time_absences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_absences" ADD CONSTRAINT "time_absences_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_absences" ADD CONSTRAINT "time_absences_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_vacation_entitlements" ADD CONSTRAINT "time_vacation_entitlements_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_vacation_entitlements" ADD CONSTRAINT "time_vacation_entitlements_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_breaks" ADD CONSTRAINT "time_breaks_work_day_id_time_work_days_id_fk" FOREIGN KEY ("work_day_id") REFERENCES "public"."time_work_days"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_work_days" ADD CONSTRAINT "time_work_days_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_schedules" ADD CONSTRAINT "time_schedules_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "time_schedules" ADD CONSTRAINT "time_schedules_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "time_absences_user_idx" ON "time_absences" USING btree ("user_id","start_date");--> statement-breakpoint
CREATE UNIQUE INDEX "time_vacation_user_year_uq" ON "time_vacation_entitlements" USING btree ("user_id","year");--> statement-breakpoint
CREATE INDEX "time_breaks_day_idx" ON "time_breaks" USING btree ("work_day_id");--> statement-breakpoint
CREATE UNIQUE INDEX "time_breaks_open_uq" ON "time_breaks" USING btree ("work_day_id") WHERE "time_breaks"."ended_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "time_work_days_user_date_uq" ON "time_work_days" USING btree ("user_id","work_date");--> statement-breakpoint
CREATE UNIQUE INDEX "time_work_days_open_uq" ON "time_work_days" USING btree ("user_id") WHERE "time_work_days"."ended_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "time_schedules_user_from_uq" ON "time_schedules" USING btree ("user_id","valid_from");