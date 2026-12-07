CREATE TABLE public.admin_audit_logs (
    id uuid DEFAULT gen_random_uuid(),
    admin_user_id uuid,
    action text,
    target_id text,
    created_at timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE public.admin_login_attempts (
    ip_hash text,
    created_at timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE public.admin_roles (
    id uuid DEFAULT gen_random_uuid(),
    code text,
    name text,
    permissions jsonb DEFAULT '[]'::jsonb,
    created_at timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE public.admin_sessions (
    id uuid DEFAULT gen_random_uuid(),
    admin_user_id uuid,
    token_hash text,
    expires_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE public.admin_users (
    id uuid DEFAULT gen_random_uuid(),
    username text,
    password_hash text,
    display_name text,
    status text DEFAULT 'active'::text,
    role_ids jsonb DEFAULT '[]'::jsonb,
    created_at timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE public.ai_connections (
    id text,
    encrypted_key text,
    key_hint text,
    version integer,
    updated_at timestamp with time zone DEFAULT now(),
    updated_by uuid,
    encryption_context text,
    balance_result jsonb,
    balance_next_refresh_at timestamp with time zone DEFAULT (now() + '04:00:00'::interval),
    balance_lease_token uuid,
    balance_lease_until timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE public.ai_provider_balances (
    provider text,
    result jsonb,
    next_refresh_at timestamp with time zone DEFAULT (now() + '04:00:00'::interval),
    lease_token uuid,
    lease_until timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE public.ai_settings (
    id text,
    models jsonb,
    runtime jsonb DEFAULT '{}'::jsonb,
    version integer,
    updated_at timestamp with time zone DEFAULT now(),
    limits jsonb DEFAULT '{"capacity": 50, "concurrency": 2, "extraConcurrency": 0, "priorityCapacity": 20}'::jsonb
);
--> statement-breakpoint
CREATE TABLE public.ai_tasks (
    id uuid,
    admin_user_id uuid,
    kind text,
    status text,
    input jsonb,
    result jsonb,
    error_code text,
    error_message text,
    created_at timestamp with time zone DEFAULT now(),
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    deadline_at timestamp with time zone,
    queue_scope text DEFAULT 'chat'::text,
    queue_priority integer DEFAULT 10,
    lease_token uuid,
    lease_until timestamp with time zone,
    wake_pending boolean DEFAULT true,
    chat_round_id uuid,
    chat_retry_request_id uuid,
    estimated_duration_ms integer
)
PARTITION BY LIST (queue_scope);
--> statement-breakpoint
CREATE TABLE public.ai_tasks_chat (
    id uuid,
    admin_user_id uuid,
    kind text,
    status text,
    input jsonb,
    result jsonb,
    error_code text,
    error_message text,
    created_at timestamp with time zone DEFAULT now(),
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    deadline_at timestamp with time zone,
    queue_scope text DEFAULT 'chat'::text,
    queue_priority integer DEFAULT 10,
    lease_token uuid,
    lease_until timestamp with time zone,
    wake_pending boolean DEFAULT true,
    chat_round_id uuid,
    chat_retry_request_id uuid,
    estimated_duration_ms integer
);
--> statement-breakpoint
CREATE TABLE public.ai_tasks_image (
    id uuid,
    admin_user_id uuid,
    kind text,
    status text,
    input jsonb,
    result jsonb,
    error_code text,
    error_message text,
    created_at timestamp with time zone DEFAULT now(),
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    deadline_at timestamp with time zone,
    queue_scope text DEFAULT 'chat'::text,
    queue_priority integer DEFAULT 10,
    lease_token uuid,
    lease_until timestamp with time zone,
    wake_pending boolean DEFAULT true,
    chat_round_id uuid,
    chat_retry_request_id uuid,
    estimated_duration_ms integer
);
--> statement-breakpoint
CREATE TABLE public.ai_tasks_image_edit (
    id uuid,
    admin_user_id uuid,
    kind text,
    status text,
    input jsonb,
    result jsonb,
    error_code text,
    error_message text,
    created_at timestamp with time zone DEFAULT now(),
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    deadline_at timestamp with time zone,
    queue_scope text DEFAULT 'chat'::text,
    queue_priority integer DEFAULT 10,
    lease_token uuid,
    lease_until timestamp with time zone,
    wake_pending boolean DEFAULT true,
    chat_round_id uuid,
    chat_retry_request_id uuid,
    estimated_duration_ms integer
);
--> statement-breakpoint
CREATE TABLE public.ai_tasks_other (
    id uuid,
    admin_user_id uuid,
    kind text,
    status text,
    input jsonb,
    result jsonb,
    error_code text,
    error_message text,
    created_at timestamp with time zone DEFAULT now(),
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    deadline_at timestamp with time zone,
    queue_scope text DEFAULT 'chat'::text,
    queue_priority integer DEFAULT 10,
    lease_token uuid,
    lease_until timestamp with time zone,
    wake_pending boolean DEFAULT true,
    chat_round_id uuid,
    chat_retry_request_id uuid,
    estimated_duration_ms integer
);
--> statement-breakpoint
CREATE TABLE public.ai_tasks_speech (
    id uuid,
    admin_user_id uuid,
    kind text,
    status text,
    input jsonb,
    result jsonb,
    error_code text,
    error_message text,
    created_at timestamp with time zone DEFAULT now(),
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    deadline_at timestamp with time zone,
    queue_scope text DEFAULT 'chat'::text,
    queue_priority integer DEFAULT 10,
    lease_token uuid,
    lease_until timestamp with time zone,
    wake_pending boolean DEFAULT true,
    chat_round_id uuid,
    chat_retry_request_id uuid,
    estimated_duration_ms integer
);
--> statement-breakpoint
CREATE TABLE public.ai_tasks_video (
    id uuid,
    admin_user_id uuid,
    kind text,
    status text,
    input jsonb,
    result jsonb,
    error_code text,
    error_message text,
    created_at timestamp with time zone DEFAULT now(),
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    deadline_at timestamp with time zone,
    queue_scope text DEFAULT 'chat'::text,
    queue_priority integer DEFAULT 10,
    lease_token uuid,
    lease_until timestamp with time zone,
    wake_pending boolean DEFAULT true,
    chat_round_id uuid,
    chat_retry_request_id uuid,
    estimated_duration_ms integer
);
--> statement-breakpoint
CREATE TABLE public.asset_catalog (
    id text,
    kind text,
    name text,
    icon text,
    price integer,
    growth integer,
    sort_order integer,
    enabled boolean DEFAULT true,
    version integer DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE public.character_affinities (
    user_id uuid,
    character_id uuid,
    value integer,
    highest integer,
    updated_at timestamp with time zone DEFAULT now(),
    completed_at timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE public.character_affinity_events (
    user_id uuid,
    character_id uuid,
    source_id uuid,
    source text,
    day text,
    units integer,
    reason text,
    created_at timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE public.character_favorites (
    user_id uuid,
    character_id uuid,
    created_at timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE public.character_market_access (
    offer_id uuid,
    user_id uuid
);
--> statement-breakpoint
CREATE TABLE public.character_market_offers (
    id uuid,
    character_id uuid,
    seller_id uuid,
    buyer_id uuid,
    kind text,
    status text,
    price integer,
    note text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE public.character_settings (
    id text,
    greetings jsonb DEFAULT '[]'::jsonb,
    version integer DEFAULT 1,
    updated_at timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE public.character_statistics (
    character_id uuid,
    likes bigint,
    views bigint,
    chat_credits bigint,
    heart_tickets bigint,
    images bigint,
    audio_messages bigint,
    videos bigint,
    call_seconds bigint,
    source_version bigint,
    updated_at timestamp with time zone DEFAULT now(),
    favorites bigint,
    chat_starts bigint
);
--> statement-breakpoint
CREATE TABLE public.characters (
    id uuid DEFAULT gen_random_uuid(),
    name text,
    description text,
    greeting text,
    created_at timestamp with time zone DEFAULT now(),
    gender text,
    age integer,
    occupation text,
    tags jsonb DEFAULT '[]'::jsonb,
    persona text,
    cover_file_id uuid,
    status text DEFAULT 'draft'::text,
    version integer DEFAULT 1,
    sort_order integer DEFAULT 0,
    published_data jsonb,
    published_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now(),
    media jsonb DEFAULT '[]'::jsonb,
    voice_file_id uuid,
    voice_reference_text text,
    country_region text,
    appearance_style text,
    signature text,
    translations jsonb,
    private_owner_id uuid,
    public_description text,
    photo_reference_file_id uuid
);
--> statement-breakpoint
CREATE TABLE public.chat_conversations (
    id uuid,
    user_id uuid,
    character_id uuid,
    character_name text,
    updated_at timestamp with time zone DEFAULT now(),
    read_through_at timestamp with time zone,
    read_through_id uuid,
    pending_since timestamp with time zone,
    started_at timestamp with time zone,
    context_summary text,
    summary_through_turn integer,
    summary_due_at timestamp with time zone,
    summary_memory_at timestamp with time zone,
    private_mode boolean DEFAULT false,
    is_private boolean DEFAULT false,
    summary_through_at timestamp with time zone,
    summary_through_id uuid
);
--> statement-breakpoint
CREATE TABLE public.chat_memories (
    id uuid,
    conversation_id uuid,
    text text,
    memory_date text,
    content_key text,
    previous_keys text[],
    version integer,
    source_message_id uuid,
    source_task_id uuid,
    source_turn integer,
    updated_at timestamp with time zone,
    changed_at timestamp with time zone,
    memory_time text,
    expires_at timestamp with time zone,
    reminder_only boolean
);
--> statement-breakpoint
CREATE TABLE public.chat_messages (
    id uuid,
    conversation_id uuid,
    task_id uuid,
    turn integer,
    part integer,
    role text,
    text text,
    visible_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    reply_to_message_id uuid,
    reply_round_id uuid,
    reply_language text,
    type text
);
--> statement-breakpoint
CREATE TABLE public.chat_openings (
    id uuid,
    user_id uuid,
    character_id uuid,
    kind text,
    status text,
    reason text,
    due_at timestamp with time zone,
    expires_at timestamp with time zone,
    lease_until timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    finished_at timestamp with time zone,
    local_day text,
    memory_id uuid,
    memory_version integer
);
--> statement-breakpoint
CREATE TABLE public.chat_photos (
    id uuid,
    user_id uuid,
    character_id uuid,
    conversation_id uuid,
    task_id uuid,
    character_name text,
    status text,
    cost integer,
    prompt text,
    provider text,
    location text,
    object_key text,
    mime_type text,
    finished_at timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE public.chat_quota_accounts (
    user_id uuid,
    permanent integer
);
--> statement-breakpoint
CREATE TABLE public.chat_quota_days (
    user_id uuid,
    day text,
    daily_used integer DEFAULT 0,
    check_in_used integer DEFAULT 0,
    check_in_chats integer DEFAULT 0,
    check_in_position integer,
    check_in_reward jsonb
);
--> statement-breakpoint
CREATE TABLE public.chat_reply_rounds (
    id uuid,
    conversation_id uuid,
    through_turn integer,
    language text,
    status text,
    active_task_id uuid,
    read_at timestamp with time zone,
    first_visible_at timestamp with time zone,
    closed_at timestamp with time zone,
    close_reason text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE public.chat_voices (
    id uuid,
    conversation_id uuid,
    task_id uuid,
    status text,
    cost integer,
    duration_ms integer,
    provider text,
    location text,
    object_key text,
    mime_type text
);
--> statement-breakpoint
CREATE TABLE public.commerce_orders (
    id uuid,
    user_id uuid,
    request_id uuid,
    kind text,
    payment text,
    status text,
    quote jsonb,
    term jsonb,
    paid_at timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE public.feedback (
    id uuid,
    user_id uuid,
    title text,
    content text,
    category text DEFAULT 'other'::text,
    contact text,
    status text DEFAULT 'pending'::text,
    version integer DEFAULT 1,
    handler_admin_id uuid,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    closed_at timestamp with time zone,
    diagnostics jsonb,
    submitted_ip inet
);
--> statement-breakpoint
CREATE TABLE public.feedback_attachments (
    id uuid,
    feedback_id uuid,
    content_type text,
    content bytea,
    "position" integer
);
--> statement-breakpoint
CREATE TABLE public.feedback_entries (
    id uuid,
    feedback_id uuid,
    admin_user_id uuid,
    kind text,
    content text,
    status text,
    created_at timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE public.membership_benefits (
    id text,
    daily_chats integer,
    version integer DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE public.membership_packages (
    months integer,
    plus_price_cents integer,
    plus_x5_price_cents integer,
    daily_chats integer,
    check_in_tickets integer,
    enabled boolean DEFAULT true,
    version integer DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE public.membership_routing (
    id text,
    model_id text,
    version integer DEFAULT 1,
    ordinary_model_id text
);
--> statement-breakpoint
CREATE TABLE public.membership_terms (
    order_id uuid,
    user_id uuid,
    tier text,
    months integer,
    start_at timestamp with time zone,
    end_at timestamp with time zone,
    daily_chats integer,
    check_in_tickets integer
);
--> statement-breakpoint
CREATE TABLE public.recharge_packages (
    id uuid,
    name text,
    price_cents integer,
    stars integer,
    enabled boolean DEFAULT true,
    version integer DEFAULT 1
);
--> statement-breakpoint
CREATE TABLE public.uploaded_files (
    id uuid,
    owner_admin_id uuid,
    provider text,
    location text,
    object_key text,
    original_name text,
    mime_type text,
    size integer,
    status text,
    created_at timestamp with time zone DEFAULT now(),
    width integer,
    height integer,
    duration_ms integer,
    tags jsonb DEFAULT '[]'::jsonb,
    version integer DEFAULT 1,
    deleted_at timestamp with time zone,
    poster_key text
);
--> statement-breakpoint
CREATE TABLE public.user_asset_balances (
    user_id uuid,
    gifted integer,
    paid integer,
    withdrawable integer,
    tickets integer
);
--> statement-breakpoint
CREATE TABLE public.user_asset_operations (
    user_id uuid,
    request_id uuid,
    kind text,
    input jsonb,
    result jsonb,
    created_at timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE public.user_gift_inventory (
    user_id uuid,
    gift_id text,
    quantity integer
);
--> statement-breakpoint
CREATE TABLE public.user_preferences (
    user_id uuid,
    language text DEFAULT 'zh-CN'::text,
    timezone text,
    timezone_set_at timestamp with time zone,
    updated_at timestamp with time zone DEFAULT now(),
    receive_voice boolean DEFAULT true,
    auto_unlock_voice boolean DEFAULT false,
    auto_unlock_image boolean DEFAULT false,
    public_ranking boolean DEFAULT false
);
--> statement-breakpoint
CREATE TABLE public.user_profiles (
    user_id uuid,
    nickname text,
    signature text,
    avatar_path text,
    gender text,
    updated_at timestamp with time zone DEFAULT now(),
    avatar_provider text,
    avatar_location text
);
--> statement-breakpoint
CREATE TABLE public.user_sessions (
    id uuid,
    user_id uuid,
    token_hash text,
    expires_at timestamp with time zone,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    refresh_token_hash text,
    password_fingerprint text
);
--> statement-breakpoint
CREATE TABLE public.users (
    id uuid,
    email text,
    password_hash text,
    status text DEFAULT 'active'::text,
    ban_reason text,
    version integer DEFAULT 1,
    email_verified_at timestamp with time zone,
    last_login_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE public.worker_probe_results (
    id uuid,
    worker_id text,
    completed_at timestamp with time zone DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE ONLY public.ai_tasks ATTACH PARTITION public.ai_tasks_chat FOR VALUES IN ('chat');
--> statement-breakpoint
ALTER TABLE ONLY public.ai_tasks ATTACH PARTITION public.ai_tasks_image FOR VALUES IN ('image');
--> statement-breakpoint
ALTER TABLE ONLY public.ai_tasks ATTACH PARTITION public.ai_tasks_image_edit FOR VALUES IN ('image-edit');
--> statement-breakpoint
ALTER TABLE ONLY public.ai_tasks ATTACH PARTITION public.ai_tasks_other DEFAULT;
--> statement-breakpoint
ALTER TABLE ONLY public.ai_tasks ATTACH PARTITION public.ai_tasks_speech FOR VALUES IN ('speech');
--> statement-breakpoint
ALTER TABLE ONLY public.ai_tasks ATTACH PARTITION public.ai_tasks_video FOR VALUES IN ('video');
--> statement-breakpoint
CREATE INDEX admin_audit_logs_time_idx ON public.admin_audit_logs USING btree (created_at);
--> statement-breakpoint
CREATE INDEX admin_login_attempts_ip_time_idx ON public.admin_login_attempts USING btree (ip_hash, created_at);
--> statement-breakpoint
CREATE INDEX admin_roles_code_idx ON public.admin_roles USING btree (code);
--> statement-breakpoint
CREATE INDEX admin_roles_id_idx ON public.admin_roles USING btree (id);
--> statement-breakpoint
CREATE INDEX admin_sessions_token_idx ON public.admin_sessions USING btree (token_hash);
--> statement-breakpoint
CREATE INDEX admin_sessions_user_idx ON public.admin_sessions USING btree (admin_user_id);
--> statement-breakpoint
CREATE INDEX admin_users_id_idx ON public.admin_users USING btree (id);
--> statement-breakpoint
CREATE INDEX admin_users_username_idx ON public.admin_users USING btree (username);
--> statement-breakpoint
CREATE INDEX ai_connections_id_idx ON public.ai_connections USING btree (id);
--> statement-breakpoint
CREATE INDEX ai_provider_balances_provider_idx ON public.ai_provider_balances USING btree (provider);
--> statement-breakpoint
CREATE INDEX ai_settings_id_idx ON public.ai_settings USING btree (id);
--> statement-breakpoint
CREATE INDEX ai_tasks_owner_time_idx ON ONLY public.ai_tasks USING btree (admin_user_id, created_at);
--> statement-breakpoint
CREATE INDEX ai_tasks_chat_admin_user_id_created_at_idx ON public.ai_tasks_chat USING btree (admin_user_id, created_at);
--> statement-breakpoint
CREATE INDEX ai_tasks_chat_retry_request_idx ON ONLY public.ai_tasks USING btree (chat_retry_request_id) WHERE (chat_retry_request_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX ai_tasks_chat_chat_retry_request_id_idx ON public.ai_tasks_chat USING btree (chat_retry_request_id) WHERE (chat_retry_request_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX ai_tasks_chat_round_idx ON ONLY public.ai_tasks USING btree (chat_round_id, created_at, id) WHERE (chat_round_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX ai_tasks_chat_chat_round_id_created_at_id_idx ON public.ai_tasks_chat USING btree (chat_round_id, created_at, id) WHERE (chat_round_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX ai_tasks_id_idx ON ONLY public.ai_tasks USING btree (id);
--> statement-breakpoint
CREATE INDEX ai_tasks_chat_id_idx ON public.ai_tasks_chat USING btree (id);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_duration_idx ON ONLY public.ai_tasks USING btree (queue_scope, ((input ->> 'modelId'::text)), ((input ->> 'expectedModel'::text)), finished_at DESC NULLS LAST, id DESC NULLS LAST) WHERE ((status = 'completed'::text) AND (queue_scope = ANY (ARRAY['image'::text, 'image-edit'::text])) AND (finished_at > created_at));
--> statement-breakpoint
CREATE INDEX ai_tasks_chat_queue_scope_expr_expr1_finished_at_id_idx ON public.ai_tasks_chat USING btree (queue_scope, ((input ->> 'modelId'::text)), ((input ->> 'expectedModel'::text)), finished_at DESC NULLS LAST, id DESC NULLS LAST) WHERE ((status = 'completed'::text) AND (queue_scope = ANY (ARRAY['image'::text, 'image-edit'::text])) AND (finished_at > created_at));
--> statement-breakpoint
CREATE INDEX ai_tasks_speech_duration_idx ON ONLY public.ai_tasks USING btree (queue_scope, ((input ->> 'modelId'::text)), ((input ->> 'expectedModel'::text)), finished_at DESC NULLS LAST, id DESC NULLS LAST) WHERE ((status = 'completed'::text) AND (queue_scope = 'speech'::text) AND (finished_at > created_at));
--> statement-breakpoint
CREATE INDEX ai_tasks_chat_queue_scope_expr_expr1_finished_at_id_idx1 ON public.ai_tasks_chat USING btree (queue_scope, ((input ->> 'modelId'::text)), ((input ->> 'expectedModel'::text)), finished_at DESC NULLS LAST, id DESC NULLS LAST) WHERE ((status = 'completed'::text) AND (queue_scope = 'speech'::text) AND (finished_at > created_at));
--> statement-breakpoint
CREATE INDEX ai_tasks_lease_idx ON ONLY public.ai_tasks USING btree (queue_scope, lease_until);
--> statement-breakpoint
CREATE INDEX ai_tasks_chat_queue_scope_lease_until_idx ON public.ai_tasks_chat USING btree (queue_scope, lease_until);
--> statement-breakpoint
CREATE INDEX ai_tasks_claim_idx ON ONLY public.ai_tasks USING btree (queue_scope, status, queue_priority, created_at, id);
--> statement-breakpoint
CREATE INDEX ai_tasks_chat_queue_scope_status_queue_priority_created_at__idx ON public.ai_tasks_chat USING btree (queue_scope, status, queue_priority, created_at, id);
--> statement-breakpoint
CREATE INDEX ai_tasks_status_deadline_idx ON ONLY public.ai_tasks USING btree (status, deadline_at);
--> statement-breakpoint
CREATE INDEX ai_tasks_chat_status_deadline_at_idx ON public.ai_tasks_chat USING btree (status, deadline_at);
--> statement-breakpoint
CREATE INDEX ai_tasks_wake_idx ON ONLY public.ai_tasks USING btree (wake_pending, status);
--> statement-breakpoint
CREATE INDEX ai_tasks_chat_wake_pending_status_idx ON public.ai_tasks_chat USING btree (wake_pending, status);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_admin_user_id_created_at_idx ON public.ai_tasks_image USING btree (admin_user_id, created_at);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_chat_retry_request_id_idx ON public.ai_tasks_image USING btree (chat_retry_request_id) WHERE (chat_retry_request_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_chat_round_id_created_at_id_idx ON public.ai_tasks_image USING btree (chat_round_id, created_at, id) WHERE (chat_round_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_edit_admin_user_id_created_at_idx ON public.ai_tasks_image_edit USING btree (admin_user_id, created_at);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_edit_chat_retry_request_id_idx ON public.ai_tasks_image_edit USING btree (chat_retry_request_id) WHERE (chat_retry_request_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_edit_chat_round_id_created_at_id_idx ON public.ai_tasks_image_edit USING btree (chat_round_id, created_at, id) WHERE (chat_round_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_edit_id_idx ON public.ai_tasks_image_edit USING btree (id);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_edit_queue_scope_expr_expr1_finished_at_id_idx ON public.ai_tasks_image_edit USING btree (queue_scope, ((input ->> 'modelId'::text)), ((input ->> 'expectedModel'::text)), finished_at DESC NULLS LAST, id DESC NULLS LAST) WHERE ((status = 'completed'::text) AND (queue_scope = ANY (ARRAY['image'::text, 'image-edit'::text])) AND (finished_at > created_at));
--> statement-breakpoint
CREATE INDEX ai_tasks_image_edit_queue_scope_expr_expr1_finished_at_id_idx1 ON public.ai_tasks_image_edit USING btree (queue_scope, ((input ->> 'modelId'::text)), ((input ->> 'expectedModel'::text)), finished_at DESC NULLS LAST, id DESC NULLS LAST) WHERE ((status = 'completed'::text) AND (queue_scope = 'speech'::text) AND (finished_at > created_at));
--> statement-breakpoint
CREATE INDEX ai_tasks_image_edit_queue_scope_lease_until_idx ON public.ai_tasks_image_edit USING btree (queue_scope, lease_until);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_edit_queue_scope_status_queue_priority_creat_idx ON public.ai_tasks_image_edit USING btree (queue_scope, status, queue_priority, created_at, id);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_edit_status_deadline_at_idx ON public.ai_tasks_image_edit USING btree (status, deadline_at);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_edit_wake_pending_status_idx ON public.ai_tasks_image_edit USING btree (wake_pending, status);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_id_idx ON public.ai_tasks_image USING btree (id);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_queue_scope_expr_expr1_finished_at_id_idx ON public.ai_tasks_image USING btree (queue_scope, ((input ->> 'modelId'::text)), ((input ->> 'expectedModel'::text)), finished_at DESC NULLS LAST, id DESC NULLS LAST) WHERE ((status = 'completed'::text) AND (queue_scope = ANY (ARRAY['image'::text, 'image-edit'::text])) AND (finished_at > created_at));
--> statement-breakpoint
CREATE INDEX ai_tasks_image_queue_scope_expr_expr1_finished_at_id_idx1 ON public.ai_tasks_image USING btree (queue_scope, ((input ->> 'modelId'::text)), ((input ->> 'expectedModel'::text)), finished_at DESC NULLS LAST, id DESC NULLS LAST) WHERE ((status = 'completed'::text) AND (queue_scope = 'speech'::text) AND (finished_at > created_at));
--> statement-breakpoint
CREATE INDEX ai_tasks_image_queue_scope_lease_until_idx ON public.ai_tasks_image USING btree (queue_scope, lease_until);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_queue_scope_status_queue_priority_created_at_idx ON public.ai_tasks_image USING btree (queue_scope, status, queue_priority, created_at, id);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_status_deadline_at_idx ON public.ai_tasks_image USING btree (status, deadline_at);
--> statement-breakpoint
CREATE INDEX ai_tasks_image_wake_pending_status_idx ON public.ai_tasks_image USING btree (wake_pending, status);
--> statement-breakpoint
CREATE INDEX ai_tasks_other_admin_user_id_created_at_idx ON public.ai_tasks_other USING btree (admin_user_id, created_at);
--> statement-breakpoint
CREATE INDEX ai_tasks_other_chat_retry_request_id_idx ON public.ai_tasks_other USING btree (chat_retry_request_id) WHERE (chat_retry_request_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX ai_tasks_other_chat_round_id_created_at_id_idx ON public.ai_tasks_other USING btree (chat_round_id, created_at, id) WHERE (chat_round_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX ai_tasks_other_id_idx ON public.ai_tasks_other USING btree (id);
--> statement-breakpoint
CREATE INDEX ai_tasks_other_queue_scope_expr_expr1_finished_at_id_idx ON public.ai_tasks_other USING btree (queue_scope, ((input ->> 'modelId'::text)), ((input ->> 'expectedModel'::text)), finished_at DESC NULLS LAST, id DESC NULLS LAST) WHERE ((status = 'completed'::text) AND (queue_scope = ANY (ARRAY['image'::text, 'image-edit'::text])) AND (finished_at > created_at));
--> statement-breakpoint
CREATE INDEX ai_tasks_other_queue_scope_expr_expr1_finished_at_id_idx1 ON public.ai_tasks_other USING btree (queue_scope, ((input ->> 'modelId'::text)), ((input ->> 'expectedModel'::text)), finished_at DESC NULLS LAST, id DESC NULLS LAST) WHERE ((status = 'completed'::text) AND (queue_scope = 'speech'::text) AND (finished_at > created_at));
--> statement-breakpoint
CREATE INDEX ai_tasks_other_queue_scope_lease_until_idx ON public.ai_tasks_other USING btree (queue_scope, lease_until);
--> statement-breakpoint
CREATE INDEX ai_tasks_other_queue_scope_status_queue_priority_created_at_idx ON public.ai_tasks_other USING btree (queue_scope, status, queue_priority, created_at, id);
--> statement-breakpoint
CREATE INDEX ai_tasks_other_status_deadline_at_idx ON public.ai_tasks_other USING btree (status, deadline_at);
--> statement-breakpoint
CREATE INDEX ai_tasks_other_wake_pending_status_idx ON public.ai_tasks_other USING btree (wake_pending, status);
--> statement-breakpoint
CREATE INDEX ai_tasks_speech_admin_user_id_created_at_idx ON public.ai_tasks_speech USING btree (admin_user_id, created_at);
--> statement-breakpoint
CREATE INDEX ai_tasks_speech_chat_retry_request_id_idx ON public.ai_tasks_speech USING btree (chat_retry_request_id) WHERE (chat_retry_request_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX ai_tasks_speech_chat_round_id_created_at_id_idx ON public.ai_tasks_speech USING btree (chat_round_id, created_at, id) WHERE (chat_round_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX ai_tasks_speech_id_idx ON public.ai_tasks_speech USING btree (id);
--> statement-breakpoint
CREATE INDEX ai_tasks_speech_queue_scope_expr_expr1_finished_at_id_idx ON public.ai_tasks_speech USING btree (queue_scope, ((input ->> 'modelId'::text)), ((input ->> 'expectedModel'::text)), finished_at DESC NULLS LAST, id DESC NULLS LAST) WHERE ((status = 'completed'::text) AND (queue_scope = ANY (ARRAY['image'::text, 'image-edit'::text])) AND (finished_at > created_at));
--> statement-breakpoint
CREATE INDEX ai_tasks_speech_queue_scope_expr_expr1_finished_at_id_idx1 ON public.ai_tasks_speech USING btree (queue_scope, ((input ->> 'modelId'::text)), ((input ->> 'expectedModel'::text)), finished_at DESC NULLS LAST, id DESC NULLS LAST) WHERE ((status = 'completed'::text) AND (queue_scope = 'speech'::text) AND (finished_at > created_at));
--> statement-breakpoint
CREATE INDEX ai_tasks_speech_queue_scope_lease_until_idx ON public.ai_tasks_speech USING btree (queue_scope, lease_until);
--> statement-breakpoint
CREATE INDEX ai_tasks_speech_queue_scope_status_queue_priority_created_a_idx ON public.ai_tasks_speech USING btree (queue_scope, status, queue_priority, created_at, id);
--> statement-breakpoint
CREATE INDEX ai_tasks_speech_status_deadline_at_idx ON public.ai_tasks_speech USING btree (status, deadline_at);
--> statement-breakpoint
CREATE INDEX ai_tasks_speech_wake_pending_status_idx ON public.ai_tasks_speech USING btree (wake_pending, status);
--> statement-breakpoint
CREATE INDEX ai_tasks_video_admin_user_id_created_at_idx ON public.ai_tasks_video USING btree (admin_user_id, created_at);
--> statement-breakpoint
CREATE INDEX ai_tasks_video_chat_retry_request_id_idx ON public.ai_tasks_video USING btree (chat_retry_request_id) WHERE (chat_retry_request_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX ai_tasks_video_chat_round_id_created_at_id_idx ON public.ai_tasks_video USING btree (chat_round_id, created_at, id) WHERE (chat_round_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX ai_tasks_video_id_idx ON public.ai_tasks_video USING btree (id);
--> statement-breakpoint
CREATE INDEX ai_tasks_video_queue_scope_expr_expr1_finished_at_id_idx ON public.ai_tasks_video USING btree (queue_scope, ((input ->> 'modelId'::text)), ((input ->> 'expectedModel'::text)), finished_at DESC NULLS LAST, id DESC NULLS LAST) WHERE ((status = 'completed'::text) AND (queue_scope = ANY (ARRAY['image'::text, 'image-edit'::text])) AND (finished_at > created_at));
--> statement-breakpoint
CREATE INDEX ai_tasks_video_queue_scope_expr_expr1_finished_at_id_idx1 ON public.ai_tasks_video USING btree (queue_scope, ((input ->> 'modelId'::text)), ((input ->> 'expectedModel'::text)), finished_at DESC NULLS LAST, id DESC NULLS LAST) WHERE ((status = 'completed'::text) AND (queue_scope = 'speech'::text) AND (finished_at > created_at));
--> statement-breakpoint
CREATE INDEX ai_tasks_video_queue_scope_lease_until_idx ON public.ai_tasks_video USING btree (queue_scope, lease_until);
--> statement-breakpoint
CREATE INDEX ai_tasks_video_queue_scope_status_queue_priority_created_at_idx ON public.ai_tasks_video USING btree (queue_scope, status, queue_priority, created_at, id);
--> statement-breakpoint
CREATE INDEX ai_tasks_video_status_deadline_at_idx ON public.ai_tasks_video USING btree (status, deadline_at);
--> statement-breakpoint
CREATE INDEX ai_tasks_video_wake_pending_status_idx ON public.ai_tasks_video USING btree (wake_pending, status);
--> statement-breakpoint
CREATE INDEX asset_catalog_id_idx ON public.asset_catalog USING btree (id);
--> statement-breakpoint
CREATE INDEX character_affinities_completed_idx ON public.character_affinities USING btree (completed_at, user_id) WHERE (highest >= 10000);
--> statement-breakpoint
CREATE INDEX character_affinities_user_character_idx ON public.character_affinities USING btree (user_id, character_id);
--> statement-breakpoint
CREATE INDEX character_affinity_events_day_idx ON public.character_affinity_events USING btree (user_id, character_id, day, source);
--> statement-breakpoint
CREATE INDEX character_affinity_events_source_idx ON public.character_affinity_events USING btree (source, source_id);
--> statement-breakpoint
CREATE INDEX character_affinity_events_time_idx ON public.character_affinity_events USING btree (created_at, source_id);
--> statement-breakpoint
CREATE INDEX character_favorites_user_character_idx ON public.character_favorites USING btree (user_id, character_id);
--> statement-breakpoint
CREATE INDEX character_settings_id_idx ON public.character_settings USING btree (id);
--> statement-breakpoint
CREATE INDEX character_statistics_character_id_idx ON public.character_statistics USING btree (character_id);
--> statement-breakpoint
CREATE INDEX characters_id_idx ON public.characters USING btree (id);
--> statement-breakpoint
CREATE INDEX characters_status_sort_idx ON public.characters USING btree (status, sort_order);
--> statement-breakpoint
CREATE INDEX chat_conversations_id_idx ON public.chat_conversations USING btree (id);
--> statement-breakpoint
CREATE INDEX chat_conversations_pending_idx ON public.chat_conversations USING btree (pending_since, id) WHERE (pending_since IS NOT NULL);
--> statement-breakpoint
CREATE INDEX chat_conversations_summary_due_idx ON public.chat_conversations USING btree (summary_due_at, id) WHERE (summary_due_at IS NOT NULL);
--> statement-breakpoint
CREATE INDEX chat_conversations_user_character_idx ON public.chat_conversations USING btree (user_id, character_id);
--> statement-breakpoint
CREATE INDEX chat_conversations_user_updated_idx ON public.chat_conversations USING btree (user_id, updated_at, id);
--> statement-breakpoint
CREATE INDEX chat_memories_active_idx ON public.chat_memories USING btree (conversation_id, updated_at, id) WHERE (text IS NOT NULL);
--> statement-breakpoint
CREATE INDEX chat_memories_changed_idx ON public.chat_memories USING btree (conversation_id, changed_at) WHERE (changed_at IS NOT NULL);
--> statement-breakpoint
CREATE INDEX chat_memories_key_idx ON public.chat_memories USING btree (conversation_id, content_key);
--> statement-breakpoint
CREATE INDEX chat_memories_lookup_idx ON public.chat_memories USING btree (conversation_id, id);
--> statement-breakpoint
CREATE INDEX chat_memories_reminder_date_idx ON public.chat_memories USING btree (conversation_id, memory_date) WHERE ((text IS NOT NULL) AND (memory_time IS NULL));
--> statement-breakpoint
CREATE INDEX chat_memories_source_idx ON public.chat_memories USING btree (conversation_id, source_message_id) WHERE (changed_at IS NOT NULL);
--> statement-breakpoint
CREATE INDEX chat_memories_task_idx ON public.chat_memories USING btree (conversation_id, source_task_id) WHERE (changed_at IS NOT NULL);
--> statement-breakpoint
CREATE INDEX chat_messages_conversation_turn_idx ON public.chat_messages USING btree (conversation_id, turn, part);
--> statement-breakpoint
CREATE INDEX chat_messages_delivery_idx ON public.chat_messages USING btree (conversation_id, visible_at, id);
--> statement-breakpoint
CREATE INDEX chat_messages_id_idx ON public.chat_messages USING btree (id);
--> statement-breakpoint
CREATE INDEX chat_messages_pending_reply_idx ON public.chat_messages USING btree (conversation_id, turn) WHERE ((role = 'user'::text) AND (part = 0) AND (task_id IS NULL) AND (reply_round_id IS NULL) AND (reply_language IS NOT NULL));
--> statement-breakpoint
CREATE INDEX chat_messages_ranking_reply_idx ON public.chat_messages USING btree (visible_at, conversation_id) WHERE ((role = 'assistant'::text) AND (part = 1) AND (task_id IS NOT NULL));
--> statement-breakpoint
CREATE INDEX chat_messages_reply_round_idx ON public.chat_messages USING btree (reply_round_id, turn, part) WHERE (reply_round_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX chat_messages_task_idx ON public.chat_messages USING btree (task_id);
--> statement-breakpoint
CREATE INDEX chat_openings_due_idx ON public.chat_openings USING btree (due_at, id) WHERE (status = 'queued'::text);
--> statement-breakpoint
CREATE INDEX chat_openings_expiry_idx ON public.chat_openings USING btree (expires_at) WHERE (status = 'queued'::text);
--> statement-breakpoint
CREATE INDEX chat_openings_id_idx ON public.chat_openings USING btree (id);
--> statement-breakpoint
CREATE INDEX chat_openings_lease_idx ON public.chat_openings USING btree (lease_until) WHERE (status = 'running'::text);
--> statement-breakpoint
CREATE INDEX chat_openings_timed_memory_idx ON public.chat_openings USING btree (memory_id) WHERE ((kind = 'memory-timed'::text) AND (status = 'queued'::text));
--> statement-breakpoint
CREATE INDEX chat_openings_user_character_idx ON public.chat_openings USING btree (user_id, character_id);
--> statement-breakpoint
CREATE INDEX chat_openings_user_kind_idx ON public.chat_openings USING btree (user_id, kind);
--> statement-breakpoint
CREATE INDEX chat_openings_user_visit_day_idx ON public.chat_openings USING btree (user_id, local_day) WHERE (kind = 'return-visit'::text);
--> statement-breakpoint
CREATE INDEX chat_photos_album_idx ON public.chat_photos USING btree (user_id, finished_at, id) WHERE (status = 'ready'::text);
--> statement-breakpoint
CREATE INDEX chat_photos_card_idx ON public.chat_photos USING btree (conversation_id, status);
--> statement-breakpoint
CREATE INDEX chat_photos_id_idx ON public.chat_photos USING btree (id);
--> statement-breakpoint
CREATE INDEX chat_photos_pending_idx ON public.chat_photos USING btree (task_id) WHERE (status = 'pending'::text);
--> statement-breakpoint
CREATE INDEX chat_quota_accounts_user_idx ON public.chat_quota_accounts USING btree (user_id);
--> statement-breakpoint
CREATE INDEX chat_quota_days_user_day_idx ON public.chat_quota_days USING btree (user_id, day);
--> statement-breakpoint
CREATE INDEX chat_reply_rounds_active_task_idx ON public.chat_reply_rounds USING btree (active_task_id) WHERE (active_task_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX chat_reply_rounds_conversation_status_idx ON public.chat_reply_rounds USING btree (conversation_id, status, created_at);
--> statement-breakpoint
CREATE INDEX chat_reply_rounds_id_idx ON public.chat_reply_rounds USING btree (id);
--> statement-breakpoint
CREATE INDEX chat_voices_id_idx ON public.chat_voices USING btree (id);
--> statement-breakpoint
CREATE INDEX chat_voices_task_idx ON public.chat_voices USING btree (task_id) WHERE (status = 'pending'::text);
--> statement-breakpoint
CREATE INDEX commerce_orders_id_idx ON public.commerce_orders USING btree (id);
--> statement-breakpoint
CREATE INDEX commerce_orders_request_idx ON public.commerce_orders USING btree (user_id, request_id);
--> statement-breakpoint
CREATE INDEX commerce_orders_time_idx ON public.commerce_orders USING btree (paid_at, id);
--> statement-breakpoint
CREATE INDEX commerce_orders_user_time_idx ON public.commerce_orders USING btree (user_id, paid_at, id);
--> statement-breakpoint
CREATE INDEX feedback_attachments_feedback_idx ON public.feedback_attachments USING btree (feedback_id, "position");
--> statement-breakpoint
CREATE INDEX feedback_entries_feedback_idx ON public.feedback_entries USING btree (feedback_id, created_at, id);
--> statement-breakpoint
CREATE INDEX feedback_id_idx ON public.feedback USING btree (id);
--> statement-breakpoint
CREATE INDEX feedback_status_created_idx ON public.feedback USING btree (status, created_at, id);
--> statement-breakpoint
CREATE INDEX feedback_user_created_idx ON public.feedback USING btree (user_id, created_at);
--> statement-breakpoint
CREATE INDEX market_access_offer_user_idx ON public.character_market_access USING btree (offer_id, user_id);
--> statement-breakpoint
CREATE INDEX market_offer_buyer_idx ON public.character_market_offers USING btree (buyer_id, updated_at);
--> statement-breakpoint
CREATE INDEX market_offer_character_status_idx ON public.character_market_offers USING btree (character_id, status);
--> statement-breakpoint
CREATE INDEX market_offer_id_idx ON public.character_market_offers USING btree (id);
--> statement-breakpoint
CREATE INDEX market_offer_seller_idx ON public.character_market_offers USING btree (seller_id, updated_at);
--> statement-breakpoint
CREATE INDEX market_offer_status_time_idx ON public.character_market_offers USING btree (status, updated_at, id);
--> statement-breakpoint
CREATE INDEX membership_benefits_id_idx ON public.membership_benefits USING btree (id);
--> statement-breakpoint
CREATE INDEX membership_packages_months_idx ON public.membership_packages USING btree (months);
--> statement-breakpoint
CREATE INDEX membership_routing_id_idx ON public.membership_routing USING btree (id);
--> statement-breakpoint
CREATE INDEX membership_terms_user_end_idx ON public.membership_terms USING btree (user_id, end_at);
--> statement-breakpoint
CREATE INDEX recharge_packages_id_idx ON public.recharge_packages USING btree (id);
--> statement-breakpoint
CREATE INDEX uploaded_files_id_idx ON public.uploaded_files USING btree (id);
--> statement-breakpoint
CREATE INDEX uploaded_files_owner_created_idx ON public.uploaded_files USING btree (owner_admin_id, created_at, id);
--> statement-breakpoint
CREATE INDEX uploaded_files_owner_idx ON public.uploaded_files USING btree (owner_admin_id);
--> statement-breakpoint
CREATE INDEX uploaded_files_tags_idx ON public.uploaded_files USING gin (tags);
--> statement-breakpoint
CREATE INDEX user_asset_balances_user_idx ON public.user_asset_balances USING btree (user_id);
--> statement-breakpoint
CREATE INDEX user_asset_operations_user_request_idx ON public.user_asset_operations USING btree (user_id, request_id);
--> statement-breakpoint
CREATE INDEX user_gift_inventory_user_gift_idx ON public.user_gift_inventory USING btree (user_id, gift_id);
--> statement-breakpoint
CREATE INDEX user_preferences_user_idx ON public.user_preferences USING btree (user_id);
--> statement-breakpoint
CREATE INDEX user_profiles_user_idx ON public.user_profiles USING btree (user_id);
--> statement-breakpoint
CREATE INDEX user_sessions_refresh_idx ON public.user_sessions USING btree (refresh_token_hash);
--> statement-breakpoint
CREATE INDEX user_sessions_token_idx ON public.user_sessions USING btree (token_hash);
--> statement-breakpoint
CREATE INDEX user_sessions_user_idx ON public.user_sessions USING btree (user_id);
--> statement-breakpoint
CREATE INDEX users_email_idx ON public.users USING btree (email);
--> statement-breakpoint
CREATE INDEX users_id_idx ON public.users USING btree (id);
--> statement-breakpoint
CREATE INDEX users_status_created_idx ON public.users USING btree (status, created_at, id);
--> statement-breakpoint
CREATE INDEX worker_probe_results_id_idx ON public.worker_probe_results USING btree (id);
--> statement-breakpoint
ALTER INDEX public.ai_tasks_owner_time_idx ATTACH PARTITION public.ai_tasks_chat_admin_user_id_created_at_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_chat_retry_request_idx ATTACH PARTITION public.ai_tasks_chat_chat_retry_request_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_chat_round_idx ATTACH PARTITION public.ai_tasks_chat_chat_round_id_created_at_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_id_idx ATTACH PARTITION public.ai_tasks_chat_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_image_duration_idx ATTACH PARTITION public.ai_tasks_chat_queue_scope_expr_expr1_finished_at_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_speech_duration_idx ATTACH PARTITION public.ai_tasks_chat_queue_scope_expr_expr1_finished_at_id_idx1;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_lease_idx ATTACH PARTITION public.ai_tasks_chat_queue_scope_lease_until_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_claim_idx ATTACH PARTITION public.ai_tasks_chat_queue_scope_status_queue_priority_created_at__idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_status_deadline_idx ATTACH PARTITION public.ai_tasks_chat_status_deadline_at_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_wake_idx ATTACH PARTITION public.ai_tasks_chat_wake_pending_status_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_owner_time_idx ATTACH PARTITION public.ai_tasks_image_admin_user_id_created_at_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_chat_retry_request_idx ATTACH PARTITION public.ai_tasks_image_chat_retry_request_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_chat_round_idx ATTACH PARTITION public.ai_tasks_image_chat_round_id_created_at_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_owner_time_idx ATTACH PARTITION public.ai_tasks_image_edit_admin_user_id_created_at_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_chat_retry_request_idx ATTACH PARTITION public.ai_tasks_image_edit_chat_retry_request_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_chat_round_idx ATTACH PARTITION public.ai_tasks_image_edit_chat_round_id_created_at_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_id_idx ATTACH PARTITION public.ai_tasks_image_edit_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_image_duration_idx ATTACH PARTITION public.ai_tasks_image_edit_queue_scope_expr_expr1_finished_at_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_speech_duration_idx ATTACH PARTITION public.ai_tasks_image_edit_queue_scope_expr_expr1_finished_at_id_idx1;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_lease_idx ATTACH PARTITION public.ai_tasks_image_edit_queue_scope_lease_until_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_claim_idx ATTACH PARTITION public.ai_tasks_image_edit_queue_scope_status_queue_priority_creat_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_status_deadline_idx ATTACH PARTITION public.ai_tasks_image_edit_status_deadline_at_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_wake_idx ATTACH PARTITION public.ai_tasks_image_edit_wake_pending_status_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_id_idx ATTACH PARTITION public.ai_tasks_image_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_image_duration_idx ATTACH PARTITION public.ai_tasks_image_queue_scope_expr_expr1_finished_at_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_speech_duration_idx ATTACH PARTITION public.ai_tasks_image_queue_scope_expr_expr1_finished_at_id_idx1;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_lease_idx ATTACH PARTITION public.ai_tasks_image_queue_scope_lease_until_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_claim_idx ATTACH PARTITION public.ai_tasks_image_queue_scope_status_queue_priority_created_at_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_status_deadline_idx ATTACH PARTITION public.ai_tasks_image_status_deadline_at_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_wake_idx ATTACH PARTITION public.ai_tasks_image_wake_pending_status_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_owner_time_idx ATTACH PARTITION public.ai_tasks_other_admin_user_id_created_at_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_chat_retry_request_idx ATTACH PARTITION public.ai_tasks_other_chat_retry_request_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_chat_round_idx ATTACH PARTITION public.ai_tasks_other_chat_round_id_created_at_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_id_idx ATTACH PARTITION public.ai_tasks_other_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_image_duration_idx ATTACH PARTITION public.ai_tasks_other_queue_scope_expr_expr1_finished_at_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_speech_duration_idx ATTACH PARTITION public.ai_tasks_other_queue_scope_expr_expr1_finished_at_id_idx1;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_lease_idx ATTACH PARTITION public.ai_tasks_other_queue_scope_lease_until_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_claim_idx ATTACH PARTITION public.ai_tasks_other_queue_scope_status_queue_priority_created_at_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_status_deadline_idx ATTACH PARTITION public.ai_tasks_other_status_deadline_at_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_wake_idx ATTACH PARTITION public.ai_tasks_other_wake_pending_status_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_owner_time_idx ATTACH PARTITION public.ai_tasks_speech_admin_user_id_created_at_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_chat_retry_request_idx ATTACH PARTITION public.ai_tasks_speech_chat_retry_request_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_chat_round_idx ATTACH PARTITION public.ai_tasks_speech_chat_round_id_created_at_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_id_idx ATTACH PARTITION public.ai_tasks_speech_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_image_duration_idx ATTACH PARTITION public.ai_tasks_speech_queue_scope_expr_expr1_finished_at_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_speech_duration_idx ATTACH PARTITION public.ai_tasks_speech_queue_scope_expr_expr1_finished_at_id_idx1;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_lease_idx ATTACH PARTITION public.ai_tasks_speech_queue_scope_lease_until_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_claim_idx ATTACH PARTITION public.ai_tasks_speech_queue_scope_status_queue_priority_created_a_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_status_deadline_idx ATTACH PARTITION public.ai_tasks_speech_status_deadline_at_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_wake_idx ATTACH PARTITION public.ai_tasks_speech_wake_pending_status_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_owner_time_idx ATTACH PARTITION public.ai_tasks_video_admin_user_id_created_at_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_chat_retry_request_idx ATTACH PARTITION public.ai_tasks_video_chat_retry_request_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_chat_round_idx ATTACH PARTITION public.ai_tasks_video_chat_round_id_created_at_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_id_idx ATTACH PARTITION public.ai_tasks_video_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_image_duration_idx ATTACH PARTITION public.ai_tasks_video_queue_scope_expr_expr1_finished_at_id_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_speech_duration_idx ATTACH PARTITION public.ai_tasks_video_queue_scope_expr_expr1_finished_at_id_idx1;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_lease_idx ATTACH PARTITION public.ai_tasks_video_queue_scope_lease_until_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_claim_idx ATTACH PARTITION public.ai_tasks_video_queue_scope_status_queue_priority_created_at_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_status_deadline_idx ATTACH PARTITION public.ai_tasks_video_status_deadline_at_idx;
--> statement-breakpoint
ALTER INDEX public.ai_tasks_wake_idx ATTACH PARTITION public.ai_tasks_video_wake_pending_status_idx;
--> statement-breakpoint
INSERT INTO public.ai_provider_balances (provider, result, next_refresh_at, lease_token, lease_until, updated_at) VALUES ('frwi', NULL, DEFAULT, NULL, NULL, DEFAULT);
--> statement-breakpoint
INSERT INTO public.ai_settings (id, models, runtime, version, updated_at, limits) VALUES ('chat', '[{"id": "legacy-gpt-4.1-mini", "model": "gpt-4.1-mini", "enabled": true}]', '{}', 2, DEFAULT, '{"capacity": 50, "concurrency": 2, "extraConcurrency": 0, "priorityCapacity": 20}');
--> statement-breakpoint
INSERT INTO public.asset_catalog (id, kind, name, icon, price, growth, sort_order, enabled, version) VALUES ('coffee', 'gift', '暖心咖啡', '☕', 20, 2, 10, true, 1);
--> statement-breakpoint
INSERT INTO public.asset_catalog (id, kind, name, icon, price, growth, sort_order, enabled, version) VALUES ('chocolate', 'gift', '心动巧克力', '🍫', 35, 3, 20, true, 1);
--> statement-breakpoint
INSERT INTO public.asset_catalog (id, kind, name, icon, price, growth, sort_order, enabled, version) VALUES ('rose', 'gift', '心意玫瑰', '🌹', 60, 5, 30, true, 1);
--> statement-breakpoint
INSERT INTO public.asset_catalog (id, kind, name, icon, price, growth, sort_order, enabled, version) VALUES ('bouquet', 'gift', '星光花束', '💐', 100, 8, 40, true, 1);
--> statement-breakpoint
INSERT INTO public.asset_catalog (id, kind, name, icon, price, growth, sort_order, enabled, version) VALUES ('musicbox', 'gift', '时光音乐盒', '🎶', 150, 10, 50, true, 1);
--> statement-breakpoint
INSERT INTO public.asset_catalog (id, kind, name, icon, price, growth, sort_order, enabled, version) VALUES ('necklace', 'gift', '星愿项链', '💎', 240, 15, 60, true, 1);
--> statement-breakpoint
INSERT INTO public.asset_catalog (id, kind, name, icon, price, growth, sort_order, enabled, version) VALUES ('heart-ticket', 'ticket', '心动券', '♡', 5, 0, 70, true, 1);
--> statement-breakpoint
INSERT INTO public.character_settings (id, greetings, version, updated_at) VALUES ('global', '["今天过得怎么样？有没有什么想和我聊聊的？", "刚好想找你聊聊，你现在有空吗？", "今天有没有遇到一件让你开心的小事？"]', 1, DEFAULT);
--> statement-breakpoint
INSERT INTO public.membership_benefits (id, daily_chats, version) VALUES ('default', 50, 1);
--> statement-breakpoint
INSERT INTO public.membership_packages (months, plus_price_cents, plus_x5_price_cents, daily_chats, check_in_tickets, enabled, version) VALUES (1, 3900, 12900, 50, 2, true, 2);
--> statement-breakpoint
INSERT INTO public.membership_packages (months, plus_price_cents, plus_x5_price_cents, daily_chats, check_in_tickets, enabled, version) VALUES (3, 10900, 35900, 50, 2, true, 2);
--> statement-breakpoint
INSERT INTO public.membership_packages (months, plus_price_cents, plus_x5_price_cents, daily_chats, check_in_tickets, enabled, version) VALUES (12, 39900, 129900, 50, 2, true, 2);
--> statement-breakpoint
INSERT INTO public.membership_routing (id, model_id, version, ordinary_model_id) VALUES ('chat', NULL, 1, NULL);
--> statement-breakpoint
INSERT INTO public.recharge_packages (id, name, price_cents, stars, enabled, version) VALUES ('4aacf100-0000-4000-8000-000000000001', '轻量补充', 1000, 100, true, 1);
--> statement-breakpoint
INSERT INTO public.recharge_packages (id, name, price_cents, stars, enabled, version) VALUES ('4aacf100-0000-4000-8000-000000000002', '日常陪伴', 5000, 500, true, 1);
