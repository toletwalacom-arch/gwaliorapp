create table if not exists public.marketplace_company_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references public.profiles (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  about text not null default '' check (char_length(about) <= 2000),
  locality text not null default 'Gwalior' check (char_length(btrim(locality)) between 2 and 80),
  contact_phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.marketplace_company_profiles enable row level security;
revoke all on public.marketplace_company_profiles from anon, public;
grant select, insert, update on public.marketplace_company_profiles to authenticated;

drop policy if exists "Authenticated users can view marketplace company profiles" on public.marketplace_company_profiles;
create policy "Authenticated users can view marketplace company profiles"
  on public.marketplace_company_profiles
  for select
  to authenticated
  using (true);

drop policy if exists "Business owners can create their company profile" on public.marketplace_company_profiles;
create policy "Business owners can create their company profile"
  on public.marketplace_company_profiles
  for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

drop policy if exists "Business owners can update their company profile" on public.marketplace_company_profiles;
create policy "Business owners can update their company profile"
  on public.marketplace_company_profiles
  for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

create table if not exists public.marketplace_listings (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.profiles (id) on delete cascade,
  company_profile_id uuid references public.marketplace_company_profiles (id),
  kind text not null check (kind in ('product', 'job', 'service')),
  title text not null check (char_length(btrim(title)) between 2 and 120),
  category text not null check (char_length(btrim(category)) between 2 and 80),
  description text not null check (char_length(btrim(description)) between 10 and 5000),
  locality text not null check (char_length(btrim(locality)) between 2 and 80),
  price numeric(12, 2) check (price is null or price >= 0),
  condition text check (condition is null or condition in ('new', 'like_new', 'used')),
  company_name text,
  job_type text check (job_type is null or job_type in ('full_time', 'part_time', 'work_from_home', 'internship', 'freelance', 'walk_in', 'government')),
  salary_min numeric(12, 2) check (salary_min is null or salary_min >= 0),
  salary_max numeric(12, 2) check (salary_max is null or salary_max >= 0),
  experience text,
  contact_phone text,
  photos jsonb not null default '[]'::jsonb check (jsonb_typeof(photos) = 'array'),
  status text not null default 'active' check (status in ('active', 'paused', 'sold', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (salary_min is null or salary_max is null or salary_max >= salary_min),
  check (
    (kind = 'product' and condition is not null and price is not null and company_name is null and job_type is null)
    or (kind = 'job' and condition is null and company_profile_id is not null and company_name is not null and job_type is not null)
    or (kind = 'service' and condition is null and price is not null and company_name is null and job_type is null)
  )
);

create index if not exists marketplace_listings_public_idx
  on public.marketplace_listings (kind, status, created_at desc);
create index if not exists marketplace_listings_seller_idx
  on public.marketplace_listings (seller_id, updated_at desc);

alter table public.marketplace_listings enable row level security;
revoke all on public.marketplace_listings from anon, public;
grant select, insert, update, delete on public.marketplace_listings to authenticated;

drop policy if exists "Users can view active marketplace listings" on public.marketplace_listings;
create policy "Users can view active marketplace listings"
  on public.marketplace_listings
  for select
  to authenticated
  using (status = 'active' or seller_id = (select auth.uid()));

drop policy if exists "Users can create their own marketplace listings" on public.marketplace_listings;
create policy "Users can create their own marketplace listings"
  on public.marketplace_listings
  for insert
  to authenticated
  with check (
    seller_id = (select auth.uid())
    and (
      company_profile_id is null
      or exists (
        select 1
        from public.marketplace_company_profiles as company
        where company.id = marketplace_listings.company_profile_id
          and company.owner_id = (select auth.uid())
      )
    )
  );

drop policy if exists "Users can update their own marketplace listings" on public.marketplace_listings;
create policy "Users can update their own marketplace listings"
  on public.marketplace_listings
  for update
  to authenticated
  using (seller_id = (select auth.uid()))
  with check (
    seller_id = (select auth.uid())
    and (
      company_profile_id is null
      or exists (
        select 1
        from public.marketplace_company_profiles as company
        where company.id = marketplace_listings.company_profile_id
          and company.owner_id = (select auth.uid())
      )
    )
  );

drop policy if exists "Users can delete their own marketplace listings" on public.marketplace_listings;
create policy "Users can delete their own marketplace listings"
  on public.marketplace_listings
  for delete
  to authenticated
  using (seller_id = (select auth.uid()));

create table if not exists public.marketplace_listing_views (
  listing_id uuid not null references public.marketplace_listings (id) on delete cascade,
  viewer_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (listing_id, viewer_id)
);

alter table public.marketplace_listing_views enable row level security;
revoke all on public.marketplace_listing_views from anon, public, authenticated;

create or replace function public.record_marketplace_listing_view(p_listing_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewer uuid := (select auth.uid());
begin
  if viewer is null then
    raise exception using errcode = '42501', message = 'Sign in to view marketplace listings.';
  end if;

  insert into public.marketplace_listing_views (listing_id, viewer_id)
  select listing.id, viewer
  from public.marketplace_listings as listing
  where listing.id = p_listing_id
    and listing.status = 'active'
    and listing.seller_id <> viewer
  on conflict (listing_id, viewer_id) do nothing;
end;
$$;

revoke all on function public.record_marketplace_listing_view(uuid) from public, anon;
grant execute on function public.record_marketplace_listing_view(uuid) to authenticated;

create table if not exists public.marketplace_saved_listings (
  listing_id uuid not null references public.marketplace_listings (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (listing_id, user_id)
);

create index if not exists marketplace_saved_user_created_idx
  on public.marketplace_saved_listings (user_id, created_at desc);

alter table public.marketplace_saved_listings enable row level security;
revoke all on public.marketplace_saved_listings from anon, public;
grant select, insert, delete on public.marketplace_saved_listings to authenticated;

drop policy if exists "Users can view their saved marketplace listings" on public.marketplace_saved_listings;
create policy "Users can view their saved marketplace listings"
  on public.marketplace_saved_listings
  for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users can save active marketplace listings" on public.marketplace_saved_listings;
create policy "Users can save active marketplace listings"
  on public.marketplace_saved_listings
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.marketplace_listings as listing
      where listing.id = listing_id and listing.status = 'active'
    )
  );

drop policy if exists "Users can remove their saved marketplace listings" on public.marketplace_saved_listings;
create policy "Users can remove their saved marketplace listings"
  on public.marketplace_saved_listings
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

create table if not exists public.marketplace_enquiries (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.marketplace_listings (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  seller_id uuid not null references public.profiles (id) on delete cascade,
  message text not null check (char_length(btrim(message)) between 1 and 2000),
  status text not null default 'new' check (status in ('new', 'replied', 'closed')),
  created_at timestamptz not null default now(),
  check (sender_id <> seller_id)
);

create index if not exists marketplace_enquiries_seller_created_idx
  on public.marketplace_enquiries (seller_id, created_at desc);

alter table public.marketplace_enquiries enable row level security;
revoke all on public.marketplace_enquiries from anon, public;
grant select, insert, update on public.marketplace_enquiries to authenticated;

drop policy if exists "Participants can view marketplace enquiries" on public.marketplace_enquiries;
create policy "Participants can view marketplace enquiries"
  on public.marketplace_enquiries
  for select
  to authenticated
  using ((select auth.uid()) in (sender_id, seller_id));

drop policy if exists "Buyers can contact active listing sellers" on public.marketplace_enquiries;
create policy "Buyers can contact active listing sellers"
  on public.marketplace_enquiries
  for insert
  to authenticated
  with check (
    sender_id = (select auth.uid())
    and exists (
      select 1 from public.marketplace_listings as listing
      where listing.id = listing_id
        and listing.seller_id = seller_id
        and listing.status = 'active'
        and listing.seller_id <> (select auth.uid())
    )
  );

drop policy if exists "Sellers can update enquiry status" on public.marketplace_enquiries;
create policy "Sellers can update enquiry status"
  on public.marketplace_enquiries
  for update
  to authenticated
  using (seller_id = (select auth.uid()))
  with check (seller_id = (select auth.uid()));

create table if not exists public.marketplace_applications (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.marketplace_listings (id) on delete cascade,
  applicant_id uuid not null references public.profiles (id) on delete cascade,
  employer_id uuid not null references public.profiles (id) on delete cascade,
  cover_note text not null check (char_length(btrim(cover_note)) between 1 and 2000),
  status text not null default 'submitted'
    check (status in ('submitted', 'shortlisted', 'declined')),
  created_at timestamptz not null default now(),
  unique (listing_id, applicant_id),
  check (applicant_id <> employer_id)
);

create index if not exists marketplace_applications_employer_created_idx
  on public.marketplace_applications (employer_id, created_at desc);
create index if not exists marketplace_applications_applicant_created_idx
  on public.marketplace_applications (applicant_id, created_at desc);

alter table public.marketplace_applications enable row level security;
revoke all on public.marketplace_applications from anon, public;
grant select, insert, update on public.marketplace_applications to authenticated;

drop policy if exists "Applicants and employers can view applications" on public.marketplace_applications;
create policy "Applicants and employers can view applications"
  on public.marketplace_applications
  for select
  to authenticated
  using ((select auth.uid()) in (applicant_id, employer_id));

drop policy if exists "Users can apply to active jobs" on public.marketplace_applications;
create policy "Users can apply to active jobs"
  on public.marketplace_applications
  for insert
  to authenticated
  with check (
    applicant_id = (select auth.uid())
    and exists (
      select 1 from public.marketplace_listings as listing
      where listing.id = listing_id
        and listing.kind = 'job'
        and listing.status = 'active'
        and listing.seller_id = employer_id
        and listing.seller_id <> (select auth.uid())
    )
  );

drop policy if exists "Employers can update application status" on public.marketplace_applications;
create policy "Employers can update application status"
  on public.marketplace_applications
  for update
  to authenticated
  using (employer_id = (select auth.uid()))
  with check (employer_id = (select auth.uid()));

create or replace function public.marketplace_dashboard_stats()
returns table (
  active_listings bigint,
  total_views bigint,
  enquiries_received bigint,
  saved_listings bigint,
  applications_received bigint
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (
      select count(*)
      from public.marketplace_listings as listing
      where listing.seller_id = (select auth.uid())
        and listing.status = 'active'
    ),
    (
      select count(*)
      from public.marketplace_listing_views as view_row
      join public.marketplace_listings as listing on listing.id = view_row.listing_id
      where listing.seller_id = (select auth.uid())
    ),
    (
      select count(*)
      from public.marketplace_enquiries as enquiry
      where enquiry.seller_id = (select auth.uid())
    ),
    (
      select count(*)
      from public.marketplace_saved_listings as saved
      join public.marketplace_listings as listing on listing.id = saved.listing_id
      where listing.seller_id = (select auth.uid())
    ),
    (
      select count(*)
      from public.marketplace_applications as application
      where application.employer_id = (select auth.uid())
    );
$$;

revoke all on function public.marketplace_dashboard_stats() from public, anon;
grant execute on function public.marketplace_dashboard_stats() to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'marketplace-media',
  'marketplace-media',
  false,
  52428800,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Sellers can upload marketplace listing photos" on storage.objects;
create policy "Sellers can upload marketplace listing photos"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'marketplace-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1 from public.marketplace_listings as listing
      where listing.id::text = (storage.foldername(name))[2]
        and listing.seller_id = (select auth.uid())
    )
  );

drop policy if exists "Users can read active marketplace listing photos" on storage.objects;
create policy "Users can read active marketplace listing photos"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'marketplace-media'
    and exists (
      select 1
      from public.marketplace_listings as listing
      where listing.id::text = (storage.foldername(name))[2]
        and (listing.status = 'active' or listing.seller_id = (select auth.uid()))
    )
  );

drop policy if exists "Sellers can delete their marketplace listing photos" on storage.objects;
create policy "Sellers can delete their marketplace listing photos"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'marketplace-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
