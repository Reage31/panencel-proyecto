import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { AppButton } from '../../components/AppButton';
import { Catalog } from '../../models/catalogo';
import { Product } from '../../models/producto';
import { colors, radius, spacing } from '../../theme';

interface Props {
  catalogs: Catalog[];
  products: Product[];
  loading: boolean;
  error: string;
  onRefresh: () => void;
  onOpenProfile: () => void;
}

export function AdminCatalogScreen({
  catalogs,
  products,
  loading,
  error,
  onRefresh,
  onOpenProfile,
}: Props) {
  const [catalogId, setCatalogId] = useState<string | null>(null);

  const activeCatalogIds = useMemo(
    () => new Set(catalogs.filter((c) => c.status === 'active').map((c) => c.id)),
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
      }),
    [activeCatalogIds, catalogId, products],
  );

  const renderItem = ({ item }: { item: Product }) => (
    <View style={[styles.card, !item.available && styles.cardUnavailable]}>
      <Text style={styles.emoji}>{item.emoji || '🍞'}</Text>
      <View style={{ flex: 1 }}>
        <View style={styles.nameRow}>
          <Text style={styles.name}>{item.name}</Text>
          <Text
            style={[
              styles.statusTag,
              item.available ? styles.statusAvailable : styles.statusUnavailable,
            ]}
          >
            {item.available ? 'DISPONIBLE' : 'NO DISPONIBLE'}
          </Text>
        </View>
        <Text style={styles.category}>{item.category || 'Sin categoría'}</Text>
        {/* Descripción y existencias (se actualizan en tiempo real). */}
        <View style={styles.detailRow}>
          <Text style={styles.description} numberOfLines={2}>
            {item.description || 'Sin descripción'}
          </Text>
          <Text
            style={[
              styles.stock,
              item.stock === 0 ? styles.stockOut : item.stock <= 5 ? styles.stockLow : null,
            ]}
          >
            {item.stock === 0 ? 'Agotado' : `${item.stock} ${item.stock === 1 ? 'pieza' : 'piezas'}`}
          </Text>
        </View>
        <Text style={styles.price}>${item.price.toFixed(2)}</Text>
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Catálogo</Text>
          <Text style={styles.subtitle}>
            Vista previa de lo que ven tus clientes · existencias en tiempo real
          </Text>
        </View>
        <Pressable
          onPress={onOpenProfile}
          hitSlop={8}
          style={styles.headerBtn}
          accessibilityRole="button"
        >
          <Text style={styles.headerBtnText}>Mi perfil</Text>
        </Pressable>
      </View>

      <View style={styles.banner}>
        <Text style={styles.bannerText}>
          Como administrador puedes revisar el catálogo, pero no agregar
          productos al carrito. Para crear un pedido, usa una cuenta de cliente.
        </Text>
      </View>

      <View>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
        >
          <Pressable
            key="all-catalogs"
            onPress={() => setCatalogId(null)}
            style={[styles.chip, catalogId === null && styles.chipActive]}
          >
            <Text
              style={[styles.chipText, catalogId === null && { color: '#FFF' }]}
            >
              Todos
            </Text>
          </Pressable>
          {catalogs.map((catalog) => {
            const selected = catalogId === catalog.id;
            return (
              <Pressable
                key={catalog.id}
                onPress={() => setCatalogId(catalog.id)}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                style={[
                  styles.chip,
                  selected && styles.chipActive,
                  catalog.status === 'inactive' && styles.inactiveChip,
                ]}
              >
                <Text style={[styles.chipText, selected && { color: '#FFF' }]}>
                  {catalog.name} · {catalog.status === 'active' ? 'Activo' : 'Inactivo'}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {error ? (
        <View style={styles.message}>
          <Text style={styles.errorText}>{error}</Text>
          <AppButton title="Reintentar" variant="link" onPress={onRefresh} />
        </View>
      ) : null}
      {catalogId && !activeCatalogIds.has(catalogId) ? (
        <Text style={styles.inactiveMessage}>
          Este catálogo está inactivo y sus productos no son visibles al cliente.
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
              {catalogId && !activeCatalogIds.has(catalogId)
                ? 'No hay productos en este catálogo.'
                : 'No hay productos en los catálogos activos.'}
            </Text>
          ) : undefined
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  detailRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, marginTop: 4 },
  description: { flex: 1, color: colors.textMuted, fontSize: 13 },
  stock: { fontSize: 13, fontWeight: '800', color: colors.text },
  stockLow: { color: colors.primaryDark },
  stockOut: { color: colors.danger },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    backgroundColor: colors.primary,
    gap: spacing.xs,
  },
  title: { color: '#FFF', fontSize: 18, fontWeight: '700' },
  subtitle: { color: '#F6E9D8', fontSize: 12 },
  headerBtn: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#FFFFFF33',
  },
  headerBtnText: { color: '#FFF', fontWeight: '700', fontSize: 12 },
  banner: {
    backgroundColor: colors.surfaceMuted,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  bannerText: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
  chips: { padding: spacing.md, gap: spacing.sm },
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.primary,
    backgroundColor: colors.card,
  },
  chipActive: { backgroundColor: colors.primary },
  inactiveChip: { borderColor: colors.danger },
  chipText: { color: colors.primary, fontWeight: '600' },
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
  cardUnavailable: { opacity: 0.55 },
  emoji: { fontSize: 36 },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  name: { fontSize: 16, fontWeight: '700', color: colors.text, flex: 1 },
  category: { color: colors.muted, fontSize: 12, marginTop: 2 },
  price: { color: colors.primaryDark, fontWeight: '700', marginTop: 2 },
  statusTag: {
    fontSize: 10,
    fontWeight: '900',
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  statusAvailable: { color: '#1B5E20', backgroundColor: '#E8F5E9' },
  statusUnavailable: { color: '#B71C1C', backgroundColor: '#FDECEA' },
  message: {
    marginHorizontal: spacing.md,
    padding: spacing.md,
    backgroundColor: '#FDECEA',
    borderRadius: radius.md,
  },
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
});