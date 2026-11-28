import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppButton } from '../../components/AppButton';
import { ProductImage } from '../../components/ProductImage';
import { MenuFilters, productMatchesSearch } from '../../components/MenuFilters';
import { CartAdjustmentNotice } from '../../components/CartAdjustmentNotice';
import { QuantityEditor } from '../../components/QuantityEditor';
import { useAuth } from '../../context/AuthContext';
import { maxQtyFor, useCart } from '../../context/CartContext';
import { Catalog } from '../../models/catalogo';
import { Product } from '../../models/producto';
import { colors, radius, spacing } from '../../theme';

interface Props {
  catalogs: Catalog[];
  products: Product[];
  loading: boolean;
  error: string;
  onRefresh: () => void;
  onContinue: () => void;
  onLogout: () => void;
  onOpenMyOrders: () => void;
  onOpenProfile: () => void;
}

export function MenuScreen({
  catalogs,
  products,
  loading,
  error,
  onRefresh,
  onContinue,
  onLogout,
  onOpenMyOrders,
  onOpenProfile,
}: Props) {
  const { user } = useAuth();
  const [catalogId, setCatalogId] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const { cart, total, count, add, setQty, remove, adjustments, dismissAdjustments } = useCart();
  // Producto cuya cantidad se está escribiendo a mano (null = ventana cerrada).
  const [editing, setEditing] = useState<Product | null>(null);

  // Cuántos productos tiene cada categoría (se muestra en la lista de filtros).
  const counts = useMemo(() => {
    const result: Record<string, number> = {};
    for (const product of products) {
      for (const id of product.catalogIds ?? []) result[id] = (result[id] ?? 0) + 1;
    }
    return result;
  }, [products]);

  const activeCatalogIds = useMemo(
    () => new Set(catalogs.filter((catalog) => catalog.status === 'active').map((c) => c.id)),
    [catalogs],
  );

  const visibleProducts = useMemo(
    () =>
      products.filter((product) => {
        const productCatalogIds = product.catalogIds ?? [];
        if (catalogId) {
          return (
            activeCatalogIds.has(catalogId) &&
            productCatalogIds.includes(catalogId)
          );
        }
        return productCatalogIds.some((id) => activeCatalogIds.has(id));
      })
      // Además de la categoría, filtra por lo escrito en la búsqueda.
      .filter((product) => productMatchesSearch(product, query)),
    [activeCatalogIds, catalogId, products, query],
  );

  const renderItem = ({ item }: { item: Product }) => {
    const qty = cart[item.id] ?? 0;
    // Límite de piezas: existencias disponibles (y máximo 99 por pedido).
    const limit = maxQtyFor(item);
    const soldOut = item.stock <= 0;
    return (
      <View style={[styles.card, (!item.available || soldOut) && { opacity: 0.5 }]}>
        <ProductImage imageUrl={item.imageUrl} emoji={item.emoji} size={56} />
        <View style={{ flex: 1 }}>
          <Text style={styles.name}>{item.name}</Text>
          <Text style={styles.category}>{item.category}</Text>
          {item.description ? (
            <Text style={styles.description} numberOfLines={3}>
              {item.description}
            </Text>
          ) : null}
          <Text style={styles.price}>${item.price.toFixed(2)}</Text>
          {item.available && !soldOut && item.stock <= 5 ? (
            <Text style={styles.lowStock}>
              {item.stock === 1 ? 'Queda 1' : `Quedan ${item.stock}`}
            </Text>
          ) : null}
        </View>
        {item.available && !soldOut ? (
          <View style={styles.qtyRow}>
            {qty > 0 && (
              <>
                <Pressable style={styles.qtyBtn} onPress={() => remove(item)}>
                  <Text style={styles.qtyBtnText}>−</Text>
                </Pressable>
                {/* Tocar el número abre la ventana para escribir la cantidad. */}
                <Pressable
                  onPress={() => setEditing(item)}
                  hitSlop={6}
                  accessibilityRole="button"
                  accessibilityLabel={`${qty} piezas de ${item.name}. Toca para escribir la cantidad`}
                  style={styles.qtyTouch}
                >
                  <Text style={styles.qty}>{qty}</Text>
                </Pressable>
              </>
            )}
            <Pressable
              style={[styles.qtyBtn, qty >= limit && { opacity: 0.4 }]}
              onPress={() => add(item)}
              // Mantener presionado "+" también abre la ventana de cantidad.
              onLongPress={() => setEditing(item)}
              disabled={qty >= limit}
              accessibilityLabel={
                qty >= limit ? `No hay más existencias de ${item.name}` : `Agregar ${item.name}`
              }
            >
              <Text style={styles.qtyBtnText}>+</Text>
            </Pressable>
          </View>
        ) : (
          <Text style={styles.soldOut}>Agotado</Text>
        )}
      </View>
    );
  };

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.hello}>Hola, {user?.name}</Text>
          <Text style={styles.role}>
            {user?.role === 'admin'
              ? 'Administrador'
              : user?.role === 'cliente'
              ? 'Cliente'
              : 'Modo invitado'}
          </Text>
        </View>
        <Pressable
          onPress={onOpenMyOrders}
          hitSlop={8}
          style={styles.headerBtn}
          accessibilityRole="button"
        >
          <Text style={styles.headerBtnText}>Pedidos</Text>
        </Pressable>
        <Pressable
          onPress={onOpenProfile}
          hitSlop={8}
          style={styles.headerBtn}
          accessibilityRole="button"
        >
          <Text style={styles.headerBtnText}>Perfil</Text>
        </Pressable>
        <Pressable onPress={onLogout} hitSlop={8}>
          <Text style={styles.logout}>Salir</Text>
        </Pressable>
      </View>

      <MenuFilters
        query={query}
        onQueryChange={setQuery}
        catalogs={catalogs}
        selectedCatalogId={catalogId}
        onSelectCatalog={setCatalogId}
        counts={counts}
      />

      {adjustments.length > 0 ? (
        <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.sm }}>
          <CartAdjustmentNotice adjustments={adjustments} onDismiss={dismissAdjustments} />
        </View>
      ) : null}

      {error ? (
        <View style={styles.message}>
          <Text style={styles.errorText}>{error}</Text>
          <AppButton title="Reintentar" variant="link" onPress={onRefresh} />
        </View>
      ) : null}
      {catalogId && !activeCatalogIds.has(catalogId) ? (
        <Text style={styles.inactiveMessage}>
          Este catálogo está inactivo y sus productos no se pueden pedir.
        </Text>
      ) : null}
      {loading ? <Text style={styles.empty}>Cargando catálogos…</Text> : null}
      {!loading && !error && catalogs.length === 0 ? (
        <Text style={styles.empty}>Aún no hay catálogos disponibles.</Text>
      ) : null}

      <FlatList
        data={visibleProducts}
        keyExtractor={(p) => p.id}
        renderItem={renderItem}
        contentContainerStyle={{ padding: spacing.md, gap: spacing.sm }}
        ListEmptyComponent={
          !loading && catalogs.length > 0 && !error ? (
            <Text style={styles.empty}>
              {query.trim()
                ? `No encontramos productos que coincidan con “${query.trim()}”.`
                : catalogId && !activeCatalogIds.has(catalogId)
                  ? 'No hay productos disponibles en este catálogo.'
                  : 'No hay productos en los catálogos activos.'}
            </Text>
          ) : undefined
        }
      />

      {count > 0 && (
        <View style={styles.footer}>
          <View>
            <Text style={styles.footerCount}>{count} artículo(s)</Text>
            <Text style={styles.footerTotal}>Total: ${total.toFixed(2)}</Text>
          </View>
          <View style={{ width: 150 }}>
            <AppButton title="Continuar" onPress={onContinue} />
          </View>
        </View>
      )}
      <QuantityEditor
        key={editing?.id ?? 'cerrado'}
        productName={editing?.name ?? null}
        current={editing ? cart[editing.id] ?? 0 : 0}
        max={editing ? maxQtyFor(editing) : 0}
        onSave={(value) => {
          if (editing) setQty(editing, value);
          setEditing(null);
        }}
        onClose={() => setEditing(null)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    backgroundColor: colors.primary,
    gap: spacing.xs,
  },
  hello: { color: '#FFF', fontSize: 18, fontWeight: '700' },
  role: { color: '#F6E9D8' },
  headerBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#FFFFFF33',
  },
  headerBtnText: { color: '#FFF', fontWeight: '700', fontSize: 12 },
  logout: { color: '#FFF', fontWeight: '700' },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    backgroundColor: colors.card,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  emoji: { fontSize: 36 },
  name: { fontSize: 16, fontWeight: '700', color: colors.text },
  category: { color: colors.muted, fontSize: 12 },
  price: { color: colors.primaryDark, fontWeight: '700', marginTop: 2 },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  qtyBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyBtnText: { color: '#FFF', fontSize: 20, lineHeight: 22, fontWeight: '700' },
  qty: { fontWeight: '700', color: colors.text, minWidth: 16, textAlign: 'center' },
  soldOut: { color: colors.danger, fontWeight: '700' },
  message: {
    marginHorizontal: spacing.md,
    padding: spacing.md,
    backgroundColor: '#FDECEA',
    borderRadius: radius.md,
  },
  description: { color: colors.textMuted, fontSize: 13, lineHeight: 18, marginTop: 2 },
  qtyTouch: {
    minWidth: 32,
    paddingVertical: 2,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
    alignItems: 'center',
  },
  lowStock: { color: colors.danger, fontSize: 12, fontWeight: '700', marginTop: 2 },
  errorText: { color: colors.danger, fontWeight: '600' },
  inactiveMessage: {
    marginHorizontal: spacing.md,
    color: colors.danger,
    fontWeight: '700',
  },
  empty: {
    padding: spacing.lg,
    textAlign: 'center',
    color: colors.muted,
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.md,
    backgroundColor: colors.card,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  footerCount: { color: colors.muted },
  footerTotal: { fontSize: 18, fontWeight: '800', color: colors.text },
});
