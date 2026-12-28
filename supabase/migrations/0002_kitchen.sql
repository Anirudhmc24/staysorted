-- Dishes, ingredients and saved recipes belong to the business, so every PG can reuse them. Menus and stock belong to one PG.
create table app.ingredients (
  id uuid primary key, business_id uuid not null references app.businesses(id), name text not null,
  unit text not null check (unit in ('g','ml','pcs')), unique (id, business_id)
);
create unique index on app.ingredients (business_id, lower(name));
create table app.dishes (
  id uuid primary key, business_id uuid not null references app.businesses(id), name text not null,
  base_people int check (base_people > 0), unique (id, business_id)
);
create unique index on app.dishes (business_id, lower(name));
create table app.dish_items (
  dish_id uuid not null, ingredient_id uuid not null, business_id uuid not null, qty numeric(14,3) not null check (qty > 0),
  primary key (dish_id, ingredient_id),
  foreign key (dish_id, business_id) references app.dishes(id, business_id), foreign key (ingredient_id, business_id) references app.ingredients(id, business_id)
);
create table app.menus (
  id uuid primary key, business_id uuid not null, property_id uuid not null, week_start date not null check (extract(isodow from week_start) = 1),
  status text not null default 'draft' check (status in ('draft','voting','final')), closes_on date,
  foreign key (property_id, business_id) references app.properties(id, business_id), unique (property_id, week_start), unique (id, property_id)
);
create table app.menu_options (
  id uuid primary key, business_id uuid not null, property_id uuid not null, menu_id uuid not null, day date not null,
  meal text not null check (meal in ('Breakfast','Lunch','Dinner')), position int not null, unique (id, property_id),
  foreign key (menu_id, property_id) references app.menus(id, property_id) on delete cascade, foreign key (property_id, business_id) references app.properties(id, business_id)
);
create table app.option_dishes (
  option_id uuid not null, dish_id uuid not null, business_id uuid not null, property_id uuid not null, position int not null, primary key (option_id, dish_id),
  foreign key (option_id, property_id) references app.menu_options(id, property_id) on delete cascade, foreign key (dish_id, business_id) references app.dishes(id, business_id),
  foreign key (property_id, business_id) references app.properties(id, business_id)
);
create table app.votes (
  menu_id uuid not null references app.menus(id) on delete cascade, day date not null, meal text not null, guest_id uuid not null references app.guests(id),
  option_id uuid not null references app.menu_options(id) on delete cascade, primary key (menu_id, day, meal, guest_id)
);
create table app.meals (
  id uuid primary key, business_id uuid not null, property_id uuid not null, menu_id uuid not null, day date not null,
  meal text not null check (meal in ('Breakfast','Lunch','Dinner')), people int not null check (people between 1 and 2000),
  status text not null default 'planned' check (status in ('planned','confirmed')), unique (menu_id, day, meal), unique (id, property_id),
  foreign key (menu_id, property_id) references app.menus(id, property_id), foreign key (property_id, business_id) references app.properties(id, business_id)
);
create table app.meal_dishes (
  id uuid primary key, business_id uuid not null, property_id uuid not null, meal_id uuid not null, dish_id uuid not null, position int not null,
  cooked_at timestamptz, cooked_worker uuid, cooked_staff uuid references app.staff(id), unique (meal_id, dish_id), unique (id, property_id),
  foreign key (meal_id, property_id) references app.meals(id, property_id) on delete cascade, foreign key (dish_id, business_id) references app.dishes(id, business_id),
  foreign key (cooked_worker, property_id) references app.workers(id, property_id), foreign key (property_id, business_id) references app.properties(id, business_id)
);
create table app.meal_items (
  meal_dish_id uuid not null, ingredient_id uuid not null, business_id uuid not null, property_id uuid not null, qty numeric(14,3) not null check (qty > 0),
  primary key (meal_dish_id, ingredient_id), foreign key (meal_dish_id, property_id) references app.meal_dishes(id, property_id) on delete cascade,
  foreign key (ingredient_id, business_id) references app.ingredients(id, business_id), foreign key (property_id, business_id) references app.properties(id, business_id)
);
create table app.purchases (
  id uuid primary key, business_id uuid not null, property_id uuid not null, supplier text not null default '', bought_on date not null, total_paise int not null check (total_paise >= 0),
  source text not null check (source in ('typed','photo')), recorded_by uuid not null references app.staff(id), created_at timestamptz not null default now(), cancelled_at timestamptz,
  foreign key (property_id, business_id) references app.properties(id, business_id), unique (id, property_id)
);
-- Stock is the sum of these entries. Entries are only ever added, so the history stays complete.
create table app.stock_moves (
  id uuid primary key default gen_random_uuid(), business_id uuid not null, property_id uuid not null, ingredient_id uuid not null, qty numeric(14,3) not null,
  kind text not null check (kind in ('purchase','cancelled','used','undo','count')), cost_paise int, purchase_id uuid, meal_dish_id uuid,
  on_date date not null default app.today(), created_at timestamptz not null default clock_timestamp(),
  foreign key (property_id, business_id) references app.properties(id, business_id), foreign key (ingredient_id, business_id) references app.ingredients(id, business_id),
  foreign key (purchase_id, property_id) references app.purchases(id, property_id), foreign key (meal_dish_id, property_id) references app.meal_dishes(id, property_id)
);
create index on app.stock_moves (property_id, ingredient_id);
create table app.stock_levels (
  property_id uuid not null, ingredient_id uuid not null, business_id uuid not null, low numeric(14,3) not null check (low >= 0), primary key (property_id, ingredient_id),
  foreign key (property_id, business_id) references app.properties(id, business_id), foreign key (ingredient_id, business_id) references app.ingredients(id, business_id)
);
create table app.bill_scans (business_id uuid not null references app.businesses(id), on_date date not null, n int not null, primary key (business_id, on_date));

create function app.staff_biz(b uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from app.staff s join app.businesses z on z.id = s.business_id where s.id = app.sid() and s.active and not z.suspended and s.business_id = b) $$;
create function app.tablet_biz() returns uuid language sql stable security definer set search_path = '' as $$
  select t.business_id from app.tablets t where t.id = app.tid() and app.tablet_can(t.property_id) $$;
-- Latest price paid for one gram, ml or piece, in paise.
create function app.price(p uuid, i uuid) returns float8 language sql stable as $$
  select (m.cost_paise / m.qty)::float8 from app.stock_moves m join app.purchases b on b.id = m.purchase_id
  where m.property_id = p and m.ingredient_id = i and m.kind = 'purchase' and m.cost_paise > 0 and m.qty > 0 and b.cancelled_at is null order by m.on_date desc, m.created_at desc limit 1 $$;

do $$ declare t text; begin
  foreach t in array array['ingredients','dishes','dish_items','menus','menu_options','option_dishes','votes','meals','meal_dishes','meal_items','purchases','stock_moves','stock_levels','bill_scans'] loop
    execute format('alter table app.%I enable row level security', t);
  end loop;
  foreach t in array array['menus','menu_options','option_dishes','purchases','stock_moves','stock_levels'] loop
    execute format('create policy staff_all on app.%I for all to stay_app using (app.staff_can(business_id, property_id)) with check (app.staff_can(business_id, property_id))', t);
  end loop;
  -- The final menu, the people count and the quantities are the owner's to set.
  foreach t in array array['meals','meal_dishes','meal_items'] loop
    execute format('create policy staff_read on app.%I for select to stay_app using (app.staff_can(business_id, property_id))', t);
    execute format('create policy owner_add on app.%I for insert to stay_app with check (app.is_owner(business_id))', t);
    execute format('create policy owner_del on app.%I for delete to stay_app using (app.is_owner(business_id))', t);
    execute format('create policy tablet_read on app.%I for select to stay_app using (app.tablet_can(property_id))', t);
  end loop;
end $$;
create policy owner_edit on app.meals for update to stay_app using (app.is_owner(business_id)) with check (app.is_owner(business_id));
create policy staff_cook on app.meal_dishes for update to stay_app using (app.staff_can(business_id, property_id)) with check (app.staff_can(business_id, property_id));
create policy ing_read on app.ingredients for select to stay_app using (app.staff_biz(business_id) or business_id = app.tablet_biz());
create policy ing_add on app.ingredients for insert to stay_app with check (app.staff_biz(business_id));
create policy dish_read on app.dishes for select to stay_app using (app.staff_biz(business_id) or business_id = app.tablet_biz() or business_id = (select b from app.guest_scope()));
create policy dish_add on app.dishes for insert to stay_app with check (app.staff_biz(business_id) and base_people is null or app.is_owner(business_id));
create policy dish_edit on app.dishes for update to stay_app using (app.is_owner(business_id)) with check (app.is_owner(business_id));
create policy recipe_read on app.dish_items for select to stay_app using (app.staff_biz(business_id));
create policy recipe_write on app.dish_items for all to stay_app using (app.is_owner(business_id)) with check (app.is_owner(business_id));
create policy guest_menus on app.menus for select to stay_app using (status <> 'draft' and property_id = (select p from app.guest_scope()));
create policy guest_options on app.menu_options for select to stay_app using (menu_id in (select m.id from app.menus m where m.status <> 'draft') and property_id = (select p from app.guest_scope()));
create policy guest_option_dishes on app.option_dishes for select to stay_app using (property_id = (select p from app.guest_scope()));
create policy guest_meals on app.meals for select to stay_app using (property_id = (select p from app.guest_scope()));
create policy guest_meal_dishes on app.meal_dishes for select to stay_app using (property_id = (select p from app.guest_scope()));
-- Staff cannot read this table: they see only totals, through vote_counts.
create policy own_votes on app.votes for select to stay_app using (guest_id = (select g from app.guest_scope()));

grant select on app.ingredients, app.dishes, app.dish_items, app.menus, app.menu_options, app.option_dishes, app.votes, app.meals, app.meal_dishes, app.meal_items, app.purchases, app.stock_moves, app.stock_levels to stay_app;
grant insert on app.ingredients, app.dishes, app.dish_items, app.menus, app.menu_options, app.option_dishes, app.meals, app.meal_dishes, app.meal_items, app.purchases, app.stock_moves, app.stock_levels to stay_app;
grant update on app.dishes, app.menus, app.meals, app.stock_levels to stay_app;
grant update (cooked_at, cooked_worker, cooked_staff) on app.meal_dishes to stay_app;
grant update (cancelled_at) on app.purchases to stay_app;
grant delete on app.dish_items, app.menu_options, app.option_dishes, app.meal_dishes, app.meal_items to stay_app;

create function app.cast_vote(o uuid) returns text language plpgsql security definer set search_path = '' as $$
declare v record; me uuid; pg uuid; begin
  select g, p into me, pg from app.guest_scope();
  select x.*, m.status, m.closes_on into v from app.menu_options x join app.menus m on m.id = x.menu_id where x.id = o and x.property_id = pg for share of m;
  if me is null or v.id is null then return 'missing'; end if;
  if v.status <> 'voting' or v.closes_on < app.today() then return 'closed'; end if;
  insert into app.votes values (v.menu_id, v.day, v.meal, me, o) on conflict (menu_id, day, meal, guest_id) do update set option_id = excluded.option_id;
  return 'ok';
end $$;
create function app.vote_counts(m uuid) returns table (option_id uuid, n int) language sql stable security definer set search_path = '' as $$
  select v.option_id, count(*)::int from app.votes v join app.menus x on x.id = v.menu_id join app.guests g on g.id = v.guest_id and g.left_on is null
  where v.menu_id = m and app.staff_can(x.business_id, x.property_id) group by 1 $$;
create function app.voters(m uuid) returns int language sql stable security definer set search_path = '' as $$
  select count(distinct v.guest_id)::int from app.votes v join app.menus x on x.id = v.menu_id join app.guests g on g.id = v.guest_id and g.left_on is null
  where v.menu_id = m and app.staff_can(x.business_id, x.property_id) $$;
create function app.clear_votes(m uuid) returns void language sql security definer set search_path = '' as $$
  delete from app.votes v using app.menus x where x.id = v.menu_id and v.menu_id = m and x.status <> 'final' and app.staff_can(x.business_id, x.property_id) $$;
