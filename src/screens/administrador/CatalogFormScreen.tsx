import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ScreenContainer } from '../../components/ScreenContainer';
import { colors, fontSize, radius, spacing } from '../../theme';
import { Catalog, CatalogStatus } from '../../models/catalogo';
import { CatalogInput } from '../../repositories/repositorycatalogos';
import { Product } from '../../models/producto';
import { FieldError } from '../../components/AppInput';
import {
  FieldErrors,
  LIMITS,
  isValid,
  validateDescription,
  validateItemName,
} from '../../supabase/localerrors';

type CatalogField = 'name' | 'description';

interface Props {
  /** Si se pasa, el formulario edita ese catálogo; si no, crea uno nuevo. */
  catalog?: Catalog;
  products: Product[];
  /** Nombres de las otras categorías: el nombre no se puede repetir. */
  existingNames: string[];
  onSave: (data: CatalogInput) => Promise<void>;
  onCancel: () => void;
}

const STATUSES: { key: CatalogStatus; label: string }[] = [
  { key: 'active', label: 'Activo' },
  { key: 'inactive', label: 'Inactivo' },
];

export function CatalogFormScreen({ catalog, products, existingNames, onSave, onCancel }: Props) {
  const [name, setName] = useState(catalog?.name ?? '');
  const [description, setDescription] = useState(catalog?.description ?? '');
  const [status, setStatus] = useState<CatalogStatus>(catalog?.status ?? 'active');
  const [productIds, setProductIds] = useState<string[]>(catalog?.productIds ?? []);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<FieldErrors<CatalogField>>({});

  // Al escribir en un campo se borra su error.
  const edit = (field: CatalogField, setter: (value: string) => void) => (value: string) => {
    setter(value);
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: '' }));
  };

  const toggleProduct = (id: string) =>
    setProductIds((prev) =>
      prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id],
    );

  // Revisa nombre (obligatorio y sin repetirse) y descripción antes de guardar.
  const handleSave = async () => {
    const nextErrors: FieldErrors<CatalogField> = {
      name: validateItemName(name, existingNames, 'categoría'),
      description: validateDescription(description),
    };
    setErrors(nextErrors);
    if (!isValid(nextErrors)) return;

    setSaving(true);
    try {
      await onSave({ name: name.trim(), description: description.trim(), status, productIds });
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScreenContainer
      title={catalog ? 'Editar categoría' : 'Crear categoría'}
      subtitle="Usa este formulario para añadir una categoría o modificar una existente."
    >
      <Field label="Nombre del catálogo">
        <TextInput
          value={name}
          onChangeText={edit('name', setName)}
          placeholder="Pan dulce"
          placeholderTextColor={colors.textMuted}
          maxLength={LIMITS.catalogName}
          style={[styles.input, !!errors.name && styles.inputError]}
        />
        <FieldError message={errors.name} />
      </Field>

      <Field label="Descripción">
        <TextInput
          value={description}
          onChangeText={edit('description', setDescription)}
          placeholder="Panes dulces y repostería de la casa"
          placeholderTextColor={colors.textMuted}
          maxLength={LIMITS.description}
          multiline
          style={[styles.input, styles.multiline, !!errors.description && styles.inputError]}
        />
        <FieldError message={errors.description} />
      </Field>

      <Field label="Estado">
        <View style={styles.chips}>
          {STATUSES.map(({ key, label }) => (
            <Chip
              key={key}
              label={label}
              selected={status === key}
              onPress={() => setStatus(key)}
            />
          ))}
        </View>
      </Field>

      <Field label="Productos asignados">
        {products.length === 0 ? (
          <Text style={styles.footnote}>
            Aún no hay productos. Puedes guardar la categoría y asignarlos después.
          </Text>
        ) : null}
        <View style={styles.chips}>
          {products.map((p) => (
            <Chip
              key={p.id}
              label={p.name}
              selected={productIds.includes(p.id)}
              onPress={() => toggleProduct(p.id)}
            />
          ))}
        </View>
      </Field>

      {!isValid(errors) ? (
        <Text style={styles.formError}>Revisa los campos marcados en rojo.</Text>
      ) : null}

      <View style={styles.saveWrap}>
        <PrimaryButton
          label={saving ? 'Guardando…' : 'Guardar categoría'}
          onPress={handleSave}
          disabled={saving}
        />
      </View>

      <Pressable onPress={onCancel} accessibilityRole="button" disabled={saving}>
        <Text style={styles.cancel}>Cancelar y volver a categorías</Text>
      </Pressable>

      <Text style={styles.footnote}>
        El administrador define libremente el nombre y los productos de cada
        categoría.
      </Text>
    </ScreenContainer>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      style={[styles.chip, selected && styles.chipActive]}
    >
      <Text style={[styles.chipText, selected && styles.chipTextActive]}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  field: { marginBottom: spacing.lg },
  label: {
    marginBottom: spacing.sm,
    fontSize: fontSize.md,
    fontWeight: '800',
    color: colors.text,
  },
  input: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    fontSize: fontSize.md,
    color: colors.text,
  },
  multiline: { minHeight: 72, textAlignVertical: 'top' },
  inputError: { borderColor: colors.danger, borderWidth: 1.5 },
  formError: { color: colors.danger, fontWeight: '700', marginBottom: spacing.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.pill,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.lg,
  },
  chipActive: { backgroundColor: colors.dark, borderColor: colors.dark },
  chipText: { fontSize: fontSize.sm, fontWeight: '700', color: colors.text },
  chipTextActive: { color: colors.onDark },
  saveWrap: { marginTop: spacing.sm },
  cancel: {
    marginTop: spacing.lg,
    fontSize: fontSize.sm,
    color: colors.textMuted,
  },
  footnote: {
    marginTop: spacing.lg,
    fontSize: fontSize.sm,
    lineHeight: 19,
    color: colors.textMuted,
  },
});
