# PANENCEL

## Dependencias a installar
Hay que instalar las dependencias desde la terminal de vs code
estas se instalan dentro de la carpeta de panencel donde esta ubicado el app.tsx
por lo que primero deben de abir una terminal en vs code y ejecutar un cd con la ruta de la carpeta de panencel esto es obligatorio para todos los comandos.

npm install
npm install @supabase/supabase-js @supabase/ssr
npx expo install
npx tsc --noEmit            # EJECUTEN ESTO ANTES DE DAR AL START ES PARA VER QUE NO HAY ERROR EN EL CODIGO
npx expo start              # start the dev server (este inicia el proyecto)
npx expo start --android    # inicia el proyecto en el emulador de andrioid studio
npx expo lint               # lint
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions

## Organización de las carpetas
panencel/
├── App.tsx
└── src/
    ├── screens/
    ├── components/
    ├── controllers/
    ├── repositories/
    ├── models/
    ├── context/
    ├── supabase/
    ├── fixtures/
    └── theme/


src/screens contiene todas las pantallas, organizadas por audiencia: cliente/ para el usuario que compra, administrador/ para el que gestiona, y en la raíz las pantallas compartidas (LoginScreen, RegisterScreen, PerfilScreen). Cada pantalla es un componente funcional de React que recibe datos y callbacks por props. No realiza llamadas a Supabase, no importa fixtures y no contiene lógica de negocio. Su única responsabilidad es dibujar.

src/components alberga los componentes reutilizables que aparecen en más de una pantalla: botones (AppButton, PrimaryButton), contenedores (ScreenContainer), navegación del administrador (AdminNav), tarjetas de pedido (OrderPreview), modal de pago (CardPaymentModal) y generador de QR (QrPlaceholder). No contiene lógica de red ni de estado.

src/controllers contiene los hooks personalizados que sostienen el estado reactivo de cada dominio. Hay cinco controllers: controllercatalogo, controllerproducto, controllerorden, controllerventas y (en la parte de autenticación) la lógica que vive dentro de AuthContext. Cada controller expone un objeto con los datos del dominio, indicadores de carga y error, y las operaciones disponibles. Internamente usan useState, useEffect y useCallback para reaccionar al ciclo de vida de la pantalla y memorizar callbacks.

src/repositories contiene las funciones puras de acceso a datos. No usan hooks, no mantienen estado, no conocen React. Cada archivo corresponde a una entidad del dominio (repositoryauth, repositorycatalogos, repositoryproductos, repositoryordenes, repositoryperfil, repositoryventas) y expone funciones asíncronas que llaman a Supabase mediante el cliente, ya sea a través de consultas SQL generadas por PostgREST (
select
, insert, update, delete) o mediante RPC a funciones PL/pgSQL definidas en la base. Es la única capa que importa 
client.ts
.

src/models contiene las definiciones de tipos que representan las entidades del dominio: Product, Catalog, Order, User, Period, PaymentMethod, entre otras. Son interfaces y tipos de TypeScript, sin lógica ejecutable. Sirven de contrato entre capas.

src/context contiene los dos proveedores de estado global: AuthContext (sesión del usuario, login, registro, logout, refresco del perfil) y CartContext (carrito de compras en memoria). A diferencia de los controllers, estos proveedores viven por encima de todas las pantallas y son accesibles desde cualquier componente mediante useAuth y useCart.

src/supabase contiene la infraestructura de comunicación con el backend:

client.ts crea el singleton del cliente de Supabase con persistencia de sesión en AsyncStorage y auto-refresh de tokens. Expone requireSupabase() como guard para evitar llamadas cuando las credenciales no están configuradas.

database.types.ts contiene los tipos autogenerados del esquema de la base de datos. No se edita a mano; se regenera cuando cambia el esquema.

async.ts provee withRetry, withTimeout, TimeoutError y generateUUID. Todas las llamadas de red de los repositories pasan por withRetry.

errors.ts provee classifyError, que convierte errores técnicos en mensajes accionables para el usuario.

src/fixtures contiene datos de ejemplo temporales. Actualmente mock.ts (ventas) y mockData.ts (usuario invitado) siguen en uso; orders.ts puede eliminarse porque ya nadie lo importa.

src/theme centraliza colores, tamaños de fuente, radios de borde y espaciados. Ninguna pantalla declara literales visuales; todas importan del theme.


## Flujo de operaciones 
## Lectura
El ejemplo más limpio para explicar la arquitectura es el flujo de carga de productos, que ocurre cuando el cliente entra al menú:

App.tsx monta el componente AppContent y llama al hook useProductsController.

El controller, en su useEffect inicial, invoca refresh(), que pone loading en true y llama a listProducts() del repositorio.

listProducts ejecuta tres consultas en paralelo a Supabase mediante Promise.all: products, categories y category_products. Envuelve el conjunto en withRetry, que aplica timeout de 15 segundos y hasta 3 intentos con backoff exponencial ante errores de red.

Supabase PostgREST recibe las tres peticiones HTTP con el JWT del usuario en el header Authorization. Aplica las políticas RLS correspondientes y devuelve solo las filas que el usuario tiene permitido ver. La política products_read_available_or_admin filtra productos no disponibles para clientes, mientras que un admin ve todos.

El repositorio transforma las filas crudas de Supabase al modelo de dominio Product, agregando el nombre de las categorías concatenado y el array de catalogIds.

El controller recibe el array de productos, actualiza su estado interno con setProducts y pone loading en false. Si hubo error, classifyError(cause).message puebla el estado de error con un mensaje accionable.

React detecta el cambio de estado y re-renderiza App.tsx, que pasa los nuevos productos a MenuScreen.

MenuScreen renderiza la lista filtrada por categoría activa y muestra los productos con sus precios, emojis y controles de cantidad.


## Hacer una Orden
El flujo de creación de pedido es el más complejo del proyecto porque combina idempotencia, transacciones en el servidor y validaciones en varios niveles:

El cliente confirma el pago en CheckoutScreen, que invoca onConfirm(method).

App.tsx llama handleConfirmOrder, que pone creatingOrder en true y delega en 
checkout
 del controller.

El controller verifica si ya existe una clave de idempotencia en pendingKeyRef. Si no existe, la genera con generateUUID() y la guarda. Todos los reintentos posteriores dentro del mismo intento de checkout reutilizarán esa misma clave.

El controller llama a createOrder(items, method, idempotencyKey) del repositorio.

El repositorio envuelve la llamada en withRetry con attempts: 3 y timeoutMs: 20000. Envía el RPC create_order con los tres parámetros.

Supabase ejecuta la función PL/pgSQL create_order en una única transacción:

Si la idempotency_key ya existe para este cliente, devuelve el pedido existente con replayed: true sin insertar nada nuevo. Esto resuelve la pérdida de respuesta en reintentos.

Valida los ítems con expresiones regulares antes de castear.

Bloquea los productos con FOR SHARE para evitar que un admin cambie el precio o la disponibilidad durante el cálculo.

Verifica que todos los productos existan y estén disponibles.

Calcula el total con los precios vigentes en la base, no con los que el cliente creía conocer.

Determina payment_status: tarjeta → paid (simulado con referencia SIMULATED-...), efectivo → pending.

Inserta orders y order_items.

Devuelve {id, code, total_amount, payment_status, replayed}.

El repositorio mapea la respuesta al tipo CreateOrderResult y la devuelve al controller.

El controller limpia pendingKeyRef, construye el objeto Order local combinando la respuesta del servidor con el snapshot del carrito (para nombres y detalles que no viajan al servidor), y lo agrega al estado sin duplicar si ya existía (caso replayed).

El controller retorna el pedido nuevo. App.tsx navega a OrderSuccessScreen pasando el pedido, y OrderSuccessScreen muestra el código real y el QR con payload PANENCEL:ORDER:${code}.

## Mientras en el administrador
El administrador cambia el estado de un pedido desde OrdersScreen. El flujo ejemplifica cómo se combinan políticas RLS, validaciones en el servidor y la UI:

El admin selecciona un pedido y pulsa "Marcar pedido como entregado". La UI cambia a un modo de verificación que le pide ingresar el código del QR manualmente o escanearlo con la cámara.

Al confirmar, OrdersScreen invoca onMarkCompleted(code, qrCode) con ambos códigos.

App.tsx envuelve la llamada en try/catch y delega en markCompleted del controller.

El controller llama a adminCompleteOrder(code, qrCode) del repositorio, envuelto en withRetry.

Supabase ejecuta el RPC admin_complete_order, que verifica en el servidor:

is_admin() (el usuario del JWT debe tener role = 'admin' en profiles).

Que p_qr_code coincida con p_order_code. Sin esa coincidencia, la operación se rechaza aunque el cliente haya validado antes.

Que el pedido esté pagado.

Que no esté cancelado ni completado (idempotencia: si ya estaba completado, devuelve el estado actual sin cambiar nada).

El repositorio propaga la respuesta al controller, que a su vez llama refresh() para recargar la lista completa de pedidos desde Supabase.

La pantalla se re-renderiza con el nuevo estado.

## Medidas de seguridad implementadas
La resiliencia se implementa en la capa de infraestructura y se aplica en los repositorios:

withTimeout garantiza que ninguna llamada de red se quede colgada más de 15 segundos (20 para creación de pedidos).

withRetry reintenta hasta 3 veces con backoff exponencial ante errores de red o timeout, pero no reintenta errores de negocio ni de autenticación, porque reintentar una validación fallida es inútil.

Los creates (producto, categoría) usan attempts: 1 para evitar duplicados. Los updates, deletes y lecturas usan retry completo porque son idempotentes.

La idempotencia de create_order con idempotency_key permite que el checkout use retry completo sin riesgo de duplicar pedidos.

classifyError convierte errores técnicos en mensajes accionables en español para el usuario final.

## Arquitectura de comunicacion actual del proyecto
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
│  useOrdersController, useSalesController                        │
└───────────────────────────┬─────────────────────────────────────┘
                            │ llama funciones
┌───────────────────────────▼─────────────────────────────────────┐
│                    REPOSITORIES (funciones puras)               │
│  listProducts, saveProduct, listOrders, createOrder...          │
└───────────────────────────┬─────────────────────────────────────┘
                            │ usa client + withRetry
┌───────────────────────────▼─────────────────────────────────────┐
│              INFRAESTRUCTURA (supabase/client, async, errors)   │
└───────────────────────────┬─────────────────────────────────────┘
                            │ HTTPS + JWT
┌───────────────────────────▼─────────────────────────────────────┐
│                        SUPABASE                                 │
│  PostgREST + PostgreSQL + Auth + RLS + RPC PL/pgSQL             │
└─────────────────────────────────────────────────────────────────┘

En paralelo:
┌─────────────────────────────┐      ┌─────────────────────────────┐
│    CONTEXT (estado global)  │      │    MODELS (tipos de dominio)│
│  AuthContext, CartContext   │      │  Product, Order, Catalog... │
└─────────────────────────────┘      └─────────────────────────────┘