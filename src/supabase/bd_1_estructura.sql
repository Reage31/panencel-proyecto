-- =============================================================================
-- PANENCEL · BASE DE DATOS · ARCHIVO 1 DE 3: ESTRUCTURA Y DATOS MÍNIMOS
-- =============================================================================
--
-- Orden de ejecución en el SQL Editor de Supabase:
--   1. bd_1_estructura.sql      ← este archivo
--   2. bd_2_funciones.sql       (funciones que leen y modifican las tablas)
--   3. bd_3_soporte_y_cron.sql  (funciones de apoyo, disparadores y Cron)
--
-- Contiene:
--   - Tablas, columnas, reglas (constraints) e índices.
--   - Seguridad: RLS, políticas y permisos de las tablas.
--   - Vistas del resumen de ventas.
--   - Tiempo real (Realtime) para la tabla de productos.
--   - Imágenes de productos: bucket "productos" de Storage y sus permisos.
--   - Datos mínimos: el usuario administrador de prueba.
--
-- Se puede ejecutar sobre una base vacía o sobre la base que ya existe:
-- todo usa "if not exists" / "drop ... if exists", así que no duplica nada.
--
-- Requisitos en Supabase:
--   - Extensión pgcrypto (este archivo la activa si falta).
--   - Extensión de Cron (Integrations → Cron) para el archivo 3.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

begin;

-- ---------------------------------------------------------------------------
-- 1. TABLAS
-- ---------------------------------------------------------------------------

-- Perfil de cada usuario de Supabase Auth. El rol nunca lo elige el cliente.
create table if not exists public.profiles (
  id         uuid primary key references auth.users (id) on delete cascade,
  full_name  text not null default 'Cliente',
  role       text not null default 'cliente'
    check (role in ('admin', 'cliente')),
  username   text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Categorías (catálogos) del menú. El nombre no se repite.
create table if not exists public.categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  description text not null default '',
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- Productos. "stock" son las piezas disponibles para apartar.
create table if not exists public.products (
  id           uuid primary key default gen_random_uuid(),
  name         text not null,
  description  text not null default '',
  price        numeric(12, 2) not null check (price >= 0),
  emoji        text not null default '',
  is_available boolean not null default true,
  stock        integer not null default 0,
  image_path   text,          -- ruta de la foto en Storage (bucket "productos")
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- Relación muchos a muchos entre categorías y productos.
create table if not exists public.category_products (
  category_id uuid not null references public.categories (id) on delete cascade,
  product_id  uuid not null references public.products  (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (category_id, product_id)
);

-- Pedidos (apartados).
create table if not exists public.orders (
  id                 uuid primary key default gen_random_uuid(),
  code               text not null unique default (
    'PN-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10))
  ),
  customer_id        uuid not null references public.profiles (id) on delete restrict,
  fulfillment_status text not null default 'pending',
  payment_status     text not null default 'pending'
    check (payment_status in ('pending', 'paid', 'failed', 'refunded')),
  payment_method     text not null
    check (payment_method in ('efectivo', 'tarjeta')),
  total_amount       numeric(12, 2) not null check (total_amount >= 0),
  paid_at            timestamptz,
  paid_validated_by  uuid references public.profiles (id) on delete set null,
  payment_reference  text unique,
  completed_at       timestamptz,
  idempotency_key    text,          -- evita pedidos duplicados por reintentos
  expires_at         timestamptz,   -- hasta cuándo es válido el apartado
  extensions_used    integer not null default 0,
  decision_deadline  timestamptz,   -- hasta cuándo puede responder el cliente (tarjeta)
  stock_reserved     boolean not null default false,  -- si sus piezas siguen apartadas
  cancel_reason      text,
  cancelled_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (
    (payment_status in ('paid', 'refunded') and paid_at is not null)
    or (payment_status in ('pending', 'failed') and paid_at is null)
  )
);

-- Renglones de cada pedido. Guardan nombre y precio del momento de la compra.
create table if not exists public.order_items (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references public.orders (id) on delete cascade,
  product_id   uuid references public.products (id) on delete set null,
  product_name text not null,
  unit_price   numeric(12, 2) not null check (unit_price >= 0),
  quantity     integer not null check (quantity > 0 and quantity <= 999),
  line_total   numeric(14, 2) generated always as (unit_price * quantity) stored,
  created_at   timestamptz not null default now()
);

-- Historial de sumas y restas de existencias. El id lo genera la app y sirve
-- como clave de idempotencia: si se reintenta, no se aplica dos veces.
create table if not exists public.stock_movements (
  id          uuid primary key,
  product_id  uuid not null references public.products (id) on delete cascade,
  delta       integer not null check (delta <> 0),
  stock_after integer not null,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 2. COLUMNAS AGREGADAS DESPUÉS (para bases creadas con versiones anteriores)
--    En una base nueva no hacen nada porque las columnas ya existen.
-- ---------------------------------------------------------------------------
alter table public.profiles add column if not exists username text;

alter table public.products add column if not exists stock integer not null default 0;
alter table public.products add column if not exists image_path text;

alter table public.orders
  add column if not exists idempotency_key   text,
  add column if not exists expires_at        timestamptz,
  add column if not exists extensions_used   integer not null default 0,
  add column if not exists decision_deadline timestamptz,
  add column if not exists stock_reserved    boolean not null default false,
  add column if not exists cancel_reason     text,
  add column if not exists cancelled_at      timestamptz;

-- ---------------------------------------------------------------------------
-- 3. REGLAS (constraints) CON NOMBRE: se borran y se vuelven a crear para
--    que este archivo se pueda ejecutar varias veces.
-- ---------------------------------------------------------------------------

-- Usuario: 3 a 30 letras, números o guion bajo (o vacío en cuentas antiguas).
alter table public.profiles drop constraint if exists profiles_username_format;
alter table public.profiles
  add constraint profiles_username_format
  check (username is null or username ~ '^[a-zA-Z0-9_]{3,30}$');

-- Existencias entre 0 y 100,000.
alter table public.products drop constraint if exists products_stock_check;
alter table public.products
  add constraint products_stock_check check (stock >= 0 and stock <= 100000);

-- Estados de entrega. Se borra cualquier regla anterior sobre esta columna
-- (en versiones viejas no tenía nombre fijo y no incluía 'expired').
do $$
declare
  r record;
begin
  for r in
    select conname
    from pg_constraint
    where conrelid = 'public.orders'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%fulfillment_status%'
  loop
    execute format('alter table public.orders drop constraint %I', r.conname);
  end loop;
end;
$$;

alter table public.orders
  add constraint orders_fulfillment_status_check
  check (fulfillment_status in ('pending', 'preparing', 'ready', 'completed', 'cancelled', 'expired'));

alter table public.orders drop constraint if exists orders_extensions_used_check;
alter table public.orders
  add constraint orders_extensions_used_check check (extensions_used between 0 and 10);

alter table public.orders drop constraint if exists orders_cancel_reason_check;
alter table public.orders
  add constraint orders_cancel_reason_check
  check (cancel_reason is null or cancel_reason in ('cliente', 'admin', 'sin_respuesta', 'expiracion'));

-- ---------------------------------------------------------------------------
-- 4. ÍNDICES
-- ---------------------------------------------------------------------------
create index if not exists products_name_idx on public.products (name);
create index if not exists category_products_product_id_idx on public.category_products (product_id);

create unique index if not exists profiles_username_unique
  on public.profiles (lower(username))
  where username is not null;

create index if not exists orders_customer_id_created_at_idx
  on public.orders (customer_id, created_at desc);
create index if not exists orders_payment_status_created_at_idx
  on public.orders (payment_status, created_at desc);
create index if not exists orders_fulfillment_status_created_at_idx
  on public.orders (fulfillment_status, created_at desc);

-- Un cliente no puede repetir la misma clave de idempotencia.
create unique index if not exists orders_idempotency_key_unique
  on public.orders (customer_id, idempotency_key)
  where idempotency_key is not null;

-- Acelera la búsqueda de pedidos vencidos que hace Cron.
create index if not exists orders_open_expires_idx
  on public.orders (expires_at)
  where fulfillment_status in ('pending', 'expired');

create index if not exists order_items_order_id_idx on public.order_items (order_id);
create index if not exists order_items_product_id_idx on public.order_items (product_id);

-- ---------------------------------------------------------------------------
-- 5. is_admin(): va aquí (y no en los archivos de funciones) porque las
--    políticas de seguridad de abajo la usan y debe existir antes que ellas.
-- ---------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles as profile
    where profile.id = (select auth.uid())
      and profile.role = 'admin'
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. SEGURIDAD: RLS (seguridad por fila) y políticas
-- ---------------------------------------------------------------------------
alter table public.profiles          enable row level security;
alter table public.categories        enable row level security;
alter table public.products          enable row level security;
alter table public.category_products enable row level security;
alter table public.orders            enable row level security;
alter table public.order_items       enable row level security;
alter table public.stock_movements   enable row level security;

drop policy if exists profiles_read_self_or_admin on public.profiles;
create policy profiles_read_self_or_admin
on public.profiles for select to authenticated
using (id = (select auth.uid()) or public.is_admin());

drop policy if exists profiles_update_self_or_admin on public.profiles;
create policy profiles_update_self_or_admin
on public.profiles for update to authenticated
using (id = (select auth.uid()) or public.is_admin())
with check (id = (select auth.uid()) or public.is_admin());

drop policy if exists categories_read_active_or_admin on public.categories;
create policy categories_read_active_or_admin
on public.categories for select to anon, authenticated
using (is_active or public.is_admin());

drop policy if exists categories_admin_manage on public.categories;
create policy categories_admin_manage
on public.categories for all to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists products_read_available_or_admin on public.products;
create policy products_read_available_or_admin
on public.products for select to anon, authenticated
using (is_available or public.is_admin());

drop policy if exists products_admin_manage on public.products;
create policy products_admin_manage
on public.products for all to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists category_products_read_available_or_admin on public.category_products;
create policy category_products_read_available_or_admin
on public.category_products for select to anon, authenticated
using (
  public.is_admin()
  or (
    exists (
      select 1 from public.categories as category
      where category.id = category_id and category.is_active
    )
    and exists (
      select 1 from public.products as product
      where product.id = product_id and product.is_available
    )
  )
);

drop policy if exists category_products_admin_manage on public.category_products;
create policy category_products_admin_manage
on public.category_products for all to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists orders_read_owner_or_admin on public.orders;
create policy orders_read_owner_or_admin
on public.orders for select to authenticated
using (customer_id = (select auth.uid()) or public.is_admin());

drop policy if exists order_items_read_owner_or_admin on public.order_items;
create policy order_items_read_owner_or_admin
on public.order_items for select to authenticated
using (
  exists (
    select 1 from public.orders as orders
    where orders.id = order_id
      and (orders.customer_id = (select auth.uid()) or public.is_admin())
  )
);

drop policy if exists stock_movements_admin_read on public.stock_movements;
create policy stock_movements_admin_read
on public.stock_movements for select to authenticated
using (public.is_admin());

-- ---------------------------------------------------------------------------
-- 7. PERMISOS DE TABLAS (mínimos: los cambios a pedidos van por funciones)
-- ---------------------------------------------------------------------------
revoke all on table
  public.profiles, public.categories, public.products,
  public.category_products, public.orders, public.order_items,
  public.stock_movements
from anon, authenticated;

grant select on table
  public.categories, public.products, public.category_products
to anon, authenticated;

grant select on table public.profiles, public.orders, public.order_items, public.stock_movements
to authenticated;

grant update (full_name) on table public.profiles to authenticated;

grant insert, update, delete on table
  public.categories, public.products, public.category_products
to authenticated;

-- ---------------------------------------------------------------------------
-- 8. VISTAS DEL RESUMEN DE VENTAS (zona horaria de Tijuana)
--    Solo cuentan pagos 'paid' y 'pending': los pedidos cancelados quedan
--    como 'refunded' o 'failed' y no aparecen aquí.
-- ---------------------------------------------------------------------------
create or replace view public.admin_sales_summary_by_day
with (security_invoker = true)
as
with paid as (
  select
    (orders.paid_at at time zone 'America/Tijuana')::date as sales_date,
    count(*)                                            as paid_orders,
    sum(orders.total_amount)::numeric(14, 2)            as collected_amount
  from public.orders as orders
  where orders.payment_status = 'paid'
    and public.is_admin()
  group by 1
),
pending as (
  select
    (orders.created_at at time zone 'America/Tijuana')::date as sales_date,
    count(*)                                                 as pending_orders,
    sum(orders.total_amount)::numeric(14, 2)                 as pending_amount
  from public.orders as orders
  where orders.payment_status = 'pending'
    and public.is_admin()
  group by 1
)
select
  coalesce(p.sales_date, d.sales_date)            as sales_date,
  coalesce(p.paid_orders, 0)                      as paid_orders,
  coalesce(p.collected_amount, 0::numeric(14, 2)) as collected_amount,
  coalesce(d.pending_orders, 0)                   as pending_orders,
  coalesce(d.pending_amount, 0::numeric(14, 2))   as pending_amount
from paid p
full outer join pending d on d.sales_date = p.sales_date;

create or replace view public.admin_top_products
with (security_invoker = true)
as
select
  items.product_id,
  items.product_name,
  sum(items.quantity)::bigint           as units_sold,
  sum(items.line_total)::numeric(14, 2) as sales_amount
from public.order_items as items
join public.orders as orders on orders.id = items.order_id
where orders.payment_status = 'paid'
  and public.is_admin()
group by items.product_id, items.product_name;

grant select on table
  public.admin_sales_summary_by_day, public.admin_top_products
to authenticated;

-- ---------------------------------------------------------------------------
-- 9. TIEMPO REAL: la app recibe al instante los cambios de existencias.
--    Supabase Realtime solo avisa de las tablas incluidas en la publicación
--    "supabase_realtime". Las políticas RLS se respetan: cada usuario solo
--    recibe los productos que puede ver.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'products'
     ) then
    alter publication supabase_realtime add table public.products;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- 10. IMÁGENES DE PRODUCTOS (Supabase Storage)
--     Bucket "productos": lectura pública (las fotos se ven en el menú sin
--     iniciar sesión), máximo 2 MB por archivo y solo JPG, PNG o WebP.
--     Solo el administrador puede subir, reemplazar o borrar fotos.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('productos', 'productos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists productos_imagenes_admin_select on storage.objects;
create policy productos_imagenes_admin_select
on storage.objects for select to authenticated
using (bucket_id = 'productos' and public.is_admin());

drop policy if exists productos_imagenes_admin_insert on storage.objects;
create policy productos_imagenes_admin_insert
on storage.objects for insert to authenticated
with check (bucket_id = 'productos' and public.is_admin());

drop policy if exists productos_imagenes_admin_update on storage.objects;
create policy productos_imagenes_admin_update
on storage.objects for update to authenticated
using (bucket_id = 'productos' and public.is_admin())
with check (bucket_id = 'productos' and public.is_admin());

drop policy if exists productos_imagenes_admin_delete on storage.objects;
create policy productos_imagenes_admin_delete
on storage.objects for delete to authenticated
using (bucket_id = 'productos' and public.is_admin());

commit;

-- ---------------------------------------------------------------------------
-- 11. DATOS MÍNIMOS: usuario administrador de prueba
--    Email: l21212354@tectijuana.edu.mx  ·  Contraseña: admin123
--    Si ya existe, no se vuelve a crear (así no se pierden sus pedidos):
--    solo se asegura que tenga rol de administrador.
-- ---------------------------------------------------------------------------
do $$
declare
  v_email   text := 'l21212354@tectijuana.edu.mx';
  v_user_id uuid;
begin
  select id into v_user_id from auth.users where email = v_email;

  if v_user_id is null then
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password,
      email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
      created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000',
      gen_random_uuid(),
      'authenticated',
      'authenticated',
      v_email,
      extensions.crypt('admin123', extensions.gen_salt('bf')),
      now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      '{"full_name":"Administrador"}'::jsonb,
      now(), now(),
      '', '', '', ''
    )
    returning id into v_user_id;

    insert into auth.identities (
      id, user_id, identity_data, provider, provider_id,
      last_sign_in_at, created_at, updated_at
    ) values (
      gen_random_uuid(),
      v_user_id,
      jsonb_build_object('sub', v_user_id::text, 'email', v_email, 'email_verified', true),
      'email',
      v_user_id::text,
      now(), now(), now()
    );
  end if;

  -- El perfil se crea aquí mismo por si el disparador del archivo 3 todavía
  -- no existe (primera instalación).
  insert into public.profiles (id, full_name, role)
  values (v_user_id, 'Administrador', 'admin')
  on conflict (id) do update set role = 'admin';

  raise notice 'Administrador listo (id=%, email=%)', v_user_id, v_email;
end;
$$;


alter publication supabase_realtime add table public.products;

