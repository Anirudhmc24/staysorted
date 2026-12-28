-- Undertakings. The owner edits a draft. Publishing makes a numbered version that nobody can change, the owner included.
create table app.undertaking_drafts (
  property_id uuid primary key, business_id uuid not null, rules text not null, declaration text not null,
  notice_days int not null check (notice_days between 0 and 180), updated_at timestamptz not null default clock_timestamp(),
  foreign key (property_id, business_id) references app.properties(id, business_id)
);
create table app.undertakings (
  id uuid primary key, business_id uuid not null, property_id uuid not null, version int not null, rules text not null, declaration text not null,
  notice_days int not null, notice_text text not null, for_everyone boolean not null, published_at timestamptz not null default now(), published_by text not null,
  foreign key (property_id, business_id) references app.properties(id, business_id), unique (property_id, version), unique (id, property_id)
);
-- details keeps the name, room and rent as they were on the day of signing.
create table app.undertaking_signatures (
  id uuid primary key default gen_random_uuid(), business_id uuid not null, property_id uuid not null, guest_id uuid not null, undertaking_id uuid not null,
  signature text not null check (signature ~ '^[ML0-9 ]+$' and length(signature) between 40 and 20000), details jsonb not null, signed_at timestamptz not null default now(),
  voided_at timestamptz, void_reason text,
  foreign key (property_id, business_id) references app.properties(id, business_id), foreign key (guest_id, property_id) references app.guests(id, property_id), foreign key (undertaking_id, property_id) references app.undertakings(id, property_id)
);
create unique index one_valid_signature on app.undertaking_signatures (guest_id) where voided_at is null;
create index on app.undertaking_signatures (property_id);
-- must_sign: the version this guest still has to sign. sign_first: they sign before using their page. notice_days: what this guest agreed to.
alter table app.guests add column must_sign uuid references app.undertakings(id), add column sign_first boolean not null default false, add column notice_days int check (notice_days between 0 and 180);

create function app.keep_published() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'undertaking_signatures' and tg_op = 'UPDATE' then
    if old.voided_at is null and new.voided_at is not null and to_jsonb(new) - 'voided_at' - 'void_reason' = to_jsonb(old) - 'voided_at' - 'void_reason' then return new; end if;
  end if;
  raise exception 'A published undertaking or signature cannot be changed or deleted' using errcode = 'P0001';
end $$;
create trigger keep_published before update or delete on app.undertakings for each row execute function app.keep_published();
create trigger keep_published before update or delete on app.undertaking_signatures for each row execute function app.keep_published();

create function app.notice_line(n int) returns text language sql immutable set search_path = '' as $$
  select case when n = 0 then 'NOTICE PERIOD: NONE. I WILL STILL TELL THE MANAGER BEFORE I VACATE.'
    else format('NOTICE PERIOD: %s %s. I MUST GIVE AT LEAST %s %s NOTICE BEFORE I VACATE.', n, case n when 1 then 'DAY' else 'DAYS' end, n, case n when 1 then 'DAY''S' else 'DAYS''' end) end $$;

create function app.publish_undertaking(p uuid, everyone boolean, seen text) returns text language plpgsql security definer set search_path = '' as $$
declare b uuid; d record; l record; old_days int; v int; u uuid := gen_random_uuid();
begin
  select business_id, notice_days into b, old_days from app.properties where id = p for update;
  if b is null or not app.is_owner(b) then return 'denied'; end if;
  select * into d from app.undertaking_drafts where property_id = p;
  if d is null then return 'no draft'; end if;
  if d.updated_at::text is distinct from seen then return 'stale'; end if;
  select * into l from app.undertakings where property_id = p order by version desc limit 1;
  if l.rules = d.rules and l.declaration = d.declaration and l.notice_days = d.notice_days then return 'same'; end if;
  v := coalesce(l.version, 0) + 1;
  insert into app.undertakings (id, business_id, property_id, version, rules, declaration, notice_days, notice_text, for_everyone, published_by)
    values (u, b, p, v, d.rules, d.declaration, d.notice_days, app.notice_line(d.notice_days), everyone, (select name from app.staff where id = app.sid()));
  -- Guests keep the notice period they already have until they sign something new.
  update app.guests set notice_days = old_days where property_id = p and left_on is null and notice_days is null;
  if everyone then
    update app.undertaking_signatures s set voided_at = now(), void_reason = 'Replaced by version ' || v from app.guests g where g.id = s.guest_id and g.left_on is null and s.property_id = p and s.voided_at is null;
    update app.guests set must_sign = u where property_id = p and left_on is null;
  end if;
  update app.properties set notice_days = d.notice_days where id = p;
  return v::text;
end $$;

create function app.guest_sign(u uuid, sig text) returns text language plpgsql security definer set search_path = '' as $$
declare s record; g record; t record;
begin
  select * into s from app.guest_scope(); if s.g is null then return 'missing'; end if;
  perform 1 from app.properties where id = s.p for share;
  select x.*, r.name room, b.label bed, q.name pg, z.name business into g from app.guests x join app.beds b on b.id = x.bed_id join app.rooms r on r.id = b.room_id join app.properties q on q.id = x.property_id join app.businesses z on z.id = x.business_id where x.id = s.g for update of x;
  if g.must_sign is null then return 'done'; end if;
  if g.must_sign is distinct from u then return 'changed'; end if;
  select * into t from app.undertakings where id = u;
  insert into app.undertaking_signatures (business_id, property_id, guest_id, undertaking_id, signature, details)
    values (s.b, s.p, s.g, u, sig, jsonb_build_object('name', g.name, 'room', g.room, 'bed', g.bed, 'pg', g.pg, 'business', g.business, 'rent', g.rent_paise, 'deposit', g.deposit_paise, 'joined', g.joined_on));
  update app.guests set must_sign = null, sign_first = false, notice_days = t.notice_days, rules_accepted_on = app.today() where id = s.g;
  return 'ok';
end $$;

-- Vendors, shared by all PGs of one business.
create table app.vendors (
  id uuid primary key, business_id uuid not null references app.businesses(id), name text not null, phone text not null, supplies text not null default '', active boolean not null default true
);
create unique index one_vendor_phone on app.vendors (business_id, phone) where active;

alter table app.undertaking_drafts enable row level security; alter table app.undertakings enable row level security; alter table app.undertaking_signatures enable row level security; alter table app.vendors enable row level security;
create policy draft_read on app.undertaking_drafts for select to stay_app using (app.staff_can(business_id, property_id));
create policy draft_add on app.undertaking_drafts for insert to stay_app with check (app.is_owner(business_id));
create policy draft_edit on app.undertaking_drafts for update to stay_app using (app.is_owner(business_id)) with check (app.is_owner(business_id));
create policy staff_read on app.undertakings for select to stay_app using (app.staff_can(business_id, property_id));
create policy guest_read on app.undertakings for select to stay_app using (property_id = (select p from app.guest_scope()));
create policy staff_read on app.undertaking_signatures for select to stay_app using (app.staff_can(business_id, property_id));
create policy guest_read on app.undertaking_signatures for select to stay_app using (guest_id = (select g from app.guest_scope()));
create policy staff_all on app.vendors for all to stay_app using (app.staff_biz(business_id)) with check (app.staff_biz(business_id));
grant select on app.undertaking_drafts, app.undertakings, app.undertaking_signatures, app.vendors to stay_app;
grant insert, update on app.undertaking_drafts, app.vendors to stay_app;
