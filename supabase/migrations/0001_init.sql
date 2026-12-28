-- Tables live in a private schema, so Supabase's public Data API cannot reach them.
create schema app;

do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'stay_app') then create role stay_app nologin; end if;
end $$;
grant stay_app to current_user;

create table app.businesses (
  id uuid primary key, name text not null, phone text, logo text,
  suspended boolean not null default false, created_at timestamptz not null default now()
);
create table app.payment_accounts (
  business_id uuid primary key references app.businesses(id),
  key_id text not null, key_secret_enc text not null, webhook_secret_enc text not null
);
create table app.staff (
  id uuid primary key, business_id uuid references app.businesses(id), auth_id uuid,
  email text not null, name text not null,
  role text not null check (role in ('admin','owner','manager')),
  active boolean not null default true, session_version int not null default 1,
  check ((role = 'admin') = (business_id is null)), unique (id, business_id)
);
create unique index on app.staff (lower(email));
-- Used only by the demo and the tests. Live logins use Supabase Auth.
create table app.local_passwords (staff_id uuid primary key references app.staff(id), hash text not null);

create table app.properties (
  id uuid primary key, business_id uuid not null references app.businesses(id),
  name text not null, address text not null default '',
  notice_days int not null default 30 check (notice_days between 0 and 180),
  rent_due_day int not null default 5 check (rent_due_day between 1 and 28),
  rules text not null default '', rules_updated_on date,
  feedback_code text not null unique, unique (id, business_id)
);
create table app.staff_properties (
  staff_id uuid not null, property_id uuid not null, business_id uuid not null,
  primary key (staff_id, property_id),
  foreign key (staff_id, business_id) references app.staff(id, business_id),
  foreign key (property_id, business_id) references app.properties(id, business_id)
);
create table app.rooms (
  id uuid primary key, business_id uuid not null, property_id uuid not null,
  name text not null, floor int not null default 0, sharing int not null check (sharing between 1 and 12),
  active boolean not null default true,
  foreign key (property_id, business_id) references app.properties(id, business_id), unique (id, property_id)
);
create unique index on app.rooms (property_id, lower(name)) where active;
create table app.beds (
  id uuid primary key, business_id uuid not null, property_id uuid not null, room_id uuid not null, label text not null,
  active boolean not null default true,
  foreign key (property_id, business_id) references app.properties(id, business_id),
  foreign key (room_id, property_id) references app.rooms(id, property_id), unique (id, property_id)
);
create table app.guests (
  id uuid primary key, business_id uuid not null, property_id uuid not null, bed_id uuid not null,
  name text not null, phone text not null,
  secondary_name text not null, secondary_relation text not null default '', secondary_phone text not null,
  home_address text not null default '', id_type text not null default '',
  id_last4 text not null default '' check (length(id_last4) <= 4),
  rent_paise int not null check (rent_paise > 0), deposit_paise int not null default 0 check (deposit_paise >= 0),
  joined_on date not null, billing_from date not null, expected_vacate_on date, left_on date,
  link_version int not null default 1, link_active boolean not null default true, rules_accepted_on date,
  foreign key (property_id, business_id) references app.properties(id, business_id),
  foreign key (bed_id, property_id) references app.beds(id, property_id), unique (id, property_id)
);
create unique index one_guest_per_bed on app.guests (bed_id) where left_on is null;
create table app.charges (
  id uuid primary key, business_id uuid not null, property_id uuid not null, guest_id uuid not null,
  kind text not null check (kind in ('rent','deposit','other')), period text, label text not null,
  amount_paise int not null check (amount_paise >= 0), base_rent_paise int, due_on date not null,
  foreign key (property_id, business_id) references app.properties(id, business_id),
  foreign key (guest_id, property_id) references app.guests(id, property_id),
  check ((kind = 'rent') = (period is not null))
);
create unique index one_rent_per_month on app.charges (guest_id, period) where kind = 'rent';
create table app.payments (
  id uuid primary key, business_id uuid not null, property_id uuid not null, guest_id uuid not null,
  amount_paise int not null check (amount_paise > 0),
  method text not null check (method in ('cash','online','upi','debit card')),
  status text not null check (status in ('created','paid','failed')),
  created_at timestamptz not null default now(), paid_on date,
  recorded_by uuid references app.staff(id), note text not null default '',
  razorpay_order_id text unique, razorpay_payment_id text unique,
  voided_at timestamptz, voided_by uuid references app.staff(id), void_reason text,
  foreign key (property_id, business_id) references app.properties(id, business_id),
  foreign key (guest_id, property_id) references app.guests(id, property_id),
  check ((method = 'cash') = (recorded_by is not null)), check (status <> 'paid' or paid_on is not null)
);
create table app.workers (
  id uuid primary key, business_id uuid not null, property_id uuid not null,
  name text not null, phone text not null, department text not null, pin_hash text not null,
  failed_pins int not null default 0, locked_until timestamptz, active boolean not null default true,
  foreign key (property_id, business_id) references app.properties(id, business_id), unique (id, property_id)
);
create table app.requests (
  id uuid primary key, business_id uuid not null, property_id uuid not null, room_id uuid not null, guest_id uuid,
  category text not null check (category in ('Food','Room cleaning','Maintenance','Other')),
  department text not null, details text not null default '',
  status text not null default 'new' check (status in ('new','in progress','done','cancelled')),
  worker_id uuid, created_at timestamptz not null default now(), done_at timestamptz, done_by uuid,
  foreign key (property_id, business_id) references app.properties(id, business_id),
  foreign key (room_id, property_id) references app.rooms(id, property_id),
  foreign key (guest_id, property_id) references app.guests(id, property_id),
  foreign key (worker_id, property_id) references app.workers(id, property_id),
  foreign key (done_by, property_id) references app.workers(id, property_id)
);
create table app.routine_tasks (
  id uuid primary key, business_id uuid not null, property_id uuid not null,
  title text not null, department text not null, days int[] not null default '{0,1,2,3,4,5,6}', active boolean not null default true,
  foreign key (property_id, business_id) references app.properties(id, business_id), unique (id, property_id)
);
create table app.routine_done (
  task_id uuid not null, business_id uuid not null, property_id uuid not null, done_on date not null,
  worker_id uuid not null, done_at timestamptz not null default now(), primary key (task_id, done_on),
  foreign key (task_id, property_id) references app.routine_tasks(id, property_id),
  foreign key (worker_id, property_id) references app.workers(id, property_id),
  foreign key (property_id, business_id) references app.properties(id, business_id)
);
create table app.tablets (
  id uuid primary key, business_id uuid not null, property_id uuid not null, name text not null,
  code_hash text unique, code_expires_at timestamptz, paired_at timestamptz, revoked boolean not null default false,
  foreign key (property_id, business_id) references app.properties(id, business_id)
);
create table app.notices (
  id uuid primary key, business_id uuid not null, property_id uuid not null, guest_id uuid not null,
  leaving_on date not null, reason text not null default '', short_by_days int not null default 0,
  status text not null default 'pending' check (status in ('pending','confirmed','declined','withdrawn')),
  created_at timestamptz not null default now(), decided_by uuid references app.staff(id),
  foreign key (property_id, business_id) references app.properties(id, business_id),
  foreign key (guest_id, property_id) references app.guests(id, property_id)
);
create unique index one_open_notice on app.notices (guest_id) where status = 'pending';
-- Anonymous on purpose: no guest, no room, no device, no time of day.
create table app.feedback (
  id uuid primary key default gen_random_uuid(), business_id uuid not null, property_id uuid not null,
  kind text not null check (kind in ('complaint','review')), rating int check (rating between 1 and 5),
  topic text not null, message text not null check (length(message) between 1 and 2000),
  created_on date not null, status text not null default 'new' check (status in ('new','looking into it','resolved')),
  foreign key (property_id, business_id) references app.properties(id, business_id)
);

create index on app.properties(business_id);  create index on app.rooms(property_id);
create index on app.beds(room_id);            create index on app.guests(property_id);
create index on app.charges(guest_id);        create index on app.payments(guest_id);
create index on app.requests(property_id, status); create index on app.feedback(property_id, created_on);

-- Who is asking? The server sets exactly one of these for each transaction.
create function app.sid() returns uuid language sql stable as $$ select nullif(current_setting('app.staff_id', true), '')::uuid $$;
create function app.gid() returns uuid language sql stable as $$ select nullif(current_setting('app.guest_id', true), '')::uuid $$;
create function app.tid() returns uuid language sql stable as $$ select nullif(current_setting('app.tablet_id', true), '')::uuid $$;

create function app.is_admin() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.staff where id = app.sid() and role = 'admin' and active) $$;
create function app.is_owner(b uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.staff s join app.businesses z on z.id = s.business_id
    where s.id = app.sid() and s.active and s.role = 'owner' and s.business_id = b and not z.suspended) $$;
create function app.staff_can(b uuid, p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.staff s join app.businesses z on z.id = s.business_id
    where s.id = app.sid() and s.active and not z.suspended and s.business_id = b
      and (s.role = 'owner' or exists (select 1 from app.staff_properties sp where sp.staff_id = s.id and sp.property_id = p))) $$;
create function app.staff_in(b uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.staff s where s.id = app.sid() and s.active and s.business_id = b) $$;
create function app.guest_scope(out g uuid, out p uuid, out b uuid) language sql stable security definer set search_path = '' as $$
  select x.id, x.property_id, x.business_id from app.guests x join app.businesses z on z.id = x.business_id
    where x.id = app.gid() and x.left_on is null and x.link_active and not z.suspended $$;
create function app.tablet_can(p uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.tablets t join app.businesses z on z.id = t.business_id
    where t.id = app.tid() and t.property_id = p and t.paired_at is not null and not t.revoked and not z.suspended) $$;

grant usage on schema app to stay_app;
grant select on all tables in schema app to stay_app;
revoke all on app.local_passwords from stay_app;
grant insert, update on app.businesses, app.payment_accounts, app.staff, app.properties, app.rooms, app.beds, app.guests,
  app.charges, app.workers, app.requests, app.routine_tasks, app.routine_done, app.tablets, app.notices to stay_app;
grant insert, delete on app.staff_properties to stay_app;
grant delete on app.charges to stay_app;
grant insert on app.payments to stay_app;
grant update (voided_at, voided_by, void_reason) on app.payments to stay_app;
grant update (status) on app.feedback to stay_app;

do $$ declare t text; begin
  foreach t in array array['businesses','payment_accounts','staff','local_passwords','properties','staff_properties','rooms','beds','guests',
    'charges','payments','workers','requests','routine_tasks','routine_done','tablets','notices','feedback'] loop
    execute format('alter table app.%I enable row level security', t);
  end loop;
  -- Owners reach every PG in their business; managers reach only PGs assigned to them.
  foreach t in array array['rooms','beds','guests','charges','workers','requests','routine_tasks','routine_done','tablets','notices'] loop
    execute format('create policy staff_all on app.%I for all to stay_app using (app.staff_can(business_id, property_id)) with check (app.staff_can(business_id, property_id))', t);
  end loop;
  -- The tablet sees tasks for its own PG, and nothing about guests or money.
  foreach t in array array['rooms','workers','requests','routine_tasks','routine_done'] loop
    execute format('create policy tablet_read on app.%I for select to stay_app using (app.tablet_can(property_id))', t);
  end loop;
end $$;

create policy biz_read on app.businesses for select to stay_app using (app.is_admin() or app.staff_in(id) or id = (select b from app.guest_scope()));
create policy biz_add on app.businesses for insert to stay_app with check (app.is_admin());
create policy biz_edit on app.businesses for update to stay_app using (app.is_admin() or app.is_owner(id)) with check (app.is_admin() or app.is_owner(id));
create policy pay_acct on app.payment_accounts for all to stay_app using (app.is_owner(business_id)) with check (app.is_owner(business_id));

create policy staff_read on app.staff for select to stay_app using (id = app.sid() or app.staff_in(business_id) or (app.is_admin() and role = 'owner'));
create policy staff_add on app.staff for insert to stay_app with check ((role = 'manager' and app.is_owner(business_id)) or (role = 'owner' and app.is_admin()));
create policy staff_edit on app.staff for update to stay_app
  using ((role = 'manager' and app.is_owner(business_id)) or (role = 'owner' and app.is_admin()))
  with check ((role = 'manager' and app.is_owner(business_id)) or (role = 'owner' and app.is_admin()));
create policy sp_read on app.staff_properties for select to stay_app using (staff_id = app.sid() or app.is_owner(business_id));
create policy sp_add on app.staff_properties for insert to stay_app with check (app.is_owner(business_id));
create policy sp_del on app.staff_properties for delete to stay_app using (app.is_owner(business_id));

create policy prop_read on app.properties for select to stay_app
  using (app.staff_can(business_id, id) or app.tablet_can(id) or id = (select p from app.guest_scope()));
create policy prop_add on app.properties for insert to stay_app with check (app.is_owner(business_id));
create policy prop_edit on app.properties for update to stay_app using (app.staff_can(business_id, id)) with check (app.staff_can(business_id, id));

-- Staff can record cash in their own name and void it, but can never mark an online payment as paid.
create policy money_read on app.payments for select to stay_app using (app.staff_can(business_id, property_id) or guest_id = (select g from app.guest_scope()));
create policy money_cash on app.payments for insert to stay_app
  with check (app.staff_can(business_id, property_id) and method = 'cash' and status = 'paid' and recorded_by = app.sid() and voided_at is null);
create policy money_void on app.payments for update to stay_app
  using (app.staff_can(business_id, property_id) and method = 'cash' and voided_at is null)
  with check (app.staff_can(business_id, property_id) and method = 'cash' and voided_by = app.sid());

create policy fb_read on app.feedback for select to stay_app using (app.staff_can(business_id, property_id));
create policy fb_edit on app.feedback for update to stay_app using (app.staff_can(business_id, property_id)) with check (app.staff_can(business_id, property_id));

-- A guest sees only their own rows.
create policy guest_self on app.guests for select to stay_app using (id = (select g from app.guest_scope()));
create policy guest_bed on app.beds for select to stay_app using (id = (select x.bed_id from app.guests x where x.id = app.gid()));
create policy guest_room on app.rooms for select to stay_app
  using (id = (select b.room_id from app.beds b join app.guests x on x.bed_id = b.id where x.id = app.gid()));
create policy guest_charges on app.charges for select to stay_app using (guest_id = (select g from app.guest_scope()));
create policy guest_req_read on app.requests for select to stay_app using (guest_id = (select g from app.guest_scope()));
create policy guest_req_add on app.requests for insert to stay_app with check (
  guest_id = (select g from app.guest_scope()) and property_id = (select p from app.guest_scope()) and status = 'new' and worker_id is null and done_at is null
  and room_id = (select b.room_id from app.beds b join app.guests x on x.bed_id = b.id where x.id = app.gid()));
create policy guest_notice_read on app.notices for select to stay_app using (guest_id = (select g from app.guest_scope()));
create policy guest_notice_add on app.notices for insert to stay_app with check (guest_id = (select g from app.guest_scope()) and status = 'pending' and decided_by is null);
create policy guest_notice_edit on app.notices for update to stay_app
  using (guest_id = (select g from app.guest_scope()) and status = 'pending') with check (guest_id = (select g from app.guest_scope()) and status = 'withdrawn');

create function app.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Kolkata')::date $$;
create function app.guest_accept_rules() returns void language sql security definer set search_path = '' as $$
  update app.guests set rules_accepted_on = app.today() where id = (select g from app.guest_scope()) $$;
create function app.feedback_place(code text) returns table (name text) language sql stable security definer set search_path = '' as $$
  select p.name from app.properties p join app.businesses z on z.id = p.business_id where p.feedback_code = code and not z.suspended $$;
-- Takes no identity, so none can be stored. A daily limit for each PG holds back spam.
create function app.submit_feedback(code text, k text, r int, t text, m text) returns text language plpgsql security definer set search_path = '' as $$
declare v record; begin
  select p.id, p.business_id into v from app.properties p join app.businesses z on z.id = p.business_id where p.feedback_code = code and not z.suspended;
  if v.id is null then return 'missing'; end if;
  if (select count(*) from app.feedback f where f.property_id = v.id and f.created_on = app.today()) >= 40 then return 'full'; end if;
  insert into app.feedback (business_id, property_id, kind, rating, topic, message, created_on) values (v.business_id, v.id, k, r, t, m, app.today());
  return 'ok';
end $$;
