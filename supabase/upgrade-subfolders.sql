-- Run once in the Supabase SQL editor to sync subfolders.
alter table public.folders add column if not exists parent_id uuid;
