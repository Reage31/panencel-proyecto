-- =============================================================================
-- PANENCEL · BASE DE DATOS · ARCHIVO 3 DE 3: FUNCIONES DE APOYO Y CRON
-- =============================================================================
--
-- Ejecutar AL FINAL, después de bd_1_estructura.sql y bd_2_funciones.sql.
--
-- Contiene lo que la app no llama directamente, pero que mantiene los datos
-- correctos y evita errores:
--   - Disparadores automáticos (fecha de actualización, perfil al registrarse).
--   - Tiempos del apartado (demo y real) en un solo lugar.
--   - Funciones internas para apartar, devolver existencias y cancelar.
--   - La función que procesa pedidos vencidos y las tareas de Cron.
--
-- Requisito: la extensión de Cron activada en Supabase
-- (Integrations → Cron, o Database → Extensions → pg_cron).
--
-- Se puede ejecutar varias veces sin problema.
-- =============================================================================

begin;

-- ---------------------------------------------------------------------------
-- DISPARADORES · Actualiza updated_at cada vez que cambia una fila.
-- ---------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists categories_set_updated_at on public.categories;
create trigger categories_set_updated_at
before update on public.categories
for each row execute function public.set_updated_at();

drop trigger if exists products_set_updated_at on public.products;
create trigger products_set_updated_at
before update on public.products
for each row execute function public.set_updated_at();

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at
before update on public.orders
for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- DISPARADORES · Crea el perfil al registrarse en Supabase Auth. Toma el nombre
--   de usuario del registro si es válido y está libre. El rol siempre es 'cliente'.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_username text := nullif(trim(new.raw_user_meta_data ->> 'username'), '');
begin
  if v_username is not null and v_username !~ '^[a-zA-Z0-9_]{3,30}$' then
    v_username := null;
  end if;

  begin
    insert into public.profiles (id, full_name, username)
    values (
      new.id,
      coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'Cliente'),
      v_username
    )
    on conflict (id) do nothing;
  exception when unique_violation then
    insert into public.profiles (id, full_name)
    values (
      new.id,
      coalesce(nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''), 'Cliente')
    )
    on conflict (id) do nothing;
  end;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_auth_user();

-- ---------------------------------------------------------------------------
-- TIEMPOS DEL APARTADO (único lugar donde se cambian)
--   Valores de DEMO para la clase. Los reales sugeridos están en cada comentario.
-- ---------------------------------------------------------------------------
-- Cuánto dura el apartado desde que se crea el pedido. Real: '3 hours'.
create or replace function public.order_hold_interval()
returns interval language sql immutable as $$ select interval '180 seconds' $$;

-- Cuánto tiempo agrega cada extensión. Real: '5 minutes'.
create or replace function public.order_extension_interval()
returns interval language sql immutable as $$ select interval '60 seconds' $$;

-- Cuánto tiene el cliente para responder (extender o cancelar) tras expirar.
create or replace function public.order_decision_interval()
returns interval language sql immutable as $$ select interval '120 seconds' $$;

-- Cuántas veces se puede extender un pedido con tarjeta.
create or replace function public.order_max_extensions()
returns integer language sql immutable as $$ select 2 $$;

-- La app lee estos valores para programar sus notificaciones locales.
create or replace function public.order_settings()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'hold_seconds',      extract(epoch from public.order_hold_interval())::int,
    'extension_seconds', extract(epoch from public.order_extension_interval())::int,
    'decision_seconds',  extract(epoch from public.order_decision_interval())::int,
    'max_extensions',    public.order_max_extensions()
  );
$$;

-- Cuánto tiempo agrega cada extensión. Real: '5 minutes'.
create or replace function public.order_extension_interval()
returns interval language sql immutable as $$ select interval '60 seconds' $$;

-- Cuánto tiene el cliente para responder (extender o cancelar) tras expirar.
create or replace function public.order_decision_interval()
returns interval language sql immutable as $$ select interval '120 seconds' $$;

-- Cuántas veces se puede extender un pedido con tarjeta.
create or replace function public.order_max_extensions()
returns integer language sql immutable as $$ select 2 $$;

-- La app lee estos valores para programar sus notificaciones locales.
create or replace function public.order_settings()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'hold_seconds',      extract(epoch from public.order_hold_interval())::int,
    'extension_seconds', extract(epoch from public.order_extension_interval())::int,
    'decision_seconds',  extract(epoch from public.order_decision_interval())::int,
    'max_extensions',    public.order_max_extensions()
  );
$$;

-- Cuánto tiene el cliente para responder (extender o cancelar) tras expirar.
create or replace function public.order_decision_interval()
returns interval language sql immutable as $$ select interval '120 seconds' $$;

-- Cuántas veces se puede extender un pedido con tarjeta.
create or replace function public.order_max_extensions()
returns integer language sql immutable as $$ select 2 $$;

-- La app lee estos valores para programar sus notificaciones locales.
create or replace function public.order_settings()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'hold_seconds',      extract(epoch from public.order_hold_interval())::int,
    'extension_seconds', extract(epoch from public.order_extension_interval())::int,
    'decision_seconds',  extract(epoch from public.order_decision_interval())::int,
    'max_extensions',    public.order_max_extensions()
  );
$$;

-- Cuántas veces se puede extender un pedido con tarjeta.
create or replace function public.order_max_extensions()
returns integer language sql immutable as $$ select 2 $$;

-- La app lee estos valores para programar sus notificaciones locales.
create or replace function public.order_settings()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'hold_seconds',      extract(epoch from public.order_hold_interval())::int,
    'extension_seconds', extract(epoch from public.order_extension_interval())::int,
    'decision_seconds',  extract(epoch from public.order_decision_interval())::int,
    'max_extensions',    public.order_max_extensions()
  );
$$;

-- La app lee estos valores para programar sus notificaciones locales.
create or replace function public.order_settings()
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'hold_seconds',      extract(epoch from public.order_hold_interval())::int,
    'extension_seconds', extract(epoch from public.order_extension_interval())::int,
    'decision_seconds',  extract(epoch from public.order_decision_interval())::int,
    'max_extensions',    public.order_max_extensions()
  );
$$;

-- ---------------------------------------------------------------------------
-- APOYO · Indica si un pedido ya pasó su hora límite (aunque Cron aún no lo marque).
-- ---------------------------------------------------------------------------
create or replace function public.order_is_past_due(p_order public.orders)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_order.fulfillment_status = 'expired'
      or (p_order.fulfillment_status = 'pending'
          and p_order.expires_at is not null
          and p_order.expires_at <= now());
$$;

-- ---------------------------------------------------------------------------
-- APOYO · Datos de un pedido que la app necesita después de cada acción.
-- ---------------------------------------------------------------------------
create or replace function public.order_state_json(p_order public.orders)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select jsonb_build_object(
    'code',               p_order.code,
    'fulfillment_status', p_order.fulfillment_status,
    'payment_status',     p_order.payment_status,
    'expires_at',         p_order.expires_at,
    'extensions_used',    p_order.extensions_used,
    'decision_deadline',  p_order.decision_deadline,
    'cancel_reason',      p_order.cancel_reason,
    'completed_at',       p_order.completed_at
  );
$$;

-- ---------------------------------------------------------------------------
-- APOYO · Devuelve al inventario las piezas de un pedido, solo si seguían apartadas.
-- ---------------------------------------------------------------------------
create or replace function public.release_order_stock(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.orders where id = p_order_id and stock_reserved
  ) then
    return;
  end if;

  update public.products as product
  set stock = product.stock + item.qty
  from (
    select product_id, sum(quantity)::int as qty
    from public.order_items
    where order_id = p_order_id and product_id is not null
    group by product_id
  ) as item
  where product.id = item.product_id;

  update public.orders set stock_reserved = false where id = p_order_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- APOYO · Vuelve a apartar las piezas de un pedido (admin acepta un efectivo expirado).
--   Falla con un mensaje claro si ya no alcanzan.
-- ---------------------------------------------------------------------------
create or replace function public.reserve_order_stock(p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_stock integer;
begin
  if exists (
    select 1 from public.orders where id = p_order_id and stock_reserved
  ) then
    return;
  end if;

  perform product.id
  from public.products as product
  where product.id in (
    select product_id from public.order_items
    where order_id = p_order_id and product_id is not null
  )
  order by product.id
  for update of product;

  select product.name, product.stock
  into v_name, v_stock
  from (
    select product_id, sum(quantity)::int as qty
    from public.order_items
    where order_id = p_order_id and product_id is not null
    group by product_id
  ) as item
  join public.products as product on product.id = item.product_id
  where product.stock < item.qty
  order by product.name
  limit 1;

  if found then
    raise exception 'Ya no hay suficientes existencias de "%" (quedan %). No se puede aceptar el pedido.',
      v_name, v_stock
      using errcode = '22023';
  end if;

  update public.products as product
  set stock = product.stock - item.qty
  from (
    select product_id, sum(quantity)::int as qty
    from public.order_items
    where order_id = p_order_id and product_id is not null
    group by product_id
  ) as item
  where product.id = item.product_id;

  update public.orders set stock_reserved = true where id = p_order_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- APOYO · Cancela un pedido ya bloqueado: devuelve existencias y marca el pago
--   como devuelto (tarjeta) o fallido (efectivo pendiente).
-- ---------------------------------------------------------------------------
create or replace function public.cancel_order_internal(p_order_id uuid, p_reason text)
returns public.orders
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
begin
  perform public.release_order_stock(p_order_id);

  update public.orders
  set fulfillment_status = 'cancelled',
      cancel_reason      = p_reason,
      cancelled_at       = now(),
      decision_deadline  = null,
      payment_status     = case
                             when payment_status = 'paid' then 'refunded'
                             when payment_status = 'pending' then 'failed'
                             else payment_status
                           end
  where id = p_order_id
  returning * into v_order;

  return v_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- CRON · Procesa pedidos vencidos (la ejecuta Cron cada 5 segundos):
--   - Tarjeta: espera respuesta del cliente, o cancela si ya no hay extensiones.
--   - Efectivo: lo marca expirado y devuelve existencias.
--   - Tarjeta sin respuesta a tiempo: cancela y devuelve el dinero (simulado).
-- ---------------------------------------------------------------------------
create or replace function public.process_expired_orders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_count integer := 0;
begin
  -- a) Apartados que llegaron a su hora límite.
  for v_order in
    select * from public.orders
    where fulfillment_status = 'pending'
      and expires_at is not null
      and expires_at <= now()
    order by expires_at
    for update skip locked
  loop
    if v_order.payment_method = 'tarjeta' then
      if v_order.extensions_used >= public.order_max_extensions() then
        -- Ya no quedan extensiones: se cancela y se devuelve el dinero.
        perform public.cancel_order_internal(v_order.id, 'expiracion');
      else
        -- Se espera la respuesta del cliente (extender o cancelar).
        update public.orders
        set fulfillment_status = 'expired',
            decision_deadline  = v_order.expires_at + public.order_decision_interval()
        where id = v_order.id;
      end if;
    else
      -- Efectivo: se devuelven las existencias; el admin decide al escanear.
      update public.orders set fulfillment_status = 'expired' where id = v_order.id;
      perform public.release_order_stock(v_order.id);
    end if;
    v_count := v_count + 1;
  end loop;

  -- b) Pedidos con tarjeta cuyo cliente no respondió a tiempo.
  for v_order in
    select * from public.orders
    where fulfillment_status = 'expired'
      and payment_method = 'tarjeta'
      and decision_deadline is not null
      and decision_deadline <= now()
    for update skip locked
  loop
    perform public.cancel_order_internal(v_order.id, 'sin_respuesta');
    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

-- ---------------------------------------------------------------------------
-- PERMISOS
-- ---------------------------------------------------------------------------
-- Funciones internas: nadie las llama desde la app.
revoke all on function public.set_updated_at()                  from public, anon, authenticated;
revoke all on function public.handle_new_auth_user()            from public, anon, authenticated;
revoke all on function public.release_order_stock(uuid)         from public, anon, authenticated;
revoke all on function public.reserve_order_stock(uuid)         from public, anon, authenticated;
revoke all on function public.cancel_order_internal(uuid, text) from public, anon, authenticated;
revoke all on function public.process_expired_orders()          from public, anon, authenticated;

-- La app lee los tiempos del apartado.
revoke all on function public.order_settings()                  from public, anon;
grant execute on function public.order_settings()               to authenticated;

commit;

-- ---------------------------------------------------------------------------
-- TAREAS DE CRON (fuera de la transacción)
--   Programar con el mismo nombre actualiza la tarea si ya existía, así que
--   no se duplican. Cada línea devuelve el número (jobid) de la tarea.
-- ---------------------------------------------------------------------------

-- Cada 5 segundos: expira apartados y cancela los que no tuvieron respuesta.
-- Si Supabase no acepta segundos (Postgres anterior a 15.1.1.61), usa
-- '* * * * *' (cada minuto).
select cron.schedule(
  'panencel-procesar-pedidos-vencidos',
  '5 seconds',
  $$ select public.process_expired_orders(); $$
);

-- Cada día a las 3:00 (UTC): borra el historial de ejecuciones de Cron de
-- más de un día, porque una tarea cada 5 segundos genera muchos registros.
select cron.schedule(
  'panencel-limpiar-historial-cron',
  '0 3 * * *',
  $$ delete from cron.job_run_details where end_time < now() - interval '1 day'; $$
);
