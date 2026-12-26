-- Only for projects that already ran the first schema.sql. New projects use schema.sql alone.
alter table public.documents add column if not exists meta jsonb not null default '{}';
update storage.buckets
  set file_size_limit = 26214400,
      allowed_mime_types = array['image/png','image/jpeg','image/gif','image/webp','application/pdf']
  where id = 'assets';
