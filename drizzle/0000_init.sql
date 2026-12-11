CREATE TABLE `ai_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job_id` text,
	`run_id` text,
	`workflow` text NOT NULL,
	`status` text NOT NULL,
	`input_refs` text DEFAULT '{}' NOT NULL,
	`output_refs` text DEFAULT '{}' NOT NULL,
	`error` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`progress` text,
	`provider` text,
	`model` text,
	`prompt_version` text,
	`input_tokens` integer,
	`output_tokens` integer,
	`cost_usd` real,
	`idempotency_key` text,
	`started_at` text,
	`finished_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `ai_jobs_user_idx` ON `ai_jobs` (`user_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `ai_jobs_idem_uq` ON `ai_jobs` (`user_id`,`idempotency_key`);--> statement-breakpoint
CREATE TABLE `analysis_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job_id` text NOT NULL,
	`jd_version_id` text NOT NULL,
	`version` integer NOT NULL,
	`evidence_revision_ids` text DEFAULT '[]' NOT NULL,
	`evidence_ids` text DEFAULT '[]' NOT NULL,
	`config` text DEFAULT '{}' NOT NULL,
	`fit_score` real,
	`assessment_coverage` real,
	`keyword_coverage` text,
	`eligibility` text DEFAULT '[]' NOT NULL,
	`recommendation` text,
	`recommendation_reason` text,
	`strengths` text DEFAULT '[]' NOT NULL,
	`gaps` text DEFAULT '[]' NOT NULL,
	`unknowns` text DEFAULT '[]' NOT NULL,
	`preference_fit` text DEFAULT '[]' NOT NULL,
	`red_flags` text DEFAULT '[]' NOT NULL,
	`model` text,
	`prompt_version` text,
	`stale` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`jd_version_id`) REFERENCES `jd_versions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `analysis_job_idx` ON `analysis_versions` (`job_id`);--> statement-breakpoint
CREATE TABLE `analytics_filters` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`filters` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `application_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`application_id` text,
	`job_id` text,
	`type` text NOT NULL,
	`from_status` text,
	`to_status` text,
	`occurred_at` text NOT NULL,
	`timezone` text,
	`reason` text,
	`payload` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `app_events_app_idx` ON `application_events` (`application_id`);--> statement-breakpoint
CREATE INDEX `app_events_job_idx` ON `application_events` (`job_id`);--> statement-breakpoint
CREATE TABLE `applications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job_id` text NOT NULL,
	`attempt_no` integer DEFAULT 1 NOT NULL,
	`is_primary` integer DEFAULT true NOT NULL,
	`status` text DEFAULT 'saved' NOT NULL,
	`channel` text,
	`source` text,
	`applied_at` text,
	`applied_date_unknown` integer DEFAULT false NOT NULL,
	`applied_outside_tool` integer DEFAULT false NOT NULL,
	`submitted_export_id` text,
	`submitted_resume_version_id` text,
	`jd_version_id` text,
	`analysis_version_id` text,
	`fit_snapshot` text,
	`research_version_id` text,
	`interview_plan_id` text,
	`recruiter_contact_id` text,
	`follow_up_date` text,
	`notes` text,
	`archived_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `applications_job_idx` ON `applications` (`job_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `applications_submitted_export_uq` ON `applications` (`submitted_export_id`);--> statement-breakpoint
CREATE TABLE `artifacts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`job_id` text,
	`project_ids` text DEFAULT '[]' NOT NULL,
	`title` text NOT NULL,
	`subject` text,
	`sections` text DEFAULT '[]' NOT NULL,
	`sensitive_terms` text DEFAULT '[]' NOT NULL,
	`redaction_approved` integer DEFAULT false NOT NULL,
	`input_version` text DEFAULT '{}' NOT NULL,
	`assumptions` text DEFAULT '[]' NOT NULL,
	`unknowns` text DEFAULT '[]' NOT NULL,
	`warnings` text DEFAULT '[]' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`parent_id` text,
	`model` text,
	`prompt_version` text,
	`stale` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `artifacts_user_type_idx` ON `artifacts` (`user_id`,`type`);--> statement-breakpoint
CREATE TABLE `audit_events` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`action` text NOT NULL,
	`entity_type` text,
	`entity_id` text,
	`details` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `audit_user_idx` ON `audit_events` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `certifications` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`issuer` text,
	`issued_date` text,
	`expiry_date` text,
	`credential_url` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`confidence` real,
	`source_span` text,
	`uncertain_fields` text DEFAULT '[]' NOT NULL,
	`approved_at` text,
	`archived_at` text,
	`revision` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `certifications_user_idx` ON `certifications` (`user_id`);--> statement-breakpoint
CREATE TABLE `chat_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`thread_id` text NOT NULL,
	`role` text NOT NULL,
	`content` text NOT NULL,
	`citations` text DEFAULT '[]' NOT NULL,
	`proposed_updates` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`thread_id`) REFERENCES `chat_threads`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `chat_messages_thread_idx` ON `chat_messages` (`thread_id`);--> statement-breakpoint
CREATE TABLE `chat_threads` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`title` text NOT NULL,
	`job_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `companies` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`normalized_name` text NOT NULL,
	`domain` text,
	`entity_confirmed` integer DEFAULT false NOT NULL,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `companies_user_idx` ON `companies` (`user_id`,`normalized_name`);--> statement-breakpoint
CREATE TABLE `comparison_scenarios` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`countries` text DEFAULT '[]' NOT NULL,
	`base_currency` text DEFAULT 'USD' NOT NULL,
	`inputs` text DEFAULT '{}' NOT NULL,
	`priorities` text DEFAULT '[]' NOT NULL,
	`fx` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `contacts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job_id` text,
	`company_id` text,
	`name` text NOT NULL,
	`role` text,
	`email` text,
	`linkedin_url` text,
	`origin` text DEFAULT 'user' NOT NULL,
	`source_url` text,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `contacts_user_idx` ON `contacts` (`user_id`);--> statement-breakpoint
CREATE TABLE `country_research` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`country` text NOT NULL,
	`version` integer NOT NULL,
	`status` text NOT NULL,
	`findings` text DEFAULT '[]' NOT NULL,
	`source_ids` text DEFAULT '[]' NOT NULL,
	`unknowns` text DEFAULT '[]' NOT NULL,
	`error` text,
	`model` text,
	`prompt_version` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `country_research_idx` ON `country_research` (`user_id`,`country`);--> statement-breakpoint
CREATE TABLE `discovered_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`saved_search_id` text,
	`source` text NOT NULL,
	`source_url` text NOT NULL,
	`canonical_url` text NOT NULL,
	`title` text NOT NULL,
	`company` text,
	`location` text,
	`remote_type` text,
	`seniority` text,
	`posted_at` text,
	`discovered_at` text NOT NULL,
	`last_checked_at` text,
	`posting_status` text DEFAULT 'unknown' NOT NULL,
	`salary_min` real,
	`salary_max` real,
	`currency` text,
	`sponsorship` text DEFAULT 'unknown' NOT NULL,
	`snippet` text,
	`description` text,
	`content_hash` text,
	`is_new` integer DEFAULT true NOT NULL,
	`dismissed` integer DEFAULT false NOT NULL,
	`saved_job_id` text,
	`is_fixture` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`saved_search_id`) REFERENCES `saved_searches`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `discovered_canonical_uq` ON `discovered_jobs` (`user_id`,`canonical_url`);--> statement-breakpoint
CREATE TABLE `documents` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`filename` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`category` text DEFAULT 'other' NOT NULL,
	`file_path` text NOT NULL,
	`sha256` text NOT NULL,
	`job_id` text,
	`evidence_id` text,
	`notes` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`evidence_id`) REFERENCES `evidence`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `documents_user_idx` ON `documents` (`user_id`);--> statement-breakpoint
CREATE TABLE `education` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`institution` text NOT NULL,
	`degree` text,
	`field` text,
	`start_date` text,
	`end_date` text,
	`grade` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`confidence` real,
	`source_span` text,
	`uncertain_fields` text DEFAULT '[]' NOT NULL,
	`approved_at` text,
	`archived_at` text,
	`revision` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `education_user_idx` ON `education` (`user_id`);--> statement-breakpoint
CREATE TABLE `evidence` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`parent_type` text DEFAULT 'general' NOT NULL,
	`parent_id` text,
	`kind` text DEFAULT 'achievement' NOT NULL,
	`claim` text NOT NULL,
	`metric_name` text,
	`metric_value` text,
	`metric_unit` text,
	`timeframe` text,
	`baseline` text,
	`contribution` text DEFAULT 'unknown' NOT NULL,
	`outcome_stage` text,
	`supporting_note` text,
	`attachment_document_id` text,
	`skill_names` text DEFAULT '[]' NOT NULL,
	`invalidated_reason` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`confidence` real,
	`source_span` text,
	`uncertain_fields` text DEFAULT '[]' NOT NULL,
	`approved_at` text,
	`archived_at` text,
	`revision` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `evidence_user_idx` ON `evidence` (`user_id`);--> statement-breakpoint
CREATE INDEX `evidence_parent_idx` ON `evidence` (`parent_type`,`parent_id`);--> statement-breakpoint
CREATE TABLE `evidence_revisions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`evidence_id` text NOT NULL,
	`revision` integer NOT NULL,
	`snapshot` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `evidence_rev_idx` ON `evidence_revisions` (`evidence_id`);--> statement-breakpoint
CREATE TABLE `experiences` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`employer` text NOT NULL,
	`title` text NOT NULL,
	`employment_type` text,
	`location` text,
	`start_date` text,
	`end_date` text,
	`is_current` integer DEFAULT false NOT NULL,
	`description` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`confidence` real,
	`source_span` text,
	`uncertain_fields` text DEFAULT '[]' NOT NULL,
	`approved_at` text,
	`archived_at` text,
	`revision` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `experiences_user_idx` ON `experiences` (`user_id`);--> statement-breakpoint
CREATE TABLE `fx_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`base` text NOT NULL,
	`quote` text NOT NULL,
	`rate` real NOT NULL,
	`as_of` text NOT NULL,
	`source` text NOT NULL,
	`retrieved_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `interview_feedback` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job_id` text,
	`application_id` text,
	`interview_id` text,
	`round` text,
	`date` text,
	`questions` text DEFAULT '[]' NOT NULL,
	`employer_feedback` text,
	`user_reflection` text,
	`outcome` text,
	`lessons` text,
	`suggestions` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `interview_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job_id` text NOT NULL,
	`version` integer NOT NULL,
	`analysis_version_id` text,
	`research_version_id` text,
	`interview_date` text,
	`hours_per_day` real,
	`rounds` text DEFAULT '[]' NOT NULL,
	`extras` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'not_started' NOT NULL,
	`stale` integer DEFAULT false NOT NULL,
	`model` text,
	`prompt_version` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `interview_plans_job_idx` ON `interview_plans` (`job_id`);--> statement-breakpoint
CREATE TABLE `interview_questions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`plan_id` text,
	`job_id` text,
	`category` text NOT NULL,
	`question` text NOT NULL,
	`intent` text,
	`evidence_ids` text DEFAULT '[]' NOT NULL,
	`story_ids` text DEFAULT '[]' NOT NULL,
	`answer_outline` text,
	`followups` text DEFAULT '[]' NOT NULL,
	`rubric` text DEFAULT '[]' NOT NULL,
	`gaps` text DEFAULT '[]' NOT NULL,
	`is_hypothetical` integer DEFAULT false NOT NULL,
	`user_answer` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`source` text DEFAULT 'ai' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_id`) REFERENCES `interview_plans`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `interview_questions_plan_idx` ON `interview_questions` (`plan_id`);--> statement-breakpoint
CREATE TABLE `interviews` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`application_id` text,
	`job_id` text NOT NULL,
	`round_name` text NOT NULL,
	`round_type` text,
	`scheduled_at` text,
	`timezone` text,
	`duration_minutes` integer,
	`location` text,
	`status` text DEFAULT 'scheduled' NOT NULL,
	`outcome` text,
	`calendar_event_id` text,
	`notes` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `interviews_job_idx` ON `interviews` (`job_id`);--> statement-breakpoint
CREATE TABLE `jd_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job_id` text NOT NULL,
	`version` integer NOT NULL,
	`raw_text` text NOT NULL,
	`source_url` text,
	`retrieved_at` text,
	`content_hash` text NOT NULL,
	`language` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `jd_versions_job_idx` ON `jd_versions` (`job_id`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`company_id` text,
	`title` text NOT NULL,
	`company_name` text,
	`location_text` text,
	`locations` text DEFAULT '[]' NOT NULL,
	`location_confirmed` integer DEFAULT false NOT NULL,
	`country_code` text,
	`work_model` text,
	`seniority` text,
	`language` text,
	`source` text DEFAULT 'paste' NOT NULL,
	`source_url` text,
	`canonical_url` text,
	`content_hash` text,
	`status` text DEFAULT 'saved' NOT NULL,
	`status_changed_at` text,
	`duplicate_of_job_id` text,
	`duplicate_decision` text,
	`current_jd_version_id` text,
	`metadata` text DEFAULT '{}' NOT NULL,
	`analysis_status` text DEFAULT 'not_started' NOT NULL,
	`resume_status` text DEFAULT 'not_started' NOT NULL,
	`research_status` text DEFAULT 'not_started' NOT NULL,
	`prep_status` text DEFAULT 'not_started' NOT NULL,
	`archived_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `jobs_user_idx` ON `jobs` (`user_id`);--> statement-breakpoint
CREATE INDEX `jobs_canonical_idx` ON `jobs` (`user_id`,`canonical_url`);--> statement-breakpoint
CREATE INDEX `jobs_hash_idx` ON `jobs` (`user_id`,`content_hash`);--> statement-breakpoint
CREATE TABLE `learning_resources` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`skill` text NOT NULL,
	`title` text NOT NULL,
	`url` text,
	`origin` text NOT NULL,
	`source_id` text,
	`verified_at` text,
	`notes` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `learning_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`skill` text NOT NULL,
	`title` text NOT NULL,
	`type` text NOT NULL,
	`content` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'todo' NOT NULL,
	`priority_score` real,
	`goal` text,
	`target_date` text,
	`completed_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `locale_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text,
	`code` text NOT NULL,
	`name` text NOT NULL,
	`version` integer NOT NULL,
	`rules` text NOT NULL,
	`sources` text DEFAULT '[]' NOT NULL,
	`verification_status` text DEFAULT 'unverified' NOT NULL,
	`reviewed_at` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `locale_rules_code_idx` ON `locale_rules` (`code`,`user_id`);--> statement-breakpoint
CREATE TABLE `matches` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`analysis_version_id` text NOT NULL,
	`requirement_id` text NOT NULL,
	`state` text NOT NULL,
	`evidence_ids` text DEFAULT '[]' NOT NULL,
	`rationale` text,
	`gap_type` text,
	`user_override` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`analysis_version_id`) REFERENCES `analysis_versions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`requirement_id`) REFERENCES `requirements`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `matches_analysis_idx` ON `matches` (`analysis_version_id`);--> statement-breakpoint
CREATE TABLE `mining_questions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`target_type` text NOT NULL,
	`target_id` text,
	`topic_key` text NOT NULL,
	`question` text NOT NULL,
	`focus` text,
	`answer` text,
	`answer_state` text DEFAULT 'unanswered' NOT NULL,
	`suggested_phrasing` text,
	`gap_type` text,
	`draft_evidence_id` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mining_user_idx` ON `mining_questions` (`user_id`);--> statement-breakpoint
CREATE INDEX `mining_topic_idx` ON `mining_questions` (`user_id`,`topic_key`);--> statement-breakpoint
CREATE TABLE `mock_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job_id` text,
	`role` text NOT NULL,
	`round` text NOT NULL,
	`difficulty` text DEFAULT 'medium' NOT NULL,
	`total_questions` integer DEFAULT 5 NOT NULL,
	`company_focus` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`current_index` integer DEFAULT 0 NOT NULL,
	`summary` text,
	`model` text,
	`prompt_version` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `mock_turns` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`session_id` text NOT NULL,
	`idx` integer NOT NULL,
	`question` text NOT NULL,
	`category` text,
	`answer` text,
	`followup_question` text,
	`followup_answer` text,
	`rubric` text DEFAULT '[]' NOT NULL,
	`overall_note` text,
	`evaluation_status` text DEFAULT 'pending' NOT NULL,
	`attempt` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`session_id`) REFERENCES `mock_sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `mock_turns_session_idx` ON `mock_turns` (`session_id`);--> statement-breakpoint
CREATE TABLE `offer_scenarios` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`offer_ids` text DEFAULT '[]' NOT NULL,
	`base_currency` text DEFAULT 'USD' NOT NULL,
	`factors` text DEFAULT '[]' NOT NULL,
	`ratings` text DEFAULT '{}' NOT NULL,
	`fx` text DEFAULT '{}' NOT NULL,
	`assumptions` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `offers` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job_id` text,
	`application_id` text,
	`label` text NOT NULL,
	`base_salary` real,
	`currency` text,
	`frequency` text DEFAULT 'annual' NOT NULL,
	`hours_per_week` real,
	`bonus` text,
	`equity` text,
	`benefits` text,
	`leave_days` real,
	`work_model` text,
	`probation` text,
	`notice` text,
	`relocation` text,
	`visa` text,
	`deadline` text,
	`notes` text,
	`net_estimate` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `outreach_drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job_id` text,
	`contact_id` text,
	`type` text NOT NULL,
	`tone` text,
	`recipient` text,
	`char_limit` integer,
	`content` text NOT NULL,
	`variants` text DEFAULT '[]' NOT NULL,
	`evidence_ids` text DEFAULT '[]' NOT NULL,
	`missing_info` text DEFAULT '[]' NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`parent_id` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`sent_at` text,
	`sent_channel` text,
	`model` text,
	`prompt_version` text,
	`stale` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `outreach_job_idx` ON `outreach_drafts` (`job_id`);--> statement-breakpoint
CREATE TABLE `preferences` (
	`user_id` text PRIMARY KEY NOT NULL,
	`target_roles` text DEFAULT '[]' NOT NULL,
	`industries` text DEFAULT '[]' NOT NULL,
	`countries` text DEFAULT '[]' NOT NULL,
	`languages` text DEFAULT '[]' NOT NULL,
	`compensation_min` real,
	`compensation_currency` text,
	`compensation_notes` text,
	`work_authorisation` text DEFAULT '[]' NOT NULL,
	`notice_period` text,
	`work_model` text,
	`relocation_priorities` text,
	`ui_locale` text DEFAULT 'en' NOT NULL,
	`timezone` text,
	`settings` text DEFAULT '{}' NOT NULL,
	`onboarding_completed_at` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `prep_tasks` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`plan_id` text,
	`job_id` text,
	`task_key` text,
	`title` text NOT NULL,
	`description` text,
	`category` text,
	`day_index` integer,
	`due_date` text,
	`completed_at` text,
	`origin` text DEFAULT 'plan' NOT NULL,
	`is_inferred` integer DEFAULT true NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`plan_id`) REFERENCES `interview_plans`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `prep_tasks_job_idx` ON `prep_tasks` (`job_id`);--> statement-breakpoint
CREATE TABLE `profile_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`document_id` text,
	`filename` text,
	`mime` text,
	`raw_text` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`extraction` text,
	`warnings` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `profiles` (
	`user_id` text PRIMARY KEY NOT NULL,
	`full_name` text,
	`headline` text,
	`email` text,
	`phone` text,
	`city` text,
	`country` text,
	`links` text DEFAULT '[]' NOT NULL,
	`summary` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `projects` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`experience_id` text,
	`name` text NOT NULL,
	`business_problem` text,
	`context_domain` text,
	`users` text,
	`scope` text,
	`personal_role` text,
	`ownership` text,
	`decisions` text,
	`collaboration` text,
	`technical_involvement` text,
	`outcome` text,
	`project_status` text,
	`start_date` text,
	`end_date` text,
	`confidentiality` text DEFAULT 'internal' NOT NULL,
	`skill_names` text DEFAULT '[]' NOT NULL,
	`domains` text DEFAULT '[]' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`confidence` real,
	`source_span` text,
	`uncertain_fields` text DEFAULT '[]' NOT NULL,
	`approved_at` text,
	`archived_at` text,
	`revision` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`experience_id`) REFERENCES `experiences`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `projects_user_idx` ON `projects` (`user_id`);--> statement-breakpoint
CREATE TABLE `provider_connections` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`provider` text NOT NULL,
	`status` text DEFAULT 'untested' NOT NULL,
	`encrypted_secret` text,
	`config` text DEFAULT '{}' NOT NULL,
	`scopes` text DEFAULT '[]' NOT NULL,
	`consent_at` text,
	`last_tested_at` text,
	`last_error` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `provider_user_provider_uq` ON `provider_connections` (`user_id`,`provider`);--> statement-breakpoint
CREATE TABLE `requirements` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job_id` text NOT NULL,
	`jd_version_id` text NOT NULL,
	`span_start` integer,
	`span_end` integer,
	`quote` text,
	`term` text NOT NULL,
	`normalized_term` text NOT NULL,
	`category` text NOT NULL,
	`mandatory_state` text NOT NULL,
	`priority` text DEFAULT 'medium' NOT NULL,
	`critical` integer DEFAULT false NOT NULL,
	`is_hard_condition` integer DEFAULT false NOT NULL,
	`rationale` text,
	`dedup_key` text NOT NULL,
	`origin` text DEFAULT 'ai' NOT NULL,
	`user_corrected` integer DEFAULT false NOT NULL,
	`excluded` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`jd_version_id`) REFERENCES `jd_versions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `requirements_job_idx` ON `requirements` (`job_id`);--> statement-breakpoint
CREATE INDEX `requirements_jdv_idx` ON `requirements` (`jd_version_id`);--> statement-breakpoint
CREATE TABLE `research_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`company_id` text,
	`job_id` text,
	`version` integer NOT NULL,
	`status` text NOT NULL,
	`findings` text DEFAULT '[]' NOT NULL,
	`source_ids` text DEFAULT '[]' NOT NULL,
	`unknowns` text DEFAULT '[]' NOT NULL,
	`conflicts` text DEFAULT '[]' NOT NULL,
	`manual_notes` text,
	`error` text,
	`model` text,
	`prompt_version` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`company_id`) REFERENCES `companies`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `research_company_idx` ON `research_versions` (`company_id`);--> statement-breakpoint
CREATE TABLE `resume_exports` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`resume_version_id` text NOT NULL,
	`format` text NOT NULL,
	`filename` text NOT NULL,
	`file_path` text NOT NULL,
	`file_hash` text NOT NULL,
	`size` integer NOT NULL,
	`validated` integer DEFAULT false NOT NULL,
	`validation` text,
	`locale_rule_version` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`resume_version_id`) REFERENCES `resume_versions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `resume_exports_rv_idx` ON `resume_exports` (`resume_version_id`);--> statement-breakpoint
CREATE TABLE `resume_reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`resume_version_id` text NOT NULL,
	`perspectives` text DEFAULT '[]' NOT NULL,
	`applied_suggestion_ids` text DEFAULT '[]' NOT NULL,
	`model` text,
	`prompt_version` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`resume_version_id`) REFERENCES `resume_versions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `resume_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job_id` text,
	`parent_version_id` text,
	`version` integer NOT NULL,
	`name` text NOT NULL,
	`locale_code` text DEFAULT 'GENERIC' NOT NULL,
	`locale_rule_id` text,
	`locale_rule_version` integer,
	`template_id` text DEFAULT 'ats-single-column' NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`content` text NOT NULL,
	`diff` text,
	`warnings` text DEFAULT '[]' NOT NULL,
	`claim_review` text,
	`validation` text,
	`source` text DEFAULT 'generated' NOT NULL,
	`analysis_version_id` text,
	`evidence_ids` text DEFAULT '[]' NOT NULL,
	`evidence_revision_ids` text DEFAULT '[]' NOT NULL,
	`model` text,
	`prompt_version` text,
	`manual_exception` text,
	`stale` integer DEFAULT false NOT NULL,
	`approved_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `resume_versions_user_idx` ON `resume_versions` (`user_id`);--> statement-breakpoint
CREATE INDEX `resume_versions_job_idx` ON `resume_versions` (`job_id`);--> statement-breakpoint
CREATE TABLE `runs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`job_id` text NOT NULL,
	`jd_version_id` text NOT NULL,
	`status` text NOT NULL,
	`steps` text NOT NULL,
	`idempotency_key` text,
	`cancel_requested` integer DEFAULT false NOT NULL,
	`next_action` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `runs_job_idx` ON `runs` (`job_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `runs_idem_uq` ON `runs` (`user_id`,`idempotency_key`);--> statement-breakpoint
CREATE TABLE `saved_searches` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`query` text NOT NULL,
	`filters` text DEFAULT '{}' NOT NULL,
	`source_kinds` text DEFAULT '[]' NOT NULL,
	`board_tokens` text DEFAULT '[]' NOT NULL,
	`cadence` text DEFAULT 'manual' NOT NULL,
	`scheduler_enabled` integer DEFAULT false NOT NULL,
	`email_alerts` integer DEFAULT false NOT NULL,
	`last_run_at` text,
	`next_run_at` text,
	`last_error` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `scheduled_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`ref_id` text,
	`status` text NOT NULL,
	`started_at` text NOT NULL,
	`finished_at` text,
	`error` text,
	`result` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `screening_answers` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`question` text NOT NULL,
	`answer` text NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`evidence_ids` text DEFAULT '[]' NOT NULL,
	`job_id` text,
	`is_template` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `search_cache` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`query_hash` text NOT NULL,
	`query` text NOT NULL,
	`results` text DEFAULT '[]' NOT NULL,
	`retrieved_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `search_cache_idx` ON `search_cache` (`user_id`,`provider`,`query_hash`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sessions_user_idx` ON `sessions` (`user_id`);--> statement-breakpoint
CREATE TABLE `skills` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`name` text NOT NULL,
	`category` text,
	`proficiency` text,
	`years` real,
	`evidence_note` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`confidence` real,
	`source_span` text,
	`uncertain_fields` text DEFAULT '[]' NOT NULL,
	`approved_at` text,
	`archived_at` text,
	`revision` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `skills_user_idx` ON `skills` (`user_id`);--> statement-breakpoint
CREATE TABLE `sources` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`url` text,
	`title` text,
	`publisher` text,
	`published_at` text,
	`retrieved_at` text NOT NULL,
	`origin` text NOT NULL,
	`snippet` text,
	`content_excerpt` text,
	`content_hash` text,
	`is_fixture` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `sources_user_idx` ON `sources` (`user_id`);--> statement-breakpoint
CREATE TABLE `stories` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`title` text NOT NULL,
	`situation` text,
	`task` text,
	`action` text,
	`result` text,
	`evidence_ids` text DEFAULT '[]' NOT NULL,
	`tags` text DEFAULT '[]' NOT NULL,
	`potential_questions` text DEFAULT '[]' NOT NULL,
	`stale` integer DEFAULT false NOT NULL,
	`status` text DEFAULT 'draft' NOT NULL,
	`source` text DEFAULT 'manual' NOT NULL,
	`confidence` real,
	`source_span` text,
	`uncertain_fields` text DEFAULT '[]' NOT NULL,
	`approved_at` text,
	`archived_at` text,
	`revision` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `stories_user_idx` ON `stories` (`user_id`);--> statement-breakpoint
CREATE TABLE `sync_suggestions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`provider` text NOT NULL,
	`kind` text NOT NULL,
	`external_id` text NOT NULL,
	`summary` text NOT NULL,
	`payload` text DEFAULT '{}' NOT NULL,
	`job_id` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sync_suggestion_ext_uq` ON `sync_suggestions` (`user_id`,`provider`,`external_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`display_name` text NOT NULL,
	`password_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);