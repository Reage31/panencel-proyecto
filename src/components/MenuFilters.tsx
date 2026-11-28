import React, { useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Catalog } from '../models/catalogo';
import { Product } from '../models/producto';
import { normalizeForCompare } from '../supabase/localerrors';
import { colors, radius, spacing } from '../theme';

/**
 * Indica si un producto coincide con lo que se escribió en la búsqueda.
 * Busca en nombre, descripción y categorías, sin importar mayúsculas ni
 * acentos ("cafe" encuentra "Café"). Cada palabra debe aparecer.
 */
export function productMatchesSearch(product: Product, query: string): boolean {
  const words = normalizeForCompare(query).split(' ').filter(Boolean);
  if (words.length === 0) return true;
  const text = normalizeForCompare(`${product.name} ${product.description} ${product.category}`);
  return words.every((word) => text.includes(word));
}

interface Props {
  query: string;
  onQueryChange: (value: string) => void;
  catalogs: Catalog[];
  /** Categoría elegida, o null para "Todas". */
  selectedCatalogId: string | null;
  onSelectCatalog: (id: string | null) => void;
  /** Cuántos productos tiene cada categoría (para mostrarlo en la lista). */
  counts: Record<string, number>;
  /** Muestra si la categoría está activa o inactiva (solo admin). */
  showStatus?: boolean;
}

/**
 * Barra de búsqueda y botón "Filtros". El botón abre una ventana con todas
 * las categorías en una lista vertical, para no tener que deslizar de lado
 * cuando hay muchas. Si hay más de 8, la ventana tiene su propio buscador.
 */
export function MenuFilters({
  query,
  onQueryChange,
  catalogs,
  selectedCatalogId,
  onSelectCatalog,
  counts,
  showStatus = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const [catalogQuery, setCatalogQuery] = useState('');

  const selected = catalogs.find((catalog) => catalog.id === selectedCatalogId);

  // Categorías que coinciden con el buscador de la ventana de filtros.
  const listed = useMemo(() => {
    const key = normalizeForCompare(catalogQuery);
    return key ? catalogs.filter((catalog) => normalizeForCompare(catalog.name).includes(key)) : catalogs;
  }, [catalogs, catalogQuery]);

  // Elige una categoría y cierra la ventana.
  const choose = (id: string | null) => {
    onSelectCatalog(id);
    setCatalogQuery('');
    setOpen(false);
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.searchRow}>
        <View style={styles.searchBox}>
          <Text style={styles.searchIcon}>🔍</Text>
          <TextInput
            value={query}
            onChangeText={onQueryChange}
            placeholder="Buscar producto…"
            placeholderTextColor={colors.textMuted}
            autoCorrect={false}
            returnKeyType="search"
            style={styles.searchInput}
            accessibilityLabel="Buscar producto"
          />
          {query ? (
            <Pressable
              onPress={() => onQueryChange('')}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Borrar búsqueda"
            >
              <Text style={styles.clearText}>✕</Text>
            </Pressable>
          ) : null}
        </View>
        <Pressable
          onPress={() => setOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Abrir filtros de categorías"
          style={[styles.filterButton, !!selected && styles.filterButtonActive]}
        >
          <Text style={[styles.filterText, !!selected && styles.filterTextActive]} numberOfLines={1}>
            {selected ? `☰ ${selected.name}` : '☰ Filtros'}
          </Text>
        </Pressable>
      </View>

      {selected ? (
        <Pressable onPress={() => choose(null)} accessibilityRole="button">
          <Text style={styles.activeFilter}>{`Categoría: ${selected.name} · Quitar filtro ✕`}</Text>
        </Pressable>
      ) : null}

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Cerrar filtros">
          <Pressable style={styles.sheet} onPress={() => undefined}>
            <Text style={styles.sheetTitle}>Categorías</Text>
            {catalogs.length > 8 ? (
              <TextInput
                value={catalogQuery}
                onChangeText={setCatalogQuery}
                placeholder="Buscar categoría…"
                placeholderTextColor={colors.textMuted}
                autoCorrect={false}
                style={styles.search}
              />
            ) : null}
            <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">
              <Option
                label="Todas las categorías"
                selected={selectedCatalogId === null}
                onPress={() => choose(null)}
              />
              {listed.map((catalog) => (
                <Option
                  key={catalog.id}
                  label={catalog.name}
                  detail={`${counts[catalog.id] ?? 0} productos${
                    showStatus ? ` · ${catalog.status === 'active' ? 'Activa' : 'Inactiva'}` : ''
                  }`}
                  muted={showStatus && catalog.status === 'inactive'}
                  selected={selectedCatalogId === catalog.id}
                  onPress={() => choose(catalog.id)}
                />
              ))}
              {listed.length === 0 ? (
                <Text style={styles.noResults}>Ninguna categoría coincide.</Text>
              ) : null}
            </ScrollView>
            <Pressable onPress={() => setOpen(false)} accessibilityRole="button" style={styles.close}>
              <Text style={styles.closeText}>Cerrar</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

/** Una fila de la lista de categorías, con palomita si está elegida. */
function Option({
  label,
  detail,
  selected,
  muted = false,
  onPress,
}: {
  label: string;
  detail?: string;
  selected: boolean;
  muted?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[styles.option, selected && styles.optionSelected]}
    >
      <View style={{ flex: 1 }}>
        <Text style={[styles.optionLabel, muted && { color: colors.textMuted }]}>{label}</Text>
        {detail ? <Text style={styles.optionDetail}>{detail}</Text> : null}
      </View>
      {selected ? <Text style={styles.check}>✓</Text> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, gap: spacing.xs },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  search: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: 15,
    color: colors.text,
  },
  searchBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.sm,
  },
  searchIcon: { fontSize: 14 },
  searchInput: { flex: 1, paddingVertical: spacing.sm, fontSize: 15, color: colors.text },
  clearText: { color: colors.textMuted, fontSize: 16, fontWeight: '700' },
  filterButton: {
    maxWidth: 120,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  filterButtonActive: { backgroundColor: colors.dark, borderColor: colors.dark },
  filterText: { color: colors.text, fontWeight: '800' },
  filterTextActive: { color: colors.onDark },
  activeFilter: { color: colors.primaryDark, fontSize: 13, fontWeight: '700' },
  backdrop: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '75%',
    backgroundColor: colors.background,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    padding: spacing.lg,
    gap: spacing.sm,
  },
  sheetTitle: { fontSize: 20, fontWeight: '900', color: colors.text },
  list: { flexGrow: 0 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  optionSelected: { backgroundColor: colors.cream },
  optionLabel: { fontSize: 16, fontWeight: '700', color: colors.text },
  optionDetail: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  check: { fontSize: 18, fontWeight: '900', color: colors.primaryDark },
  noResults: { color: colors.textMuted, textAlign: 'center', padding: spacing.md },
  close: { alignItems: 'center', paddingVertical: spacing.md },
  closeText: { color: colors.primaryDark, fontWeight: '800', fontSize: 16 },
});
