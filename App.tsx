import React, { useCallback, useEffect, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import {
  ActivityIndicator,
  Alert,
  AppState,
  BackHandler,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { CartProvider, useCart } from './src/context/CartContext';
import { Order, PaymentMethod } from './src/models/pedido';
import { useCatalogsController } from './src/controllers/controllercatalogo';
import { useProductsController } from './src/controllers/controllerproducto';
import { useOrdersController } from './src/controllers/controllerorden';
import { useOrderNotifications } from './src/controllers/controllernotificaciones';
import { formatTime } from './src/components/ExpiryCountdown';
import { useSalesController } from './src/controllers/controllerventas';
import { Period } from './src/models/periodo';
import { CatalogInput } from './src/repositories/repositorycatalogos';
import { ProductInput } from './src/repositories/repositoryproductos';
import { ImageChange } from './src/models/producto';
import { AdminNav } from './src/components/AdminNav';
import { CheckoutScreen } from './src/screens/cliente/CheckoutScreen';
import { AdminMenuScreen } from './src/screens/administrador/AdminMenuScreen';
import { ProductFormScreen } from './src/screens/administrador/ProductFormScreen';
import { ProductsScreen } from './src/screens/administrador/ProductsScreen';
import { CatalogFormScreen } from './src/screens/administrador/CatalogFormScreen';
import { CatalogsScreen } from './src/screens/administrador/CatalogsScreen';
import { OrdersScreen } from './src/screens/administrador/OrdersScreen';
import { CartScreen } from './src/screens/cliente/CartScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import { MenuScreen } from './src/screens/cliente/MenuScreen';
import { OrderSuccessScreen } from './src/screens/cliente/OrderSuccessScreen';
import { RegisterScreen } from './src/screens/RegisterScreen';
import { SalesSummaryScreen } from './src/screens/administrador/SalesSummaryScreen';
import { MyOrderScreen } from './src/screens/cliente/MyOrderScreen';
import { PerfilScreen } from './src/screens/PerfilScreen';
import { AdminCatalogScreen } from './src/screens/administrador/AdminCatalogScreen';
import { ConnectionErrorScreen } from './src/screens/ConnectionErrorScreen';
import { colors, spacing } from './src/theme';
import { classifyError } from './src/supabase/servererrors';
import { isNetworkError } from './src/supabase/async';


type Screen =
  | 'login'
  | 'register'
  | 'menu'
  | 'cart'
  | 'checkout'
  | 'success'
  | 'admin-menu'
  | 'sales'
  | 'orders'
  | 'catalogs'
  | 'catalog-form'
  | 'products'
  | 'product-form'
  | 'my-orders'
  | 'profile-edit';

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <CartProvider>
          <AppContent />
        </CartProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}

function AppContent() {
  const {
    user,
    loading: authLoading,
    logout,
    authError,
    hasSession,
    offline,
    refreshProfile,
  } = useAuth();
  const { clear, count, lines, total, setProducts: setCartProducts } = useCart();
  const [screen, setScreen] = useState<Screen>('login');
  const [order, setOrder] = useState<Order | null>(null);
  const [editingCatalogId, setEditingCatalogId] = useState<string | null>(null);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [salesPeriod, setSalesPeriod] = useState<Period>('today');
  // Pedidos que el admin escaneó o tecleó (el más reciente primero). Vive
  // aquí para no perderse al cambiar entre Panel, Pedidos y Menú.
  const [scannedCodes, setScannedCodes] = useState<string[]>([]);
  const isAdmin = user?.role === 'admin';
  const dataEnabled = !authLoading && !!user;

  // ── Controllers ────────────────────────────────────────────────────────
  const {
    data: salesData,
    loading: salesLoading,
    error: salesError,
    refresh: refreshSales,
  } = useSalesController(salesPeriod, dataEnabled && isAdmin);

  const {
    catalogs,
    loading: catalogsLoading,
    error: catalogsError,
    refresh: refreshCatalogs,
    save: saveCatalog,
    remove: removeCatalog,
  } = useCatalogsController(dataEnabled);

  const {
    products,
    loading: productsLoading,
    error: productsError,
    refresh: refreshProducts,
    save: saveProduct,
    remove: removeProduct,
    adjustStock,
    changeImage,
  } = useProductsController(dataEnabled);

    const {
    orders,
    loading: ordersLoading,
    error: ordersError,
    refresh: refreshOrders,
    checkout,
    confirmCashPayment,
    markCompleted,
    extend: extendOrder,
    cancel: cancelOrder,
    settings: orderSettings,
    resetPendingCheckout,
    cachedAt: ordersCachedAt,
    forgetCachedOrders,
  } = useOrdersController(
    dataEnabled,
    // Solo los clientes guardan sus pedidos en el teléfono (para ver el QR sin internet).
    user?.role === 'cliente' ? user.id : null,
  );

  // Invitado que quiso pedir: mensaje para la pantalla de registro y bandera
  // para regresarlo a su carrito cuando tenga cuenta.
  const [registerNotice, setRegisterNotice] = useState<string | null>(null);
  const [resumeCart, setResumeCart] = useState(false);

  const [creatingOrder, setCreatingOrder] = useState(false);
  const catalogLoading = catalogsLoading || productsLoading;
  const catalogError = catalogsError || productsError;

  // Sincroniza productos al carrito (para resolver nombre/precio de líneas)
  useEffect(() => {
    setCartProducts(products);
  }, [products, setCartProducts]);

  // ── Handlers que cruzan catálogo ↔ producto (junction comparte ambas) ──
  const handleRefreshAll = useCallback(() => {
    void refreshCatalogs();
    void refreshProducts();
  }, [refreshCatalogs, refreshProducts]);

  const handleSaveCatalog = useCallback(
    async (data: CatalogInput, id?: string) => {
      await saveCatalog(data, id);
      await refreshProducts();
    },
    [saveCatalog, refreshProducts],
  );

  const handleSaveProduct = useCallback(
    async (data: ProductInput, id?: string): Promise<string> => {
      const savedId = await saveProduct(data, id);
      await refreshCatalogs();
      return savedId;
    },
    [saveProduct, refreshCatalogs],
  );

  const handleDeleteCatalog = useCallback(
    async (id: string) => {
      try {
        await removeCatalog(id);
        await refreshProducts();
      } catch (cause) {
        Alert.alert('No se pudo eliminar el catálogo', classifyError(cause).message);
      }
    },
    [removeCatalog, refreshProducts],
  );

  const handleDeleteProduct = useCallback(
    async (id: string) => {
      try {
        await removeProduct(id);
        await refreshCatalogs();
      } catch (cause) {
        Alert.alert('No se pudo eliminar el producto', classifyError(cause).message);
      }
    },
    [removeProduct, refreshCatalogs],
  );

  // ── Navegación ────────────────────────────────────────────────────────
  const openCatalogForm = (id: string | null = null) => {
    setEditingCatalogId(id);
    setScreen('catalog-form');
  };

  const openProductForm = (id: string | null = null) => {
    setEditingProductId(id);
    setScreen('product-form');
  };

  const handleLogout = async () => {
    try {
      // Los pedidos guardados en el teléfono son de este usuario: se borran.
      await forgetCachedOrders();
      await logout();
      clear();
      setScreen('login');
      setOrder(null);
      setScannedCodes([]);
    } catch (cause) {
      Alert.alert('No se pudo cerrar sesión', classifyError(cause).message);
    }
  };

  // ── Recarga al volver a la app ────────────────────────────────────────
  // Si la app estuvo en segundo plano (o sin señal) y el usuario regresa,
  // se recargan catálogo, productos y pedidos para no mostrar datos viejos.
  useEffect(() => {
    if (!dataEnabled) return;
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener('change', (next) => {
      if (previous !== 'active' && next === 'active') {
        handleRefreshAll();
        void refreshOrders();
      }
      previous = next;
    });
    return () => subscription.remove();
  }, [dataEnabled, handleRefreshAll, refreshOrders]);

  // ── Recarga de pedidos al entrar a sus pantallas ──────────────────────
  // Antes la lista solo se cargaba al iniciar sesión, y los pedidos nuevos
  // no aparecían. Ahora se recarga cada vez que se abre Pedidos o Mis pedidos.
  useEffect(() => {
    if (dataEnabled && (screen === 'orders' || screen === 'my-orders')) {
      void refreshOrders();
    }
  }, [dataEnabled, screen, refreshOrders]);

  // ── Pantalla inicial tras iniciar sesión ──────────────────────────────
  // Al iniciar sesión, `screen` seguía en 'login' aunque se mostrara el panel
  // del admin, y por eso la barra superior (AdminNav) no aparecía en la
  // pantalla de inicio. Aquí se lleva a la pantalla de inicio real.
  useEffect(() => {
    if (!authLoading && user && (screen === 'login' || screen === 'register')) {
      // Si venía de modo invitado con productos, vuelve directo a su carrito.
      setScreen(isAdmin ? 'admin-menu' : resumeCart && count > 0 ? 'cart' : 'menu');
      setResumeCart(false);
      setRegisterNotice(null);
    }
  }, [authLoading, user, isAdmin, screen, resumeCart, count]);

  // ── Invitado que quiere pedir ─────────────────────────────────────────
  // Los invitados no pueden hacer pedidos: en lugar de un error, se le lleva
  // a "Crear cuenta". El carrito se conserva (no se borra al salir del modo
  // invitado) y, al tener cuenta, regresa a él.
  const sendGuestToRegister = useCallback(async () => {
    await logout();
    setRegisterNotice('Crea tu cuenta para terminar tu pedido. Tu carrito se guardó.');
    setResumeCart(true);
    setScreen('register');
  }, [logout]);

  // ── Back físico (Android) ── se queda aquí por decisión de diseño ─────
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!user && screen === 'register') {
        setScreen('login');
        return true;
      }
     if (user && screen === 'checkout') {
        resetPendingCheckout();
        setScreen('cart');
        return true;
      }
      if (user && screen === 'cart') {
        setScreen('menu');
        return true;
      }
      if (user && screen === 'success') {
        setOrder(null);
        setScreen('menu');
        return true;
      }
      if (user && (screen === 'my-orders' || screen === 'profile-edit')) {
        setScreen('menu');
        return true;
      }
      if (isAdmin && screen === 'menu') {
        setScreen('admin-menu');
        return true;
      }
      if (isAdmin && screen === 'product-form') {
        setScreen('products');
        return true;
      }
      if (isAdmin && screen === 'catalog-form') {
        setScreen('catalogs');
        return true;
      }
      if (
        isAdmin &&
        (screen === 'products' ||
          screen === 'catalogs' ||
          screen === 'sales' ||
          screen === 'orders')
      ) {
        setScreen('admin-menu');
        return true;
      }
      return false;
    });

    return () => subscription.remove();
  }, [user, isAdmin, screen, resetPendingCheckout]);

  // ── Extender / cancelar pedidos ───────────────────────────────────────
  // Cliente: extiende un pedido con tarjeta expirado. Avisa la nueva hora.
  const handleExtendOrder = useCallback(
    async (code: string) => {
      try {
        const state = await extendOrder(code);
        Alert.alert(
          'Apartado extendido',
          state.expiresAt
            ? `Tu pedido ${code} ahora vence a las ${formatTime(state.expiresAt)}.`
            : `Tu pedido ${code} se extendió.`,
        );
        return true;
      } catch (cause) {
        Alert.alert('No se pudo extender', classifyError(cause).message);
        void refreshOrders();
        return false;
      }
    },
    [extendOrder, refreshOrders],
  );

  // Cliente o admin: cancela un pedido. El servidor devuelve existencias,
  // por eso también se recargan los productos.
  const handleCancelOrder = useCallback(
    async (code: string) => {
      try {
        const state = await cancelOrder(code);
        void refreshProducts();
        void refreshOrders();
        if (!isAdmin) {
          Alert.alert(
            'Pedido cancelado',
            state.paymentStatus === 'refunded'
              ? `Cancelamos ${code} y te devolvimos tu dinero (simulado).`
              : `Cancelamos ${code}.`,
          );
        }
        return true;
      } catch (cause) {
        Alert.alert('No se pudo cancelar', classifyError(cause).message);
        void refreshOrders();
        return false;
      }
    },
    [cancelOrder, refreshOrders, refreshProducts, isAdmin],
  );

  // Notificaciones locales de expiración (solo clientes con cuenta).
  const notificationPermission = useOrderNotifications({
    enabled: dataEnabled && user?.role === 'cliente',
    orders,
    settings: orderSettings,
    onExtend: (code) => {
      setScreen('my-orders');
      void handleExtendOrder(code);
    },
    onCancel: (code) => {
      setScreen('my-orders');
      void handleCancelOrder(code);
    },
    onOpen: () => setScreen('my-orders'),
    // Con la app abierta: aviso para extender o cancelar en cuanto expira.
    onDecisionNeeded: (expired) => {
      const left = orderSettings.maxExtensions - expired.extensionsUsed;
      Alert.alert(
        'Tu apartado expiró',
        `Pedido ${expired.code}. Puedes extenderlo ${orderSettings.extensionSeconds} segundos más (te quedan ${left} de ${orderSettings.maxExtensions}) o cancelarlo.\n\nSi no respondes en ${orderSettings.decisionSeconds} segundos, se cancelará y se te devolverá el dinero (simulado).`,
        [
          { text: 'Después', style: 'cancel', onPress: () => setScreen('my-orders') },
          {
            text: 'Cancelar pedido',
            style: 'destructive',
            onPress: () => {
              setScreen('my-orders');
              void handleCancelOrder(expired.code);
            },
          },
          {
            text: `Extender ${orderSettings.extensionSeconds} s`,
            onPress: () => void handleExtendOrder(expired.code),
          },
        ],
      );
    },
  });

  // ── Checkout ──────────────────────────────────────────────────────────
  const handleConfirmOrder = async (method: PaymentMethod) => {
    if (creatingOrder) return;
    // Por si un invitado llegó hasta aquí: a "Crear cuenta" en lugar del error.
    if (user?.role === 'invitado') {
      void sendGuestToRegister();
      return;
    }
    setCreatingOrder(true);
    try {
      const newOrder = await checkout(method, { lines, total, count });
      setOrder(newOrder);
      clear();
      setScreen('success');
      // Las existencias bajaron: se recargan para el menú.
      void refreshProducts();
    } catch (cause) {
      // Si no alcanzaron las existencias, se recargan para ajustar el carrito.
      if (!isNetworkError(cause)) void refreshProducts();
      // Si fue un corte de red, se aclara que reintentar es seguro: el carrito
      // sigue guardado y la clave del pedido evita duplicados.
      const message = isNetworkError(cause)
        ? `${classifyError(cause).message}\n\nTu carrito sigue guardado. Puedes volver a intentarlo sin riesgo de pedidos duplicados; revisa "Mis pedidos" cuando vuelva la señal.`
        : classifyError(cause).message;
      Alert.alert('No se pudo crear el pedido', message);
    } finally {
      setCreatingOrder(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────
  let content: React.ReactNode;

  if (authLoading) {
    content = (
      <View style={styles.loading}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={styles.loadingText}>Cargando sesión…</Text>
      </View>
    );
  } else if (!user && hasSession && offline) {
    // Hay sesión guardada pero no internet: no se manda al login.
    content = (
      <ConnectionErrorScreen
        message={authError}
        retrying={authLoading}
        onRetry={() => void refreshProfile()}
        onLogout={handleLogout}
      />
    );
  } else if (!user) {
    content =
      screen === 'register' ? (
        <RegisterScreen
          notice={registerNotice}
          onGoLogin={() => {
            setRegisterNotice(null);
            setScreen('login');
          }}
        />
      ) : (
        <LoginScreen onGoRegister={() => setScreen('register')} />
      );
  } else if (
    isAdmin &&
    (screen === 'login' || screen === 'register' || screen === 'admin-menu')
  ) {
    content = (
      <AdminMenuScreen
        onOpenSales={() => setScreen('sales')}
        onOpenProducts={() => setScreen('products')}
        onOpenCategories={() => setScreen('catalogs')}
        onOpenProfile={() => setScreen('profile-edit')}
        onLogout={handleLogout}
      />
    );
  } else if (isAdmin && screen === 'sales') {
    content = (
      <SalesSummaryScreen
        data={salesData}
        loading={salesLoading}
        error={salesError}
        period={salesPeriod}
        onPeriodChange={setSalesPeriod}
        onRetry={refreshSales}
        onBackToPanel={() => setScreen('admin-menu')}
      />
    );
  } else if (isAdmin && screen === 'products') {
    content = (
      <ProductsScreen
        products={products}
        loading={catalogLoading}
        error={catalogError}
        onRefresh={handleRefreshAll}
        onCreate={() => openProductForm()}
        onEdit={(id) => openProductForm(id)}
        onDelete={handleDeleteProduct}
        onBack={() => setScreen('admin-menu')}
      />
    );
  } else if (isAdmin && screen === 'product-form') {
    const editingProduct = products.find((p) => p.id === editingProductId);
    content = (
      <ProductFormScreen
        key={editingProduct?.id ?? 'new-product'}
        product={editingProduct}
        catalogs={catalogs}
        existingNames={products
          .filter((p) => p.id !== editingProduct?.id)
          .map((p) => p.name)}
        onSave={async (values: ProductInput, image: ImageChange) => {
          let savedId: string;
          try {
            savedId = await handleSaveProduct(values, editingProduct?.id);
          } catch (cause) {
            Alert.alert('No se pudo guardar el producto', classifyError(cause).message);
            return;
          }
          // La foto va después de guardar, porque un producto nuevo necesita su id.
          if (image.kind !== 'keep') {
            try {
              await changeImage(savedId, image.kind === 'new' ? image.image : null);
            } catch (cause) {
              Alert.alert(
                'El producto se guardó, pero la foto no',
                `${classifyError(cause).message}\n\nPuedes intentar de nuevo editando el producto.`,
              );
            }
          }
          setScreen('products');
        }}
        onAdjustStock={async (productId, delta) => {
          try {
            return await adjustStock(productId, delta);
          } catch (cause) {
            Alert.alert('No se pudieron cambiar las existencias', classifyError(cause).message);
            void refreshProducts();
            return null;
          }
        }}
        onCancel={() => setScreen('products')}
      />
    );
  } else if (isAdmin && screen === 'catalogs') {
    content = (
      <CatalogsScreen
        catalogs={catalogs}
        products={products}
        loading={catalogLoading}
        error={catalogError}
        onRefresh={handleRefreshAll}
        onCreate={() => openCatalogForm()}
        onEdit={(id) => openCatalogForm(id)}
        onDelete={handleDeleteCatalog}
      />
    );
  } else if (isAdmin && screen === 'catalog-form') {
    const editingCatalog = catalogs.find(
      (catalog) => catalog.id === editingCatalogId,
    );
    content = (
      <CatalogFormScreen
        key={editingCatalog?.id ?? 'new-catalog'}
        catalog={editingCatalog}
        products={products}
        existingNames={catalogs
          .filter((c) => c.id !== editingCatalog?.id)
          .map((c) => c.name)}
        onSave={async (data: CatalogInput) => {
          try {
            await handleSaveCatalog(data, editingCatalog?.id);
            setScreen('catalogs');
          } catch (cause) {
            Alert.alert('No se pudo guardar el catálogo', classifyError(cause).message);
          }
        }}
        onCancel={() => setScreen('catalogs')}
      />
    );
  } else if (isAdmin && screen === 'orders') {
    content = (
      <OrdersScreen
        orders={orders}
        loading={ordersLoading}
        error={ordersError}
        onRefresh={refreshOrders}
        onConfirmCashPayment={async (code) => {
          try {
            await confirmCashPayment(code);
            return true;
          } catch (cause) {
            Alert.alert('No se pudo confirmar el pago', classifyError(cause).message);
            return false;
          }
        }}
        onMarkCompleted={async (code, qrCode, acceptExpired) => {
          try {
            await markCompleted(code, qrCode, acceptExpired);
            if (acceptExpired) void refreshProducts();
            return true;
          } catch (cause) {
            Alert.alert('No se pudo completar el pedido', classifyError(cause).message);
            void refreshOrders();
            return false;
          }
        }}
        onCancelOrder={handleCancelOrder}
        scannedCodes={scannedCodes}
        onScanned={(code) =>
          // Lo pone al principio sin repetirlo; guarda como máximo 20.
          setScannedCodes((current) => [code, ...current.filter((c) => c !== code)].slice(0, 20))
        }
      />
    );
  } else if (isAdmin && screen === 'menu') {
    content = (
      <AdminCatalogScreen
        catalogs={catalogs}
        products={products}
        loading={catalogLoading}
        error={catalogError}
        onRefresh={handleRefreshAll}
        onOpenProfile={() => setScreen('profile-edit')}
      />
    );
  } else if (screen === 'cart') {
    content = (
      <CartScreen
        onBack={() => setScreen('menu')}
        onContinue={() =>
          user?.role === 'invitado' ? void sendGuestToRegister() : setScreen('checkout')
        }
      />
    );
  } else if (screen === 'checkout') {
    content = (
      <CheckoutScreen
        onBack={() => {
          resetPendingCheckout();
          setScreen('cart');
        }}
        onConfirm={handleConfirmOrder}
        loading={creatingOrder}
      />
    );
  } else if (screen === 'success' && order) {
    content = (
      <OrderSuccessScreen
        order={order}
        onNewOrder={() => {
          setOrder(null);
          setScreen('menu');
        }}
      />
    );
  } else if (screen === 'my-orders') {
    content = (
      <MyOrderScreen
        orders={orders}
        loading={ordersLoading}
        error={ordersError}
        onRefresh={refreshOrders}
        onBack={() => setScreen('menu')}
        settings={orderSettings}
        onExtend={handleExtendOrder}
        onCancel={handleCancelOrder}
        notificationsBlocked={notificationPermission === 'denied'}
        cachedAt={ordersCachedAt}
      />
    );
  } else if (screen === 'profile-edit') {
    content = (
      <PerfilScreen onBack={() => setScreen('menu')} />
    );
  } else {
    content = (
      <MenuScreen
        catalogs={catalogs}
        products={products}
        loading={catalogLoading}
        error={catalogError}
        onRefresh={handleRefreshAll}
        onContinue={() => setScreen('cart')}
        onLogout={handleLogout}
        onOpenMyOrders={() => setScreen('my-orders')}
        onOpenProfile={() => setScreen('profile-edit')}
      />
    );
  }

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="dark" />
      {isAdmin && screen !== 'login' && screen !== 'register' && (
        <AdminNav
          panelActive={
            screen === 'admin-menu' ||
            screen === 'sales' ||
            screen === 'products' ||
            screen === 'product-form' ||
            screen === 'catalogs' ||
            screen === 'catalog-form'
          }
          ordersActive={screen === 'orders'}
          menuActive={
            screen === 'menu' ||
            screen === 'cart' ||
            screen === 'checkout' ||
            screen === 'success'
          }
          onOpenPanel={() => setScreen('admin-menu')}
          onOpenOrders={() => setScreen('orders')}
          onOpenMenu={() => setScreen('menu')}
          onLogout={handleLogout}
        />
      )}
      {content}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
  loadingText: { color: colors.muted },
});