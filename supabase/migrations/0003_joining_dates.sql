-- Rent now runs from each guest's joining date instead of the calendar month.
alter table app.charges add column from_on date, add column to_on date;
alter table app.properties add column rent_grace_days int not null default 0 check (rent_grace_days between 0 and 15),
  add column breakfast_from time not null default '05:30', add column lunch_from time not null default '09:30', add column dinner_from time not null default '17:00';
alter table app.properties drop column rent_due_day;
-- Months already charged stay as they are; the new cycle picks up the day after them.
update app.guests g set billing_from = x.next from (select guest_id, (max(period || '-01')::date + interval '1 month')::date as next from app.charges where kind = 'rent' group by 1) x where x.guest_id = g.id and g.left_on is null;

create table app.invites (
  id uuid primary key, business_id uuid not null, property_id uuid not null, bed_id uuid not null, phone text not null default '',
  rent_paise int not null check (rent_paise > 0), deposit_paise int not null default 0 check (deposit_paise >= 0),
  kind text not null check (kind in ('new','staying next','staying now')), joined_on date,
  created_at timestamptz not null default now(), expires_on date not null, used_at timestamptz, cancelled_at timestamptz, guest_id uuid,
  foreign key (property_id, business_id) references app.properties(id, business_id), foreign key (bed_id, property_id) references app.beds(id, property_id),
  foreign key (guest_id, property_id) references app.guests(id, property_id)
);
create unique index one_open_invite on app.invites (bed_id) where used_at is null and cancelled_at is null;
create table app.meal_skips (
  guest_id uuid not null, business_id uuid not null, property_id uuid not null, day date not null, meal text not null check (meal in ('Breakfast','Lunch','Dinner')),
  primary key (guest_id, day, meal), foreign key (guest_id, property_id) references app.guests(id, property_id), foreign key (property_id, business_id) references app.properties(id, business_id)
);
create index on app.meal_skips (property_id, day, meal);
alter table app.meal_dishes add column cooked_for int;
update app.meal_dishes d set cooked_for = m.people from app.meals m where m.id = d.meal_id and d.cooked_at is not null;

alter table app.invites enable row level security; alter table app.meal_skips enable row level security;
create policy staff_all on app.invites for all to stay_app using (app.staff_can(business_id, property_id)) with check (app.staff_can(business_id, property_id));
create policy staff_read on app.meal_skips for select to stay_app using (app.staff_can(business_id, property_id));
create policy own_skips on app.meal_skips for select to stay_app using (guest_id = (select g from app.guest_scope()));
grant select on app.invites, app.meal_skips to stay_app;
grant insert on app.invites to stay_app;
grant update (cancelled_at) on app.invites to stay_app;
grant update (cooked_for) on app.meal_dishes to stay_app;

-- Guests staying on a given day. A meal remembers this number from when the owner set it, so later joins and departures are added or taken off.
create function app.guest_count(p uuid, d date) returns int language sql stable security definer set search_path = '' as $$
  select count(*)::int from app.guests g where g.property_id = p and g.left_on is null and g.joined_on <= d and (g.expected_vacate_on is null or g.expected_vacate_on >= d) $$;
alter table app.meals add column guests_then int not null default 0;
update app.meals set guests_then = app.guest_count(property_id, day);
create function app.note_guests() returns trigger language plpgsql set search_path = '' as $$ begin new.guests_then := app.guest_count(new.property_id, new.day); return new; end $$;
create trigger note_guests before insert or update of people on app.meals for each row execute function app.note_guests();
create function app.planned(m uuid) returns int language sql stable security definer set search_path = '' as $$
  select greatest(1, x.people + app.guest_count(x.property_id, x.day) - x.guests_then) from app.meals x where x.id = m $$;
-- How many will eat: everyone planned for, less the guests who are skipping.
create function app.eaters(m uuid) returns int language sql stable security definer set search_path = '' as $$
  select greatest(0, app.planned(x.id) - (select count(*)::int from app.meal_skips s join app.guests g on g.id = s.guest_id and g.left_on is null and g.joined_on <= x.day and (g.expected_vacate_on is null or g.expected_vacate_on >= x.day)
    where s.property_id = x.property_id and s.day = x.day and s.meal = x.meal)) from app.meals x where x.id = m $$;
create function app.skip_open(p uuid, d date, ml text) returns boolean language sql stable security definer set search_path = '' as $$
  select (now() at time zone 'Asia/Kolkata') < d + case ml when 'Breakfast' then q.breakfast_from when 'Lunch' then q.lunch_from else q.dinner_from end
    and not exists (select 1 from app.meals m join app.meal_dishes c on c.meal_id = m.id where m.property_id = p and m.day = d and m.meal = ml and c.cooked_at is not null)
  from app.properties q where q.id = p $$;
create function app.my_meals() returns table (day date, meal text, open boolean, skipped boolean) language sql stable security definer set search_path = '' as $$
  select x.d::date, ml.m, app.skip_open(s.p, x.d::date, ml.m), exists (select 1 from app.meal_skips k where k.guest_id = s.g and k.day = x.d::date and k.meal = ml.m)
  from app.guest_scope() s, generate_series(app.today(), app.today() + 6, interval '1 day') x(d), (values ('Breakfast',1),('Lunch',2),('Dinner',3)) ml(m, n) where s.g is not null order by 1, ml.n $$;
create function app.set_skip(d date, ml text, skip boolean) returns text language plpgsql security definer set search_path = '' as $$
declare s record; begin
  select * into s from app.guest_scope();
  if s.g is null or ml not in ('Breakfast','Lunch','Dinner') then return 'missing'; end if;
  if d > app.today() + 6 or not app.skip_open(s.p, d, ml) then return 'closed'; end if;
  if skip then insert into app.meal_skips values (s.g, s.b, s.p, d, ml) on conflict do nothing;
  else delete from app.meal_skips where guest_id = s.g and day = d and meal = ml; end if;
  return 'ok';
end $$;
