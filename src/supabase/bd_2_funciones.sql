-- =============================================================================
-- PANENCEL · BASE DE DATOS · ARCHIVO 2 DE 3: FUNCIONES DE NEGOCIO
-- =============================================================================
--
-- Ejecutar DESPUÉS de bd_1_estructura.sql y ANTES de bd_3_soporte_y_cron.sql.
--
-- Contiene las funciones (RPC) que la app llama para leer y modificar las
-- tablas: pedidos, pagos, entregas, apartados, productos, categorías,
-- existencias y perfil. Todas validan en el servidor quién las llama
-- (cliente dueño o administrador) y bloquean la fila que modifican.
--
-- Algunas usan funciones de apoyo del archivo 3 (por ejemplo,
-- order_state_json o cancel_order_internal). Eso no impide crearlas
-- primero: PostgreSQL las busca hasta que la función se ejecuta.
--
-- Se puede ejecutar varias veces sin problema.
-- =============================================================================

begin;

-- Versiones anteriores con otra lista de parámetros. Se borran para que no
-- queden dos funciones con el mismo nombre.
drop function if exists public.create_order(jsonb, text);
drop function if exists public.admin_complete_order(text);
drop function if exists public.admin_complete_order(text, text);
drop function if exists public.admin_save_product(uuid, text, text, text, numeric, boolean, uuid[]);

-- ---------------------------------------------------------------------------
-- PEDIDOS · Crear pedido: revisa existencias, las aparta y fija la hora límite.
--   Con la misma clave de idempotencia devuelve el pedido existente.
-- ---------------------------------------------------------------------------
create or replace function public.create_order(
  p_items jsonb,
  p_payment_method text,
  p_idempotency_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id uuid := auth.uid();
  v_order_id uuid;
  v_order public.orders%rowtype;
  v_total numeric(12, 2);
  v_product_ids uuid[];
  v_quantities int[];
  v_payment_status text;
  v_paid_at timestamptz;
  v_payment_reference text;
  v_existing public.orders%rowtype;
  v_short_name text;
  v_short_stock integer;
begin
  if v_customer_id is null then
    raise exception 'Se requiere iniciar sesion para crear un pedido.'
      using errcode = '42501';
  end if;

  -- Reintento del mismo pedido: se devuelve el existente sin apartar de nuevo.
  if p_idempotency_key is not null then
    select * into v_existing
    from public.orders
    where customer_id = v_customer_id
      and idempotency_key = p_idempotency_key;

    if found then
      return public.order_state_json(v_existing) || jsonb_build_object(
        'id', v_existing.id,
        'total_amount', v_existing.total_amount,
        'replayed', true
      );
    end if;
  end if;

  if p_payment_method is null
    or p_payment_method not in ('efectivo', 'tarjeta') then
    raise exception 'Metodo de pago no valido.'
      using errcode = '22023';
  end if;

  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Los productos deben enviarse como un arreglo JSON.'
      using errcode = '22023';
  end if;

  if jsonb_array_length(p_items) = 0 then
    raise exception 'El pedido debe contener al menos un producto.'
      using errcode = '22023';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(p_items) as elem
    where jsonb_typeof(elem) is distinct from 'object'
      or (elem ->> 'product_id') is null
      or (elem ->> 'product_id') !~*
          '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or (elem ->> 'quantity') is null
      or (elem ->> 'quantity') !~ '^[0-9]+$'
  ) then
    raise exception 'Cada producto debe tener product_id (UUID) y quantity (entero).'
      using errcode = '22023';
  end if;

  select array_agg(agg.product_id), array_agg(agg.quantity)
  into v_product_ids, v_quantities
  from (
    select
      (elem ->> 'product_id')::uuid as product_id,
      sum((elem ->> 'quantity')::int)::int as quantity
    from jsonb_array_elements(p_items) as elem
    group by 1
  ) as agg;

  if exists (
    select 1
    from unnest(v_product_ids, v_quantities) as item(product_id, quantity)
    where item.quantity < 1 or item.quantity > 99
  ) then
    raise exception 'Cada producto debe tener cantidad entre 1 y 99.'
      using errcode = '22023';
  end if;

  -- FOR UPDATE (antes FOR SHARE): bloquea los productos para que dos
  -- clientes no aparten la última pieza al mismo tiempo.
  perform product.id
  from public.products as product
  join unnest(v_product_ids) as req(product_id) on req.product_id = product.id
  order by product.id
  for update of product;

  if exists (
    select 1
    from unnest(v_product_ids) as req(product_id)
    left join public.products as product on product.id = req.product_id
    where product.id is null or not product.is_available
  ) then
    raise exception 'Uno o mas productos no existen o no estan disponibles.'
      using errcode = '22023';
  end if;

  -- Revisa existencias de cada producto.
  select product.name, product.stock
  into v_short_name, v_short_stock
  from unnest(v_product_ids, v_quantities) as item(product_id, quantity)
  join public.products as product on product.id = item.product_id
  where product.stock < item.quantity
  order by product.name
  limit 1;

  if found then
    if v_short_stock = 0 then
      raise exception 'Se agotó "%". Quítalo del carrito para continuar.', v_short_name
        using errcode = '22023';
    end if;
    raise exception 'Solo quedan % piezas de "%". Ajusta la cantidad en tu carrito.',
      v_short_stock, v_short_name
      using errcode = '22023';
  end if;

  select sum(product.price * item.quantity)::numeric(12, 2)
  into v_total
  from unnest(v_product_ids, v_quantities) as item(product_id, quantity)
  join public.products as product on product.id = item.product_id;

  if p_payment_method = 'tarjeta' then
    v_payment_status := 'paid';
    v_paid_at := now();
    v_payment_reference := 'SIMULATED-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
  else
    v_payment_status := 'pending';
    v_paid_at := null;
    v_payment_reference := null;
  end if;

  insert into public.orders (
    customer_id, payment_method, total_amount,
    payment_status, paid_at, payment_reference, idempotency_key,
    expires_at, stock_reserved
  )
  values (
    v_customer_id, p_payment_method, v_total,
    v_payment_status, v_paid_at, v_payment_reference, p_idempotency_key,
    now() + public.order_hold_interval(), true
  )
  returning id into v_order_id;

  insert into public.order_items (order_id, product_id, product_name, unit_price, quantity)
  select v_order_id, product.id, product.name, product.price, item.quantity
  from unnest(v_product_ids, v_quantities) as item(product_id, quantity)
  join public.products as product on product.id = item.product_id;

  -- Aparta las piezas.
  update public.products as product
  set stock = product.stock - item.quantity
  from unnest(v_product_ids, v_quantities) as item(product_id, quantity)
  where product.id = item.product_id;

  select * into v_order from public.orders where id = v_order_id;

  return public.order_state_json(v_order) || jsonb_build_object(
    'id', v_order.id,
    'total_amount', v_order.total_amount,
    'replayed', false
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- PEDIDOS · Consultar un pedido a partir del contenido del QR (admin).
-- ---------------------------------------------------------------------------
create or replace function public.admin_get_order_by_qr(p_qr_payload text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_code text;
  v_order jsonb;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Solo un administrador puede consultar pedidos por QR.'
      using errcode = '42501';
  end if;

  if p_qr_payload is null
    or p_qr_payload !~ '^PANENCEL:ORDER:[A-Z0-9-]{1,64}$' then
    raise exception 'El codigo QR no corresponde a un pedido PANENCEL.'
      using errcode = '22023';
  end if;

  v_code := substring(p_qr_payload from length('PANENCEL:ORDER:') + 1);

  select jsonb_build_object(
    'code', orders.code,
    'customer_name', profile.full_name,
    'payment_method', orders.payment_method,
    'payment_status', orders.payment_status,
    'fulfillment_status', orders.fulfillment_status,
    'total_amount', orders.total_amount,
    'created_at', orders.created_at,
    'items', coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'product_id', items.product_id,
            'name', items.product_name,
            'unit_price', items.unit_price,
            'quantity', items.quantity,
            'line_total', items.line_total
          )
          order by items.created_at, items.id
        )
        from public.order_items as items
        where items.order_id = orders.id
      ),
      '[]'::jsonb
    )
  )
  into v_order
  from public.orders as orders
  join public.profiles as profile on profile.id = orders.customer_id
  where orders.code = v_code;

  if v_order is null then
    raise exception 'No se encontro el pedido del codigo QR.'
      using errcode = 'P0002';
  end if;

  return v_order;
end;
$$;

-- ---------------------------------------------------------------------------
-- PAGOS · Confirmar pago en efectivo (admin). Un pedido expirado se cobra
--   al aceptarlo en admin_complete_order.
-- ---------------------------------------------------------------------------
create or replace function public.admin_confirm_cash_payment(p_order_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Solo un administrador puede confirmar pagos en efectivo.'
      using errcode = '42501';
  end if;

  select * into v_order
  from public.orders
  where code = p_order_code
    and payment_method = 'efectivo'
  for update;

  if not found then
    raise exception 'El pedido no existe o no admite pago en efectivo.'
      using errcode = '22023';
  end if;

  if v_order.fulfillment_status = 'cancelled' then
    raise exception 'El pedido fue cancelado.' using errcode = '22023';
  end if;

  -- Un pedido expirado se cobra al aceptarlo en admin_complete_order, para
  -- que el cobro y el nuevo apartado de existencias ocurran juntos.
  if public.order_is_past_due(v_order) then
    raise exception 'El pedido expiró. Decide si lo aceptas al entregarlo.'
      using errcode = '22023';
  end if;

  if v_order.payment_status <> 'paid' then
    update public.orders
    set payment_status = 'paid',
        paid_at = now(),
        paid_validated_by = auth.uid()
    where id = v_order.id
    returning * into v_order;
  end if;

  return jsonb_build_object(
    'code', v_order.code,
    'payment_status', v_order.payment_status,
    'paid_at', v_order.paid_at,
    'paid_validated_by', v_order.paid_validated_by
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- PAGOS · Confirmar pago con tarjeta desde un proveedor real (solo service_role).
--   Hoy no se usa: el pago con tarjeta es simulado en create_order.
-- ---------------------------------------------------------------------------
create or replace function public.confirm_card_order_payment(
  p_order_code text,
  p_payment_reference text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
  v_reference text := trim(coalesce(p_payment_reference, ''));
begin
  if v_reference = '' then
    raise exception 'Se requiere la referencia confirmada del proveedor de pago.'
      using errcode = '22023';
  end if;

  select * into v_order
  from public.orders
  where code = p_order_code
    and payment_method = 'tarjeta'
  for update;

  if not found then
    raise exception 'El pedido no existe o no admite pago con tarjeta.'
      using errcode = '22023';
  end if;

  if v_order.fulfillment_status = 'cancelled' then
    raise exception 'El pedido fue cancelado.' using errcode = '22023';
  end if;

  if v_order.payment_status = 'paid' then
    if v_order.payment_reference = v_reference then
      return jsonb_build_object(
        'code', v_order.code,
        'payment_status', v_order.payment_status,
        'paid_at', v_order.paid_at
      );
    end if;
    raise exception 'El pedido ya fue pagado con otra referencia.'
      using errcode = '22023';
  end if;

  update public.orders
  set payment_status = 'paid',
      paid_at = now(),
      payment_reference = v_reference
  where id = v_order.id
  returning * into v_order;

  return jsonb_build_object(
    'code', v_order.code,
    'payment_status', v_order.payment_status,
    'paid_at', v_order.paid_at
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- ENTREGAS · Marcar pedido como entregado (admin). p_accept_expired = true
--   acepta un pedido en efectivo expirado: vuelve a apartar y cobra.
-- ---------------------------------------------------------------------------
create or replace function public.admin_complete_order(
  p_order_code     text,
  p_qr_code        text,
  p_accept_expired boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_order public.orders%rowtype;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Solo un administrador puede completar pedidos.'
      using errcode = '42501';
  end if;

  if p_qr_code is null or length(trim(p_qr_code)) = 0 then
    raise exception 'Se requiere el codigo del pedido para confirmar la entrega.'
      using errcode = '22023';
  end if;

  if trim(p_qr_code) <> trim(p_order_code) then
    raise exception 'El codigo no coincide con el pedido seleccionado.'
      using errcode = '22023';
  end if;

  select * into v_order
  from public.orders
  where code = p_order_code
  for update;

  if not found then
    raise exception 'El pedido no existe.' using errcode = '22023';
  end if;

  if v_order.fulfillment_status = 'cancelled' then
    raise exception 'El pedido fue cancelado.' using errcode = '22023';
  end if;

  if v_order.fulfillment_status = 'completed' then
    return public.order_state_json(v_order);
  end if;

  if public.order_is_past_due(v_order) then
    if v_order.payment_method = 'tarjeta' then
      raise exception 'El pedido expiró y el cliente todavía puede extenderlo o cancelarlo desde su app.'
        using errcode = '22023';
    end if;

    if not coalesce(p_accept_expired, false) then
      raise exception 'El pedido expiró a las %. Decide si lo aceptas de todos modos.',
        to_char(v_order.expires_at at time zone 'America/Tijuana', 'HH24:MI')
        using errcode = '22023';
    end if;

    -- Acepta el pedido expirado: vuelve a apartar (falla si ya no hay) y cobra.
    perform public.reserve_order_stock(v_order.id);

    update public.orders
    set payment_status    = 'paid',
        paid_at           = coalesce(paid_at, now()),
        paid_validated_by = coalesce(paid_validated_by, auth.uid())
    where id = v_order.id
    returning * into v_order;
  end if;

  if v_order.payment_status <> 'paid' then
    raise exception 'El pedido debe estar pagado antes de completarse.'
      using errcode = '22023';
  end if;

  update public.orders
  set fulfillment_status = 'completed',
      completed_at       = now(),
      decision_deadline  = null
  where id = v_order.id
  returning * into v_order;

  return public.order_state_json(v_order);
end;
$$;

-- ---------------------------------------------------------------------------
-- APARTADOS · Extender un pedido con tarjeta expirado (cliente, máximo 2 veces).
-- ---------------------------------------------------------------------------
create or replace function public.extend_order(p_order_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
begin
  if v_uid is null then
    raise exception 'Se requiere iniciar sesion.' using errcode = '42501';
  end if;

  select * into v_order
  from public.orders
  where code = p_order_code
  for update;

  if not found or v_order.customer_id <> v_uid then
    raise exception 'El pedido no existe.' using errcode = '22023';
  end if;

  if v_order.payment_method <> 'tarjeta' then
    raise exception 'Solo los pedidos pagados con tarjeta se pueden extender.'
      using errcode = '22023';
  end if;

  if v_order.fulfillment_status = 'cancelled' then
    raise exception 'El pedido ya fue cancelado.' using errcode = '22023';
  end if;

  if v_order.fulfillment_status = 'completed' then
    raise exception 'El pedido ya fue entregado.' using errcode = '22023';
  end if;

  -- Si sigue vigente (por ejemplo, un reintento de una extensión que sí se
  -- aplicó), se devuelve tal cual: así no se extiende dos veces.
  if not public.order_is_past_due(v_order) then
    return public.order_state_json(v_order);
  end if;

  if v_order.extensions_used >= public.order_max_extensions() then
    raise exception 'Ya usaste las % extensiones permitidas.', public.order_max_extensions()
      using errcode = '22023';
  end if;

  if v_order.fulfillment_status = 'expired'
     and v_order.decision_deadline is not null
     and v_order.decision_deadline <= now() then
    raise exception 'Se terminó el tiempo para responder. El pedido se cancelará y se devolverá tu dinero.'
      using errcode = '22023';
  end if;

  update public.orders
  set fulfillment_status = 'pending',
      expires_at         = now() + public.order_extension_interval(),
      extensions_used    = extensions_used + 1,
      decision_deadline  = null
  where id = v_order.id
  returning * into v_order;

  return public.order_state_json(v_order);
end;
$$;

-- ---------------------------------------------------------------------------
-- APARTADOS · Cancelar un pedido (cliente dueño o admin). Devuelve existencias.
-- ---------------------------------------------------------------------------
create or replace function public.cancel_order(p_order_code text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_is_admin boolean := public.is_admin();
begin
  if v_uid is null then
    raise exception 'Se requiere iniciar sesion.' using errcode = '42501';
  end if;

  select * into v_order
  from public.orders
  where code = p_order_code
  for update;

  if not found or (v_order.customer_id <> v_uid and not v_is_admin) then
    raise exception 'El pedido no existe.' using errcode = '22023';
  end if;

  -- Repetir la cancelación no hace nada (seguro ante reintentos).
  if v_order.fulfillment_status = 'cancelled' then
    return public.order_state_json(v_order);
  end if;

  if v_order.fulfillment_status = 'completed' then
    raise exception 'El pedido ya fue entregado y no se puede cancelar.'
      using errcode = '22023';
  end if;

  v_order := public.cancel_order_internal(
    v_order.id,
    case when v_order.customer_id = v_uid then 'cliente' else 'admin' end
  );

  return public.order_state_json(v_order);
end;
$$;

-- ---------------------------------------------------------------------------
-- CATÁLOGO · Crear o editar una categoría y sus productos (admin).
-- ---------------------------------------------------------------------------
create or replace function public.admin_save_category(
  p_category_id uuid,
  p_name        text,
  p_description text,
  p_is_active   boolean,
  p_product_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Solo un administrador puede guardar categorias.'
      using errcode = '42501';
  end if;

  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'El nombre de la categoria es obligatorio.'
      using errcode = '22023';
  end if;

  if p_category_id is null then
    insert into public.categories (name, description, is_active)
    values (
      trim(p_name),
      coalesce(p_description, ''),
      coalesce(p_is_active, true)
    )
    returning id into v_id;
  else
    update public.categories
       set name        = trim(p_name),
           description = coalesce(p_description, ''),
           is_active   = coalesce(p_is_active, true)
     where id = p_category_id
     returning id into v_id;

    if v_id is null then
      raise exception 'La categoria no existe.' using errcode = 'P0002';
    end if;

    delete from public.category_products where category_id = v_id;
  end if;

  if p_product_ids is not null and array_length(p_product_ids, 1) > 0 then
    insert into public.category_products (category_id, product_id)
    select distinct v_id, prod_id
    from unnest(p_product_ids) as prod_id
    where prod_id is not null
    on conflict do nothing;
  end if;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- CATÁLOGO · Crear o editar un producto (admin). p_initial_stock solo se usa al crear.
-- ---------------------------------------------------------------------------
create or replace function public.admin_save_product(
  p_product_id    uuid,
  p_name          text,
  p_description   text,
  p_emoji         text,
  p_price         numeric,
  p_is_available  boolean,
  p_category_ids  uuid[],
  p_initial_stock integer default 0
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_initial integer := coalesce(p_initial_stock, 0);
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Solo un administrador puede guardar productos.'
      using errcode = '42501';
  end if;

  if p_name is null or length(trim(p_name)) = 0 then
    raise exception 'El nombre del producto es obligatorio.'
      using errcode = '22023';
  end if;

  if p_price is null or p_price < 0 then
    raise exception 'El precio debe ser mayor o igual a 0.'
      using errcode = '22023';
  end if;

  if v_initial < 0 or v_initial > 10000 then
    raise exception 'Las existencias iniciales deben estar entre 0 y 10,000.'
      using errcode = '22023';
  end if;

  if p_product_id is null then
    insert into public.products (name, description, emoji, price, is_available, stock)
    values (
      trim(p_name),
      coalesce(p_description, ''),
      coalesce(p_emoji, ''),
      p_price,
      coalesce(p_is_available, true),
      v_initial
    )
    returning id into v_id;

    if v_initial > 0 then
      insert into public.stock_movements (id, product_id, delta, stock_after, created_by)
      values (gen_random_uuid(), v_id, v_initial, v_initial, auth.uid());
    end if;
  else
    -- Al editar, las existencias NO se tocan aquí (se usa admin_adjust_stock).
    update public.products
       set name         = trim(p_name),
           description  = coalesce(p_description, ''),
           emoji        = coalesce(p_emoji, ''),
           price        = p_price,
           is_available = coalesce(p_is_available, true)
     where id = p_product_id
     returning id into v_id;

    if v_id is null then
      raise exception 'El producto no existe.' using errcode = 'P0002';
    end if;

    delete from public.category_products where product_id = v_id;
  end if;

  if p_category_ids is not null and array_length(p_category_ids, 1) > 0 then
    insert into public.category_products (category_id, product_id)
    select distinct cat_id, v_id
    from unnest(p_category_ids) as cat_id
    where cat_id is not null
    on conflict do nothing;
  end if;

  return v_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- EXISTENCIAS · Sumar o restar existencias (admin), con historial e idempotencia.
-- ---------------------------------------------------------------------------
create or replace function public.admin_adjust_stock(
  p_product_id uuid,
  p_delta      integer,
  p_request_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stock integer;
  v_name text;
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Solo un administrador puede cambiar existencias.'
      using errcode = '42501';
  end if;

  if p_request_id is null then
    raise exception 'Falta el identificador del movimiento.' using errcode = '22023';
  end if;

  if p_delta is null or p_delta = 0 then
    raise exception 'Escribe una cantidad distinta de 0.' using errcode = '22023';
  end if;

  if abs(p_delta) > 10000 then
    raise exception 'La cantidad es demasiado grande (máximo 10,000 por movimiento).'
      using errcode = '22023';
  end if;

  -- Reintento del mismo movimiento: no se vuelve a aplicar.
  if exists (select 1 from public.stock_movements where id = p_request_id) then
    select stock into v_stock from public.products where id = p_product_id;
    return jsonb_build_object('stock', v_stock, 'replayed', true);
  end if;

  select stock, name into v_stock, v_name
  from public.products
  where id = p_product_id
  for update;

  if not found then
    raise exception 'El producto no existe.' using errcode = 'P0002';
  end if;

  if v_stock + p_delta < 0 then
    raise exception 'No puedes restar % piezas de "%": solo hay % en existencia.',
      abs(p_delta), v_name, v_stock
      using errcode = '22023';
  end if;

  if v_stock + p_delta > 100000 then
    raise exception 'Las existencias no pueden pasar de 100,000.' using errcode = '22023';
  end if;

  update public.products
  set stock = stock + p_delta
  where id = p_product_id
  returning stock into v_stock;

  insert into public.stock_movements (id, product_id, delta, stock_after, created_by)
  values (p_request_id, p_product_id, p_delta, v_stock, auth.uid());

  return jsonb_build_object('stock', v_stock, 'replayed', false);
end;
$$;

-- ---------------------------------------------------------------------------
-- CATÁLOGO · Poner, cambiar o quitar la foto de un producto (admin).
--   La app sube primero el archivo a Storage y luego registra su ruta aquí.
--   Devuelve la ruta anterior para que la app borre el archivo viejo.
--   p_image_path = null quita la foto.
-- ---------------------------------------------------------------------------
create or replace function public.admin_set_product_image(
  p_product_id uuid,
  p_image_path text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old text;
  v_path text := nullif(trim(coalesce(p_image_path, '')), '');
begin
  if auth.uid() is null or not public.is_admin() then
    raise exception 'Solo un administrador puede cambiar fotos de productos.'
      using errcode = '42501';
  end if;

  -- La foto de un producto debe estar en su propia carpeta: "<id>/archivo".
  if v_path is not null and v_path not like p_product_id::text || '/%' then
    raise exception 'La ruta de la imagen no corresponde a este producto.'
      using errcode = '22023';
  end if;

  select image_path into v_old
  from public.products
  where id = p_product_id
  for update;

  if not found then
    raise exception 'El producto no existe.' using errcode = 'P0002';
  end if;

  update public.products set image_path = v_path where id = p_product_id;

  return jsonb_build_object('image_path', v_path, 'previous_path', v_old);
end;
$$;

-- ---------------------------------------------------------------------------
-- CUENTAS · Obtener el correo a partir del correo o del nombre de usuario (login).
-- ---------------------------------------------------------------------------
create or replace function public.resolve_login_email(p_identifier text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select u.email
  from auth.users u
  left join public.profiles p on p.id = u.id
  where lower(u.email) = lower(trim(p_identifier))
     or lower(p.username) = lower(trim(p_identifier))
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- CUENTAS · Saber si un nombre de usuario está libre (registro).
-- ---------------------------------------------------------------------------
create or replace function public.check_username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from public.profiles
    where lower(username) = lower(trim(p_username))
  );
$$;

-- ---------------------------------------------------------------------------
-- CUENTAS · Actualizar nombre y nombre de usuario del perfil propio.
-- ---------------------------------------------------------------------------
create or replace function public.update_profile(
  p_full_name text,
  p_username text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_username text := nullif(trim(coalesce(p_username, '')), '');
begin
  if v_user_id is null then
    raise exception 'Se requiere iniciar sesion.' using errcode = '42501';
  end if;

  if p_full_name is null or length(trim(p_full_name)) = 0 then
    raise exception 'El nombre no puede estar vacio.' using errcode = '22023';
  end if;

  if v_username is not null then
    if v_username !~ '^[a-zA-Z0-9_]{3,30}$' then
      raise exception 'El nombre de usuario debe tener entre 3 y 30 caracteres alfanumericos o guiones bajos.'
        using errcode = '22023';
    end if;
    if exists (
      select 1 from public.profiles
      where lower(username) = lower(v_username)
        and id <> v_user_id
    ) then
      raise exception 'Ese nombre de usuario ya esta en uso.'
        using errcode = '23505';
    end if;
  end if;

  update public.profiles
  set full_name = trim(p_full_name),
      username = v_username
  where id = v_user_id;

  return jsonb_build_object(
    'full_name', trim(p_full_name),
    'username', v_username
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- PERMISOS: quién puede ejecutar cada función
-- ---------------------------------------------------------------------------
revoke all on function public.create_order(jsonb, text, text)                from public, anon;
grant execute on function public.create_order(jsonb, text, text)             to authenticated;

revoke all on function public.admin_get_order_by_qr(text)                    from public, anon;
grant execute on function public.admin_get_order_by_qr(text)                 to authenticated;

revoke all on function public.admin_confirm_cash_payment(text)               from public, anon;
grant execute on function public.admin_confirm_cash_payment(text)            to authenticated;

revoke all on function public.confirm_card_order_payment(text, text)         from public, anon, authenticated;
grant execute on function public.confirm_card_order_payment(text, text)      to service_role;

revoke all on function public.admin_complete_order(text, text, boolean)      from public, anon;
grant execute on function public.admin_complete_order(text, text, boolean)   to authenticated;

revoke all on function public.extend_order(text)                             from public, anon;
grant execute on function public.extend_order(text)                          to authenticated;

revoke all on function public.cancel_order(text)                             from public, anon;
grant execute on function public.cancel_order(text)                          to authenticated;

revoke all on function public.admin_save_category(uuid, text, text, boolean, uuid[])    from public, anon;
grant execute on function public.admin_save_category(uuid, text, text, boolean, uuid[]) to authenticated;

revoke all on function public.admin_save_product(uuid, text, text, text, numeric, boolean, uuid[], integer)    from public, anon;
grant execute on function public.admin_save_product(uuid, text, text, text, numeric, boolean, uuid[], integer) to authenticated;

revoke all on function public.admin_adjust_stock(uuid, integer, uuid)        from public, anon;
grant execute on function public.admin_adjust_stock(uuid, integer, uuid)     to authenticated;

revoke all on function public.admin_set_product_image(uuid, text)           from public, anon;
grant execute on function public.admin_set_product_image(uuid, text)        to authenticated;

revoke all on function public.resolve_login_email(text)                      from public;
grant execute on function public.resolve_login_email(text)                   to anon, authenticated;

revoke all on function public.check_username_available(text)                 from public;
grant execute on function public.check_username_available(text)              to anon, authenticated;

revoke all on function public.update_profile(text, text)                     from public, anon;
grant execute on function public.update_profile(text, text)                  to authenticated;

commit;
