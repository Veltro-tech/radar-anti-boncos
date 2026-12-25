-- Radar Anti-Boncos UMKM — Initial Schema (PRD Bab 8D)
-- 9 tables, constraints, RLS policies, and idempotent reset_demo_store() RPC

create extension if not exists pgcrypto;

-- 1. stores
create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  business_mode text not null check (business_mode in ('kuliner', 'sembako')),
  monthly_rent numeric(14, 2) not null default 0 check (monthly_rent >= 0),
  monthly_utility numeric(14, 2) not null default 0 check (monthly_utility >= 0),
  monthly_salary numeric(14, 2) not null default 0 check (monthly_salary >= 0),
  is_demo boolean not null default false,
  created_at timestamptz not null default now()
);

-- 2. store_channels
create table if not exists public.store_channels (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  commission_pct numeric(5, 2) not null default 0 check (commission_pct between 0 and 60),
  tax_on_commission_pct numeric(5, 2) not null default 0 check (tax_on_commission_pct >= 0),
  fixed_fee numeric(14, 2) not null default 0 check (fixed_fee >= 0),
  extra_packaging_cost numeric(14, 2) not null default 0 check (extra_packaging_cost >= 0),
  is_default boolean not null default false,
  is_active boolean not null default true
);

-- 3. ingredients
create table if not exists public.ingredients (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  purchase_unit text not null,
  base_unit text not null,
  conversion_factor numeric(14, 4) not null check (conversion_factor > 0),
  current_price numeric(14, 2) not null check (current_price >= 0),
  prev_price numeric(14, 2) check (prev_price is null or prev_price >= 0),
  shrinkage_pct numeric(5, 2) not null default 0 check (shrinkage_pct between 0 and 40),
  updated_at timestamptz not null default now()
);

-- 4. menus
create table if not exists public.menus (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  item_type text not null default 'single' check (item_type in ('single', 'bundle')),
  hidden_cost numeric(14, 2) not null default 0 check (hidden_cost >= 0),
  target_profit numeric(14, 2) not null default 0 check (target_profit >= 0),
  allow_gramasi_reduction boolean not null default true,
  is_active boolean not null default true
);

-- 5. recipe_items (only for single menus)
create table if not exists public.recipe_items (
  id uuid primary key default gen_random_uuid(),
  menu_id uuid not null references public.menus(id) on delete cascade,
  ingredient_id uuid not null references public.ingredients(id) on delete restrict,
  qty_used numeric(14, 4) not null check (qty_used > 0),
  unique (menu_id, ingredient_id)
);

-- 6. bundle_items (max 1-level bundle; children must be single)
create table if not exists public.bundle_items (
  id uuid primary key default gen_random_uuid(),
  bundle_menu_id uuid not null references public.menus(id) on delete cascade,
  child_menu_id uuid not null references public.menus(id) on delete restrict,
  qty numeric(14, 4) not null check (qty > 0),
  check (bundle_menu_id <> child_menu_id),
  unique (bundle_menu_id, child_menu_id)
);

create or replace function public.enforce_single_child_bundle()
returns trigger
language plpgsql
as $$
declare
  v_bundle_type text;
  v_child_type text;
begin
  select item_type into v_bundle_type from public.menus where id = new.bundle_menu_id;
  select item_type into v_child_type from public.menus where id = new.child_menu_id;

  if v_bundle_type is distinct from 'bundle' then
    raise exception 'bundle_menu_id must reference a menu with item_type = bundle';
  end if;

  if v_child_type is distinct from 'single' then
    raise exception 'child_menu_id must reference a menu with item_type = single (no nested bundles)';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_enforce_single_child_bundle on public.bundle_items;
create trigger trg_enforce_single_child_bundle
  before insert or update on public.bundle_items
  for each row execute function public.enforce_single_child_bundle();

-- 7. menu_channel_prices
create table if not exists public.menu_channel_prices (
  id uuid primary key default gen_random_uuid(),
  menu_id uuid not null references public.menus(id) on delete cascade,
  channel_id uuid not null references public.store_channels(id) on delete cascade,
  selling_price numeric(14, 2) not null check (selling_price >= 0),
  updated_at timestamptz not null default now(),
  unique (menu_id, channel_id)
);

-- 8. daily_closings
create table if not exists public.daily_closings (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  closing_date date not null,
  cash_in numeric(14, 2) not null default 0 check (cash_in >= 0),
  qris_in numeric(14, 2) not null default 0 check (qris_in >= 0),
  ojol_net_in numeric(14, 2) not null default 0 check (ojol_net_in >= 0),
  purchase_spend numeric(14, 2) not null default 0 check (purchase_spend >= 0),
  waste_amount numeric(14, 2) not null default 0 check (waste_amount >= 0),
  is_late_entry boolean not null default false,
  status text not null default 'draft' check (status in ('draft', 'closed', 'revised')),
  updated_at timestamptz not null default now(),
  unique (store_id, closing_date)
);

-- 9. menu_sales_daily (historical snapshots locked on save)
create table if not exists public.menu_sales_daily (
  id uuid primary key default gen_random_uuid(),
  closing_id uuid not null references public.daily_closings(id) on delete cascade,
  menu_id uuid not null references public.menus(id) on delete restrict,
  channel_id uuid not null references public.store_channels(id) on delete restrict,
  qty_sold numeric(14, 2) not null default 0 check (qty_sold >= 0),
  hpp_snapshot numeric(14, 2) not null check (hpp_snapshot >= 0),
  price_snapshot numeric(14, 2) not null check (price_snapshot >= 0),
  commission_pct_snapshot numeric(5, 2) not null default 0 check (commission_pct_snapshot between 0 and 60),
  is_estimated boolean not null default false
);

-- Helpful indexes
create index if not exists idx_stores_user_id on public.stores(user_id);
create index if not exists idx_store_channels_store_id on public.store_channels(store_id);
create index if not exists idx_ingredients_store_id on public.ingredients(store_id);
create index if not exists idx_menus_store_id on public.menus(store_id);
create index if not exists idx_daily_closings_store_date on public.daily_closings(store_id, closing_date desc);
create index if not exists idx_menu_sales_daily_closing_id on public.menu_sales_daily(closing_id);

-- Row Level Security (all 9 tables)
alter table public.stores enable row level security;
alter table public.store_channels enable row level security;
alter table public.ingredients enable row level security;
alter table public.menus enable row level security;
alter table public.recipe_items enable row level security;
alter table public.bundle_items enable row level security;
alter table public.menu_channel_prices enable row level security;
alter table public.daily_closings enable row level security;
alter table public.menu_sales_daily enable row level security;

create policy "stores_owner_all" on public.stores
  for all using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "store_channels_owner_all" on public.store_channels
  for all using (
    exists (select 1 from public.stores s where s.id = store_channels.store_id and s.user_id = auth.uid())
  )
  with check (
    exists (select 1 from public.stores s where s.id = store_channels.store_id and s.user_id = auth.uid())
  );

create policy "ingredients_owner_all" on public.ingredients
  for all using (
    exists (select 1 from public.stores s where s.id = ingredients.store_id and s.user_id = auth.uid())
  )
  with check (
    exists (select 1 from public.stores s where s.id = ingredients.store_id and s.user_id = auth.uid())
  );

create policy "menus_owner_all" on public.menus
  for all using (
    exists (select 1 from public.stores s where s.id = menus.store_id and s.user_id = auth.uid())
  )
  with check (
    exists (select 1 from public.stores s where s.id = menus.store_id and s.user_id = auth.uid())
  );

create policy "recipe_items_owner_all" on public.recipe_items
  for all using (
    exists (
      select 1 from public.menus m
      join public.stores s on s.id = m.store_id
      where m.id = recipe_items.menu_id and s.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.menus m
      join public.stores s on s.id = m.store_id
      where m.id = recipe_items.menu_id and s.user_id = auth.uid()
    )
  );

create policy "bundle_items_owner_all" on public.bundle_items
  for all using (
    exists (
      select 1 from public.menus m
      join public.stores s on s.id = m.store_id
      where m.id = bundle_items.bundle_menu_id and s.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.menus m
      join public.stores s on s.id = m.store_id
      where m.id = bundle_items.bundle_menu_id and s.user_id = auth.uid()
    )
  );

create policy "menu_channel_prices_owner_all" on public.menu_channel_prices
  for all using (
    exists (
      select 1 from public.menus m
      join public.stores s on s.id = m.store_id
      where m.id = menu_channel_prices.menu_id and s.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.menus m
      join public.stores s on s.id = m.store_id
      where m.id = menu_channel_prices.menu_id and s.user_id = auth.uid()
    )
  );

create policy "daily_closings_owner_all" on public.daily_closings
  for all using (
    exists (select 1 from public.stores s where s.id = daily_closings.store_id and s.user_id = auth.uid())
  )
  with check (
    exists (select 1 from public.stores s where s.id = daily_closings.store_id and s.user_id = auth.uid())
  );

create policy "menu_sales_daily_owner_all" on public.menu_sales_daily
  for all using (
    exists (
      select 1 from public.daily_closings dc
      join public.stores s on s.id = dc.store_id
      where dc.id = menu_sales_daily.closing_id and s.user_id = auth.uid()
    )
  )
  with check (
    exists (
      select 1 from public.daily_closings dc
      join public.stores s on s.id = dc.store_id
      where dc.id = menu_sales_daily.closing_id and s.user_id = auth.uid()
    )
  );

-- RPC: reset_demo_store()
-- Idempotently rebuilds the 2 demo stores for auth.uid()
create or replace function public.reset_demo_store()
returns jsonb
language plpgsql
security invoker
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := current_date;
  v_d int;

  -- Kuliner store IDs
  v_k_store uuid;
  v_k_ch_dine uuid;
  v_k_ch_gofood uuid;
  v_k_ch_grab uuid;
  v_k_ch_shopee uuid;
  v_k_ing_ayam uuid;
  v_k_ing_beras uuid;
  v_k_ing_cabai uuid;
  v_k_ing_teh uuid;
  v_k_menu_geprek uuid;
  v_k_menu_esteh uuid;
  v_k_menu_bundle uuid;
  v_k_closing uuid;

  -- Sembako store IDs
  v_s_store uuid;
  v_s_ch_eceran uuid;
  v_s_ch_grosir uuid;
  v_s_ch_mp uuid;
  v_s_ing_beras uuid;
  v_s_ing_telur uuid;
  v_s_menu_beras5 uuid;
  v_s_menu_telur1 uuid;
  v_s_menu_bundle uuid;
  v_s_closing uuid;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  -- Remove existing demo stores for this user (cascades child rows)
  delete from public.stores where user_id = v_uid and is_demo = true;

  -- =========================================================================
  -- 1. DEMO KULINER: Ayam Geprek Pak Eko
  -- =========================================================================
  insert into public.stores (user_id, name, business_mode, monthly_rent, monthly_utility, monthly_salary, is_demo)
  values (v_uid, 'Ayam Geprek Pak Eko', 'kuliner', 2000000, 700000, 1800000, true)
  returning id into v_k_store;

  insert into public.store_channels (store_id, name, commission_pct, tax_on_commission_pct, fixed_fee, extra_packaging_cost, is_default)
  values (v_k_store, 'Dine-In', 0, 0, 0, 0, true) returning id into v_k_ch_dine;
  insert into public.store_channels (store_id, name, commission_pct, tax_on_commission_pct, fixed_fee, extra_packaging_cost, is_default)
  values (v_k_store, 'GoFood', 20, 0, 1000, 1000, false) returning id into v_k_ch_gofood;
  insert into public.store_channels (store_id, name, commission_pct, tax_on_commission_pct, fixed_fee, extra_packaging_cost, is_default)
  values (v_k_store, 'GrabFood', 20, 0, 1000, 1000, false) returning id into v_k_ch_grab;
  insert into public.store_channels (store_id, name, commission_pct, tax_on_commission_pct, fixed_fee, extra_packaging_cost, is_default)
  values (v_k_store, 'ShopeeFood', 25, 0, 0, 1000, false) returning id into v_k_ch_shopee;

  insert into public.ingredients (store_id, name, purchase_unit, base_unit, conversion_factor, current_price, prev_price, shrinkage_pct)
  values (v_k_store, 'Ayam Fillet', 'kg', 'gr', 1000, 48000, 46000, 0) returning id into v_k_ing_ayam;
  insert into public.ingredients (store_id, name, purchase_unit, base_unit, conversion_factor, current_price, prev_price, shrinkage_pct)
  values (v_k_store, 'Beras', 'kg', 'gr', 1000, 14000, 13500, 0) returning id into v_k_ing_beras;
  insert into public.ingredients (store_id, name, purchase_unit, base_unit, conversion_factor, current_price, prev_price, shrinkage_pct)
  values (v_k_store, 'Cabai Rawit Merah', 'kg', 'gr', 1000, 45000, 45000, 5) returning id into v_k_ing_cabai;
  insert into public.ingredients (store_id, name, purchase_unit, base_unit, conversion_factor, current_price, prev_price, shrinkage_pct)
  values (v_k_store, 'Teh & Gula', 'paket', 'gelas', 50, 50000, 50000, 0) returning id into v_k_ing_teh;

  insert into public.menus (store_id, name, item_type, hidden_cost, target_profit, allow_gramasi_reduction)
  values (v_k_store, 'Ayam Geprek Original', 'single', 1500, 5000, true) returning id into v_k_menu_geprek;
  insert into public.menus (store_id, name, item_type, hidden_cost, target_profit, allow_gramasi_reduction)
  values (v_k_store, 'Es Teh Manis', 'single', 500, 3000, true) returning id into v_k_menu_esteh;
  insert into public.menus (store_id, name, item_type, hidden_cost, target_profit, allow_gramasi_reduction)
  values (v_k_store, 'Paket Kenyang (Geprek + Es Teh)', 'bundle', 500, 6500, true) returning id into v_k_menu_bundle;

  insert into public.recipe_items (menu_id, ingredient_id, qty_used) values
    (v_k_menu_geprek, v_k_ing_ayam, 120),
    (v_k_menu_geprek, v_k_ing_beras, 150),
    (v_k_menu_geprek, v_k_ing_cabai, 25),
    (v_k_menu_esteh, v_k_ing_teh, 1);

  insert into public.bundle_items (bundle_menu_id, child_menu_id, qty) values
    (v_k_menu_bundle, v_k_menu_geprek, 1),
    (v_k_menu_bundle, v_k_menu_esteh, 1);

  insert into public.menu_channel_prices (menu_id, channel_id, selling_price) values
    (v_k_menu_geprek, v_k_ch_dine, 16000),
    (v_k_menu_geprek, v_k_ch_gofood, 22500),
    (v_k_menu_geprek, v_k_ch_grab, 22500),
    (v_k_menu_geprek, v_k_ch_shopee, 22500),
    (v_k_menu_esteh, v_k_ch_dine, 5000),
    (v_k_menu_esteh, v_k_ch_gofood, 7500),
    (v_k_menu_esteh, v_k_ch_grab, 7500),
    (v_k_menu_esteh, v_k_ch_shopee, 7500),
    (v_k_menu_bundle, v_k_ch_dine, 19500),
    (v_k_menu_bundle, v_k_ch_gofood, 28000),
    (v_k_menu_bundle, v_k_ch_grab, 28000),
    (v_k_menu_bundle, v_k_ch_shopee, 28500);

  for v_d in 1..7 loop
    insert into public.daily_closings (store_id, closing_date, cash_in, qris_in, ojol_net_in, purchase_spend, waste_amount, is_late_entry, status)
    values (
      v_k_store,
      v_today - v_d,
      360000 + (v_d * 15000),
      210000 + (v_d * 10000),
      420000 + (v_d * 20000),
      520000,
      25000,
      false,
      'closed'
    )
    returning id into v_k_closing;

    insert into public.menu_sales_daily (closing_id, menu_id, channel_id, qty_sold, hpp_snapshot, price_snapshot, commission_pct_snapshot, is_estimated)
    values
      (v_k_closing, v_k_menu_geprek, v_k_ch_dine, 18 + v_d, 10544, 16000, 0, false),
      (v_k_closing, v_k_menu_geprek, v_k_ch_gofood, 14, 10544, 22500, 20, false),
      (v_k_closing, v_k_menu_esteh, v_k_ch_dine, 22, 1500, 5000, 0, false),
      (v_k_closing, v_k_menu_bundle, v_k_ch_shopee, 8, 12544, 28500, 25, false);
  end loop;

  -- =========================================================================
  -- 2. DEMO SEMBAKO: Toko Beras & Telur Barokah
  -- =========================================================================
  insert into public.stores (user_id, name, business_mode, monthly_rent, monthly_utility, monthly_salary, is_demo)
  values (v_uid, 'Toko Beras & Telur Barokah', 'sembako', 1500000, 500000, 1000000, true)
  returning id into v_s_store;

  insert into public.store_channels (store_id, name, commission_pct, tax_on_commission_pct, fixed_fee, extra_packaging_cost, is_default)
  values (v_s_store, 'Eceran Kios', 0, 0, 0, 0, true) returning id into v_s_ch_eceran;
  insert into public.store_channels (store_id, name, commission_pct, tax_on_commission_pct, fixed_fee, extra_packaging_cost, is_default)
  values (v_s_store, 'Grosir', 0, 0, 0, 0, false) returning id into v_s_ch_grosir;
  insert into public.store_channels (store_id, name, commission_pct, tax_on_commission_pct, fixed_fee, extra_packaging_cost, is_default)
  values (v_s_store, 'Marketplace', 8, 0, 0, 1000, false) returning id into v_s_ch_mp;

  insert into public.ingredients (store_id, name, purchase_unit, base_unit, conversion_factor, current_price, prev_price, shrinkage_pct)
  values (v_s_store, 'Beras Premium Karung', 'karung', 'kg', 50, 650000, 650000, 2) returning id into v_s_ing_beras;
  insert into public.ingredients (store_id, name, purchase_unit, base_unit, conversion_factor, current_price, prev_price, shrinkage_pct)
  values (v_s_store, 'Telur Ayam Peti', 'peti', 'kg', 15, 390000, 375000, 4) returning id into v_s_ing_telur;

  insert into public.menus (store_id, name, item_type, hidden_cost, target_profit, allow_gramasi_reduction)
  values (v_s_store, 'Beras Premium 5 kg', 'single', 1000, 7500, false) returning id into v_s_menu_beras5;
  insert into public.menus (store_id, name, item_type, hidden_cost, target_profit, allow_gramasi_reduction)
  values (v_s_store, 'Telur Ayam 1 kg', 'single', 500, 2500, false) returning id into v_s_menu_telur1;
  insert into public.menus (store_id, name, item_type, hidden_cost, target_profit, allow_gramasi_reduction)
  values (v_s_store, 'Paket Dapur (Beras 5kg + Telur 1kg)', 'bundle', 500, 9000, false) returning id into v_s_menu_bundle;

  insert into public.recipe_items (menu_id, ingredient_id, qty_used) values
    (v_s_menu_beras5, v_s_ing_beras, 5),
    (v_s_menu_telur1, v_s_ing_telur, 1);

  insert into public.bundle_items (bundle_menu_id, child_menu_id, qty) values
    (v_s_menu_bundle, v_s_menu_beras5, 1),
    (v_s_menu_bundle, v_s_menu_telur1, 1);

  insert into public.menu_channel_prices (menu_id, channel_id, selling_price) values
    (v_s_menu_beras5, v_s_ch_eceran, 75000),
    (v_s_menu_beras5, v_s_ch_grosir, 72500),
    (v_s_menu_beras5, v_s_ch_mp, 82500),
    (v_s_menu_telur1, v_s_ch_eceran, 30500),
    (v_s_menu_telur1, v_s_ch_grosir, 29000),
    (v_s_menu_telur1, v_s_ch_mp, 34000),
    (v_s_menu_bundle, v_s_ch_eceran, 104000),
    (v_s_menu_bundle, v_s_ch_grosir, 100500),
    (v_s_menu_bundle, v_s_ch_mp, 115000);

  for v_d in 1..7 loop
    insert into public.daily_closings (store_id, closing_date, cash_in, qris_in, ojol_net_in, purchase_spend, waste_amount, is_late_entry, status)
    values (
      v_s_store,
      v_today - v_d,
      750000 + (v_d * 25000),
      310000,
      210000,
      980000,
      18000,
      false,
      'closed'
    )
    returning id into v_s_closing;

    insert into public.menu_sales_daily (closing_id, menu_id, channel_id, qty_sold, hpp_snapshot, price_snapshot, commission_pct_snapshot, is_estimated)
    values
      (v_s_closing, v_s_menu_beras5, v_s_ch_eceran, 9 + v_d, 67327, 75000, 0, false),
      (v_s_closing, v_s_menu_telur1, v_s_ch_eceran, 16, 27583, 30500, 0, false),
      (v_s_closing, v_s_menu_bundle, v_s_ch_mp, 3, 95410, 115000, 8, false);
  end loop;

  return jsonb_build_object(
    'status', 'ok',
    'kuliner_store_id', v_k_store,
    'sembako_store_id', v_s_store,
    'reset_at', now()
  );
end;
$$;
