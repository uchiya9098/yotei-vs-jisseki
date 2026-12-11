-- ============================================================
-- 追加マイグレーション：カテゴリ列と「カテゴリ／よくやる行動」設定
--
--   - tasks / actual_logs に nullable の category 列（カテゴリid）を追加。
--     既存の行は **すべて null のまま**（値の変更・削除なし）。
--     null の行は、表示・集計のときだけタイトルのキーワードから判定します（保存はしません）。
--   - user_settings テーブル（1ユーザー1行）：自分で作成・編集したカテゴリとプリセットを保存。
--     行が無いときはアプリ内の既定値を使います。
--   - 何度実行しても安全（idempotent）。
--
-- 適用: Supabase の SQL Editor で実行（001〜006 の後）。
-- ※ アプリを更新する前、または同時に実行してください。未適用のままだと
--   予定・実績の保存（category を含むため）やゲストデータの同期が失敗します。
-- ============================================================

alter table public.tasks add column if not exists category text;
alter table public.actual_logs add column if not exists category text;

create table if not exists public.user_settings (
  user_id uuid primary key references public.users (id) on delete cascade,
  categories jsonb not null default '[]'::jsonb,
  presets jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.user_settings enable row level security;

drop policy if exists "user_settings_select_own" on public.user_settings;
drop policy if exists "user_settings_insert_own" on public.user_settings;
drop policy if exists "user_settings_update_own" on public.user_settings;
drop policy if exists "user_settings_delete_own" on public.user_settings;

create policy "user_settings_select_own" on public.user_settings for select using (auth.uid() = user_id);
create policy "user_settings_insert_own" on public.user_settings for insert with check (auth.uid() = user_id);
create policy "user_settings_update_own" on public.user_settings for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "user_settings_delete_own" on public.user_settings for delete using (auth.uid() = user_id);
