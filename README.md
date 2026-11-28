# PANENCEL

App móvil de pedidos para una panadería, hecha con **Expo (React Native) + TypeScript + Supabase**. El cliente aparta pan desde la app y lo recoge con un código QR; el administrador gestiona productos, categorías, existencias y entregas.

## Instalación

Todos los comandos se ejecutan en la terminal de VS Code, dentro de la carpeta `panencel` (donde está `App.tsx`).

```
npm install                 # instala las dependencias (incluye expo-notifications)
npx expo install expo-image-picker base64-arraybuffer
npx tsc --noEmit            # revisa que no haya errores en el código (ejecútalo antes de iniciar)
npx expo start              # inicia el proyecto
npx expo start --android    # inicia en el emulador de Android Studio
npx expo lint               # revisa el estilo del código
npx expo-doctor             # diagnostica problemas de dependencias
npx expo install --fix      # corrige versiones incompatibles
```

Si `package.json` todavía no incluye las librerías de fotos, instálalas una vez con `npx expo install expo-image-picker base64-arraybuffer` (después, a los demás les basta `npm install`).

Las credenciales de Supabase van en `.env.local` (`EXPO_PUBLIC_SUPABASE_URL` y `EXPO_PUBLIC_SUPABASE_ANON_KEY`).

## Base de datos

Los archivos están en `src/supabase/`. Se ejecutan **en este orden** en el *SQL Editor* de Supabase:

| Archivo | Contenido |
|---|---|
| `bd_1_estructura.sql` | Tablas, reglas, índices, seguridad (RLS y permisos), vistas de ventas y el usuario admin de prueba (`l21212354@tectijuana.edu.mx` / `admin123`). |
| `bd_2_funciones.sql` | Funciones que usa la app: pedidos, pagos, entregas, extender y cancelar, productos, categorías, existencias, login y perfil. |
| `bd_3_soporte_y_cron.sql` | Disparadores, tiempos del apartado, funciones internas y las tareas de **Cron**. |

- Sirven para crear la base desde cero o para ejecutarse sobre la existente: no duplican ni borran datos.
- Antes del archivo 3 hay que activar **Cron** en Supabase (*Integrations → Cron*). Cron ejecuta una tarea en la base cada cierto tiempo, aunque nadie tenga la app abierta. El archivo 3 crea dos tareas: una que procesa los pedidos vencidos **cada 5 segundos** y otra que limpia su historial una vez al día. Se ven en *Integrations → Cron → Jobs*.
- El archivo 1 crea el espacio de **fotos de productos** en Supabase Storage (bucket `productos`, público para ver, máximo 2 MB, solo JPG/PNG/WebP; solo el admin sube o borra) y la columna `image_path`.
- El archivo 1 activa el **tiempo real** de la tabla de productos (publicación `supabase_realtime`), que usa la vista de existencias del admin.
- Los productos nuevos o existentes sin existencias aparecen **agotados**. Para la demo, al final de `bd_1_estructura.sql` hay una línea opcional que les da 20 piezas.

## Organización de las carpetas

```
panencel/
├── App.tsx            navegación entre pantallas y conexión de todas las capas
└── src/
    ├── screens/       pantallas (cliente/, administrador/ y compartidas)
    ├── components/    piezas reutilizables de interfaz
    ├── controllers/   hooks con el estado de cada dominio
    ├── repositories/  funciones que hablan con Supabase
    ├── models/        tipos de datos
    ├── context/       estado global: sesión y carrito
    ├── supabase/      cliente, reintentos, errores, validaciones y archivos SQL
    ├── fixtures/      datos de ejemplo
    └── theme.ts       colores, tamaños y espaciados
```

- **screens:** solo dibujan; reciben datos y acciones por props. No llaman a Supabase.
- **components:** botones, campos con error (`AppInput`, `FieldError`), tarjeta de pedido, modal de pago, QR, cuenta regresiva (`ExpiryCountdown`), búsqueda y filtros (`MenuFilters`), aviso de carrito ajustado (`CartAdjustmentNotice`) y ventana para escribir la cantidad (`QuantityEditor`) y foto del producto con respaldo de emoji (`ProductImage`).
- **controllers:** `controllercatalogo`, `controllerproducto` (incluye existencias), `controllerorden` (pedidos, extender, cancelar), `controllernotificaciones` (avisos de expiración) y `controllerventas` (equipo del resumen de ventas).
- **repositories:** un archivo por entidad. Es la única capa que hace consultas a Supabase, siempre con reintentos.
- **context:** `AuthContext` (sesión y perfil) y `CartContext` (carrito, guardado en el teléfono y limitado a las existencias).
- **supabase:** `client.ts` (conexión), `async.ts` (reintentos y tiempos límite), `servererrors.ts` (traduce errores del servidor), `localerrors.ts` (valida formularios), `database.types.ts` (tipos de la base) y los archivos SQL.

Las capas se comunican así: Pantallas → App.tsx → Controllers → Repositories → Supabase (ver el diagrama completo al final).

## Cómo funciona

### Pedidos como apartados
1. El cliente arma su carrito; el botón **+** no deja pasar de las existencias (máximo 99 por producto). Para cantidades grandes, **toca el número** (o mantén presionado **+**) y escribe la cantidad. Cada producto muestra su descripción.
2. Al confirmar, el servidor revisa existencias, las **aparta** (las descuenta) y fija la hora límite para recogerlo. Si otro cliente apartó las últimas piezas, avisa "Solo quedan N".
3. El cliente ve su código, el QR y una cuenta regresiva. El botón "Volver al inicio" lo regresa al menú.

**Modo invitado:** puede ver el menú y armar el carrito, pero no pedir. Al pulsar *Continuar* en el carrito, la app lo lleva a **Crear cuenta** con su carrito guardado; al tener cuenta, regresa directo al carrito.

**Tarjeta (pago simulado):** al vencer, llega una notificación con *Extender* o *Cancelar pedido*. Puede extender **2 veces**. Si cancela, no responde a tiempo o vence una tercera vez, se cancela, vuelven las existencias y se marca la **devolución simulada**.

**Efectivo:** al vencer, vuelven las existencias. Si el cliente llega después, el admin decide al escanear: **Aceptar y cobrar** (si todavía hay piezas) o **Rechazar**.

**Dos clientes, pocas piezas:** el carrito no aparta; las piezas se apartan al confirmar, y el servidor atiende los pedidos de uno en uno (bloquea el producto). Si hay 15 y dos clientes confirman 10 cada uno, el primero se lleva 10 y el segundo recibe "Solo quedan 5 piezas…". El carrito del segundo baja a 5 en cuanto cambian las existencias (o tras el rechazo), con un aviso **"Ajustamos tu carrito"** en el menú, el carrito y el pago. La cantidad ajustada se queda así aunque después vuelvan piezas; el cliente decide si vuelve a subirla.

**Cancelar:** el cliente puede cancelar desde "Mis pedidos" mientras el pedido no se haya entregado. El admin también puede cancelar desde el detalle del pedido.

| Tiempos | Demo (actual) | Real sugerido |
|---|---|---|
| Duración del apartado | 180 s | 3 horas |
| Cada extensión | 60 s | 5 minutos |
| Tiempo para responder | 120 s | 120 s |

Se cambian en las funciones `order_*_interval()` de `bd_3_soporte_y_cron.sql`, y también en `DEFAULT_ORDER_SETTINGS` de `controllerorden.ts` como respaldo.

### Búsqueda y filtros del menú
En el Menú del cliente y del admin hay una **barra de búsqueda** (busca en nombre, descripción y categoría, sin importar mayúsculas ni acentos) y un botón **☰ Filtros** que abre la lista completa de categorías, con cuántos productos tiene cada una. Si hay más de 8 categorías, la lista tiene su propio buscador. Búsqueda y categoría se combinan.

### Entregas (admin)
En **Pedidos**, el admin escanea el QR o escribe el código del cliente y se abre la **vista previa de ese pedido**. Ahí lo entrega con *Marcar como entregado*, o con *Cobrado y entregar* si es en efectivo y aún no se cobra. Si el pedido en efectivo ya expiró, ahí mismo elige *Aceptar y cobrar* o *Rechazar*.

La pantalla no muestra todos los pedidos, solo los **pedidos escaneados** (hasta 20, el más reciente primero) con su estado actual; tocar uno vuelve a abrir su vista previa. La lista se vacía al cerrar sesión. Si un código no está cargado, la app recarga los pedidos y lo busca de nuevo.

### Fotos de productos (admin)
En el formulario de producto, la sección **Foto** permite elegir una imagen de la **Galería** o tomarla con la **Cámara**. Se recorta en cuadrado y se reduce de calidad para que pese poco; se revisa que sea JPG, PNG o WebP de máximo 2 MB. El cambio se guarda al pulsar *Guardar* (en un producto nuevo, la foto se sube después de crearlo). Al cambiar o quitar la foto, o al borrar el producto, se borra el archivo viejo de Storage. La foto se ve en el menú del cliente y del admin, en la lista de productos y en el carrito; si no hay foto o no carga (por ejemplo, sin internet), se muestra el emoji.

### Existencias (admin)
Al crear un producto se escriben sus existencias iniciales. Al editarlo se pueden **sumar** (llegó producto) o **restar** (venta en mostrador o merma). Cada movimiento queda registrado y no se aplica dos veces aunque se reintente.

En **Menú** (vista del catálogo del admin), cada producto muestra su descripción y sus existencias, que se actualizan **en tiempo real** con Supabase Realtime: si un cliente aparta piezas o se cancela un pedido, el número cambia solo, sin recargar. El menú de los clientes también recibe estos cambios. Si se corta la conexión, al recuperarla se recarga la lista.

### Notificaciones
Son **locales**: el propio teléfono las programa para la hora que calculó el servidor. Funcionan en Expo Go y no necesitan Firebase. La notificación solo avisa; quien expira y cancela es el servidor (Cron), así que el pedido se procesa aunque el teléfono esté apagado.

- **"Tu apartado vence pronto":** llega un tercio del tiempo antes de vencer (en la demo, 60 s antes; tras una extensión, 20 s antes). Aplica a tarjeta y efectivo.
- **"Tu apartado expiró":** con botones *Extender* y *Cancelar pedido* (solo tarjeta). Si la app está abierta, en lugar de la notificación aparece un aviso en pantalla con las mismas opciones.
- **"Pedido cancelado":** cuando no hubo respuesta o se acabaron las extensiones.
- Si el usuario negó el permiso, "Mis pedidos" lo indica con un botón para abrir los ajustes. Los errores de notificaciones se ven en la consola de Metro con la etiqueta `[notificaciones]`.

## Conexión, errores y validaciones

- **Cortes de internet:** las llamadas tienen tiempo límite (15 s, 20 s al crear pedidos) y se reintentan hasta 3 veces solo si el error es de red.
- **Sin pedidos duplicados:** cada pedido lleva una clave ligada al carrito y guardada en el teléfono; reintentar con el mismo carrito nunca crea un segundo pedido.
- **Recarga automática:** al abrir Pedidos o Mis pedidos, al deslizar hacia abajo, al volver a la app y al vencer un apartado.
- **Sin internet al abrir la app:** si el cliente ya había entrado antes en ese teléfono, la app abre con su perfil guardado y en **Mis pedidos** muestra los pedidos guardados, con su **QR**, para recogerlos aunque no haya señal (con un aviso de "Sin conexión"). Si nunca había entrado, se muestra "Sin conexión" con botón de reintentar. Al cerrar sesión se borran del teléfono el perfil y los pedidos guardados. Cerrar sesión funciona sin internet.
- **Mensajes claros:** `servererrors.ts` traduce los errores de Supabase al español (por ejemplo, "Ya existe una categoría con ese nombre"). Nunca se muestra un texto técnico en inglés.
- **Validaciones:** `localerrors.ts` revisa cada formulario (producto, categoría, login, registro, perfil, tarjeta y existencias) y muestra el error debajo del campo, en rojo. Para probar el pago con tarjeta: `4242 4242 4242 4242`.
- **Seguridad en el servidor:** cada función valida quién la llama (dueño o admin) y bloquea la fila del pedido, para que dos acciones al mismo tiempo no choquen.

## Notas

- **Resumen de ventas (otro equipo):** no se modificó. Los pedidos cancelados quedan con pago `refunded` o `failed`, así que sus vistas no los cuentan. El estado nuevo de entrega es `expired`.
- **Pendiente:** la app no detecta en tiempo real si hay internet (requeriría `@react-native-community/netinfo`) y no funciona sin conexión.
- `crear_bd_panencel.txt` y `migracion_apartados.sql` ya no se usan; su contenido está en los 3 archivos de la base.

## Arquitectura de comunicación del proyecto

```
┌─────────────────────────────────────────────────────────────────┐
│                         PANTALLAS (screens)                     │
│  LoginScreen, MenuScreen, CartScreen, CheckoutScreen,           │
│  OrdersScreen, ProductsScreen, CatalogsScreen, PerfilScreen...  │
└───────────────────────────┬─────────────────────────────────────┘
                            │ props + callbacks
┌───────────────────────────▼─────────────────────────────────────┐
│                    APP.TSX (router + glue)                      │
└───────────────────────────┬─────────────────────────────────────┘
                            │ invoca hooks
┌───────────────────────────▼─────────────────────────────────────┐
│                    CONTROLLERS (hooks con estado)               │
│  useCatalogsController, useProductsController,                  │
│  useOrdersController, useOrderNotifications, useSalesController │
└───────────────────────────┬─────────────────────────────────────┘
                            │ llama funciones
┌───────────────────────────▼─────────────────────────────────────┐
│                    REPOSITORIES (funciones puras)               │
│  listProducts, saveProduct, listOrders, createOrder...          │
└───────────────────────────┬─────────────────────────────────────┘
                            │ usa client + withRetry
┌───────────────────────────▼─────────────────────────────────────┐
│  INFRAESTRUCTURA (supabase/client, async, servererrors,         │
│                   localerrors)                                  │
└───────────────────────────┬─────────────────────────────────────┘
                            │ HTTPS + JWT
┌───────────────────────────▼─────────────────────────────────────┐
│                        SUPABASE                                 │
│  PostgREST + PostgreSQL + Auth + RLS + RPC PL/pgSQL + Cron      │
└─────────────────────────────────────────────────────────────────┘

En paralelo:
┌─────────────────────────────┐      ┌─────────────────────────────┐
│    CONTEXT (estado global)  │      │    MODELS (tipos de dominio)│
│  AuthContext, CartContext   │      │  Product, Order, Catalog... │
└─────────────────────────────┘      └─────────────────────────────┘
```
