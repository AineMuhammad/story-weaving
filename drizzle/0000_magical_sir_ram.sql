CREATE TABLE "sentences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"story_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"body" varchar(280) NOT NULL,
	"author_name" varchar(40),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ip_hash" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stories" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chapter_number" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"is_current" boolean DEFAULT true NOT NULL,
	"sentence_count" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sentences" ADD CONSTRAINT "sentences_story_id_stories_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."stories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "sentences_story_seq_idx" ON "sentences" USING btree ("story_id","seq");--> statement-breakpoint
CREATE INDEX "sentences_ip_created_idx" ON "sentences" USING btree ("ip_hash","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "stories_one_current_idx" ON "stories" USING btree ("is_current") WHERE is_current = true;