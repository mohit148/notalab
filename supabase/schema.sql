-- Run once in the Supabase SQL editor.
create table public.folders (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(name) <= 200),
  parent_id uuid,
  deleted boolean not null default false,
  created_at timestamptz not null default now(),
  unique (id, user_id)
);

create table public.documents (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  folder_id uuid,
  title text not null check (char_length(title) <= 500),
  content jsonb not null check (pg_column_size(content) <= 5000000),
  page jsonb not null,
  schema_version int not null,
  meta jsonb not null default '{}',
  deleted boolean not null default false,
  version int not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- a document can only be filed in a folder of the same user
  foreign key (folder_id, user_id) references public.folders (id, user_id)
);
create index documents_user_idx on public.documents (user_id);

-- the server, not only the client, enforces one version step at a time
create function public.check_document_version() returns trigger language plpgsql as $$
begin
  if tg_op = 'INSERT' then
    new.version := 1;
  elsif new.version <> old.version + 1 then
    raise exception 'version conflict';
  end if;
  new.updated_at := now();
  return new;
end $$;
create trigger documents_version before insert or update on public.documents
  for each row execute function public.check_document_version();

alter table public.folders enable row level security;
alter table public.documents enable row level security;
create policy own_folders on public.folders for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy own_documents on public.documents for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.folders, public.documents to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('assets', 'assets', false, 26214400, array['image/png','image/jpeg','image/gif','image/webp','application/pdf']);
create policy own_assets_read on storage.objects for select to authenticated
  using (bucket_id = 'assets' and (storage.foldername(name))[1] = auth.uid()::text);
create policy own_assets_write on storage.objects for insert to authenticated
  with check (bucket_id = 'assets' and (storage.foldername(name))[1] = auth.uid()::text);
