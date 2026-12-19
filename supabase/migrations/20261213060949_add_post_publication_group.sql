alter table public.posts
  add column if not exists publication_group_id uuid;

create index if not exists posts_publication_group_id_idx
  on public.posts (publication_group_id)
  where publication_group_id is not null;
