import React, { useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { PrimaryButton } from '../../components/PrimaryButton';
import { ScreenContainer } from '../../components/ScreenContainer';
import { colors, fontSize, radius, spacing } from '../../theme';
import { Catalog } from '../../models/catalogo';
import { ImageChange, Product } from '../../models/producto';
import * as ImagePicker from 'expo-image-picker';
import { ProductImage } from '../../components/ProductImage';
import { ProductInput } from '../../repositories/repositoryproductos';
import { FieldError } from '../../components/AppInput';
import {
  FieldErrors,
  LIMITS,
  isValid,
  parseInitialStock,
  parsePrice,
  parseStockAmount,
  validateProductImage,
  validateDescription,
  validateEmoji,
  validateItemName,
} from '../../supabase/localerrors';

type ProductField = 'name' | 'emoji' | 'description' | 'price' | 'initialStock';

interface Props {
  product?: Product;
  catalogs: Catalog[];
  /** Nombres de los otros productos, para avisar si se repite el nombre. */
  existingNames: string[];
  /** Guarda el producto y, si cambió, su foto. */
  onSave: (values: ProductInput, image: ImageChange) => Promise<void>;
  /** Suma (positivo) o resta (negativo) existencias. Devuelve las nuevas o null si falló. */
  onAdjustStock: (productId: string, delta: number) => Promise<number | null>;
  onCancel: () => void;
}

export function ProductFormScreen({
  product,
  catalogs,
  existingNames,
  onSave,
  onAdjustStock,
  onCancel,
}: Props) {
  const [name, setName] = useState(product?.name ?? '');
  const [description, setDescription] = useState(product?.description ?? '');
  const [emoji, setEmoji] = useState(product?.emoji ?? '');
  const [priceText, setPriceText] = useState(product ? String(product.price) : '');
  const [available, setAvailable] = useState(product?.available ?? true);
  const [catalogIds, setCatalogIds] = useState<string[]>(product?.catalogIds ?? []);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<FieldErrors<ProductField>>({});
  const [initialStockText, setInitialStockText] = useState('');
  // Cambio de foto pendiente: se aplica al pulsar Guardar.
  const [imageChange, setImageChange] = useState<ImageChange>({ kind: 'keep' });
  const [imageError, setImageError] = useState('');

  // Foto que se ve en la vista previa según el cambio pendiente.
  const previewUrl =
    imageChange.kind === 'new'
      ? imageChange.previewUri
      : imageChange.kind === 'remove'
        ? null
        : product?.imageUrl ?? null;

  /**
   * Abre la galería o la cámara, recorta la foto en cuadrado y la reduce de
   * calidad para que pese poco. Revisa tipo y tamaño antes de aceptarla.
   */
  const pickImage = async (source: 'galeria' | 'camara') => {
    setImageError('');
    try {
      if (source === 'camara') {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setImageError('Necesitamos permiso de cámara para tomar la foto.');
          return;
        }
      }
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.5,
        base64: true,
      };
      const result =
        source === 'camara'
          ? await ImagePicker.launchCameraAsync(options)
          : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      const problem = validateProductImage(asset);
      if (problem) {
        setImageError(problem);
        return;
      }
      setImageChange({
        kind: 'new',
        image: { base64: asset.base64 as string, mimeType: asset.mimeType ?? 'image/jpeg' },
        previewUri: asset.uri,
      });
    } catch {
      setImageError('No se pudo abrir la galería o la cámara. Inténtalo de nuevo.');
    }
  };
  const [stockAmount, setStockAmount] = useState('');
  const [stockError, setStockError] = useState('');
  const [adjusting, setAdjusting] = useState(false);

  // Suma o resta existencias del producto que se está editando.
  const handleAdjust = async (mode: 'sumar' | 'restar') => {
    if (!product || adjusting) return;
    const { amount, error } = parseStockAmount(stockAmount, mode, product.stock);
    setStockError(error);
    if (amount === null) return;
    setAdjusting(true);
    try {
      const stock = await onAdjustStock(product.id, mode === 'sumar' ? amount : -amount);
      if (stock !== null) {
        setStockAmount('');
        Alert.alert(
          'Existencias actualizadas',
          `${mode === 'sumar' ? 'Se sumaron' : 'Se restaron'} ${amount} piezas. Ahora hay ${stock}.`,
        );
      }
    } finally {
      setAdjusting(false);
    }
  };

  // Al escribir en un campo se borra su error, para no regañar mientras corrige.
  const edit = (field: ProductField, setter: (value: string) => void) => (value: string) => {
    setter(value);
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: '' }));
  };

  const toggleCatalog = (id: string) =>
    setCatalogIds((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id],
    );

  // Revisa todos los campos y muestra cada error debajo de su campo.
  // Solo si todo está bien se manda al servidor.
  const handleSave = async () => {
    const { price, error: priceError } = parsePrice(priceText);
    const { stock: initialStock, error: stockErr } = parseInitialStock(initialStockText);
    const nextErrors: FieldErrors<ProductField> = {
      name: validateItemName(name, existingNames, 'producto'),
      emoji: validateEmoji(emoji),
      description: validateDescription(description),
      price: priceError,
      initialStock: product ? '' : stockErr,
    };
    setErrors(nextErrors);
    if (!isValid(nextErrors) || price === null || initialStock === null) return;

    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        description: description.trim(),
        emoji: emoji.trim(),
        price,
        available,
        catalogIds,
        initialStock: product ? undefined : initialStock,
      }, imageChange);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScreenContainer
      title={product ? 'Editar producto' : 'Crear producto'}
      subtitle="Define nombre, imagen, precio y disponibilidad."
    >
      <Field label="Nombre del producto">
        <TextInput
          value={name}
          onChangeText={edit('name', setName)}
          placeholder="Concha de vainilla"
          placeholderTextColor={colors.textMuted}
          maxLength={LIMITS.productName}
          style={[styles.input, !!errors.name && styles.inputError]}
        />
        <FieldError message={errors.name} />
      </Field>

      <Field label="Foto">
        <View style={styles.photoRow}>
          <ProductImage imageUrl={previewUrl} emoji={emoji} size={96} />
          <View style={styles.photoActions}>
            <Pressable
              onPress={() => void pickImage('galeria')}
              accessibilityRole="button"
              style={styles.photoButton}
            >
              <Text style={styles.photoButtonText}>🖼  Galería</Text>
            </Pressable>
            <Pressable
              onPress={() => void pickImage('camara')}
              accessibilityRole="button"
              style={styles.photoButton}
            >
              <Text style={styles.photoButtonText}>📷  Cámara</Text>
            </Pressable>
            {previewUrl ? (
              <Pressable
                onPress={() => {
                  setImageError('');
                  setImageChange(product?.imagePath ? { kind: 'remove' } : { kind: 'keep' });
                }}
                accessibilityRole="button"
              >
                <Text style={styles.photoRemove}>Quitar foto</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
        <FieldError message={imageError} />
        <Text style={styles.helper}>
          {imageChange.kind === 'keep'
            ? 'Foto cuadrada, JPG, PNG o WebP, máximo 2 MB. Sin foto se muestra el emoji.'
            : 'El cambio de foto se guarda al pulsar el botón de guardar.'}
        </Text>
      </Field>

      <Field label="Emoji">
        <TextInput
          value={emoji}
          onChangeText={edit('emoji', setEmoji)}
          placeholder="🥐"
          placeholderTextColor={colors.textMuted}
          maxLength={8}
          style={[styles.input, !!errors.emoji && styles.inputError]}
        />
        <FieldError message={errors.emoji} />
        <Text style={styles.helper}>
          Se muestra cuando el producto no tiene foto o la foto no carga.
        </Text>
      </Field>

      <Field label="Descripción">
        <TextInput
          value={description}
          onChangeText={edit('description', setDescription)}
          placeholder="Pan dulce relleno de vainilla"
          placeholderTextColor={colors.textMuted}
          maxLength={LIMITS.description}
          multiline
          style={[styles.input, styles.multiline, !!errors.description && styles.inputError]}
        />
        <FieldError message={errors.description} />
      </Field>

      <Field label="Precio (MXN)">
        <TextInput
          value={priceText}
          onChangeText={edit('price', setPriceText)}
          placeholder="25.00"
          placeholderTextColor={colors.textMuted}
          keyboardType="decimal-pad"
          maxLength={9}
          style={[styles.input, !!errors.price && styles.inputError]}
        />
        <FieldError message={errors.price} />
      </Field>

      {product ? (
        <Field label="Existencias">
          <Text style={[styles.stockNow, product.stock === 0 && styles.stockOut]}>
            {product.stock === 0 ? 'Agotado (0 piezas)' : `${product.stock} piezas disponibles`}
          </Text>
          <TextInput
            value={stockAmount}
            onChangeText={(value) => {
              setStockAmount(value);
              setStockError('');
            }}
            placeholder="Cantidad, por ejemplo 10"
            placeholderTextColor={colors.textMuted}
            keyboardType="number-pad"
            maxLength={5}
            style={[styles.input, !!stockError && styles.inputError]}
          />
          <FieldError message={stockError} />
          <View style={styles.stockButtons}>
            <Pressable
              onPress={() => void handleAdjust('sumar')}
              disabled={adjusting}
              accessibilityRole="button"
              style={[styles.stockButton, adjusting && { opacity: 0.6 }]}
            >
              <Text style={styles.stockButtonText}>＋ Sumar</Text>
            </Pressable>
            <Pressable
              onPress={() => void handleAdjust('restar')}
              disabled={adjusting}
              accessibilityRole="button"
              style={[styles.stockButton, styles.stockButtonMinus, adjusting && { opacity: 0.6 }]}
            >
              <Text style={styles.stockButtonText}>－ Restar</Text>
            </Pressable>
          </View>
          <Text style={styles.helper}>
            Resta las piezas que se vendieron en mostrador o se echaron a perder. Esto se guarda al
            momento, sin necesidad de pulsar “Guardar cambios”.
          </Text>
        </Field>
      ) : (
        <Field label="Existencias iniciales">
          <TextInput
            value={initialStockText}
            onChangeText={edit('initialStock', setInitialStockText)}
            placeholder="0"
            placeholderTextColor={colors.textMuted}
            keyboardType="number-pad"
            maxLength={5}
            style={[styles.input, !!errors.initialStock && styles.inputError]}
          />
          <FieldError message={errors.initialStock} />
          <Text style={styles.helper}>
            Cuántas piezas hay para vender en la app. Después podrás sumar o restar.
          </Text>
        </Field>
      )}

      <Field label="Disponibilidad">
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>
            {available ? 'Disponible para ordenar' : 'No disponible'}
          </Text>
          <Switch
            value={available}
            onValueChange={setAvailable}
            trackColor={{ true: colors.dark, false: colors.border }}
          />
        </View>
      </Field>

      <Field label="Categorías">
        {catalogs.length === 0 ? (
          <Text style={styles.helper}>
            Aún no hay categorías. Puedes crear una desde el panel principal.
          </Text>
        ) : (
          <View style={styles.chips}>
            {catalogs.map((c) => (
              <Chip
                key={c.id}
                label={c.name}
                selected={catalogIds.includes(c.id)}
                onPress={() => toggleCatalog(c.id)}
              />
            ))}
          </View>
        )}
      </Field>

      {!isValid(errors) ? (
        <Text style={styles.formError}>Revisa los campos marcados en rojo.</Text>
      ) : null}

      <View style={styles.saveWrap}>
        <PrimaryButton
          label={saving ? 'Guardando…' : product ? 'Guardar cambios' : 'Crear producto'}
          onPress={handleSave}
          disabled={saving}
        />
      </View>

      <Pressable onPress={onCancel} accessibilityRole="button" disabled={saving}>
        <Text style={styles.cancel}>Cancelar y volver a productos</Text>
      </Pressable>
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
  label, selected, onPress,
}: { label: string; selected: boolean; onPress: () => void }) {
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
  label: { marginBottom: spacing.sm, fontSize: fontSize.md, fontWeight: '800', color: colors.text },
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
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  photoActions: { flex: 1, gap: spacing.sm },
  photoButton: {
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
  photoButtonText: { color: colors.text, fontWeight: '700' },
  photoRemove: { color: colors.danger, fontWeight: '700', textAlign: 'center' },
  stockNow: { fontSize: fontSize.md, fontWeight: '800', color: colors.text, marginBottom: spacing.sm },
  stockOut: { color: colors.danger },
  stockButtons: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  stockButton: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: spacing.md,
    borderRadius: radius.md,
    backgroundColor: colors.dark,
  },
  stockButtonMinus: { backgroundColor: colors.danger },
  stockButtonText: { color: colors.onDark, fontWeight: '800' },
  formError: { color: colors.danger, fontWeight: '700', marginBottom: spacing.sm },
  helper: { marginTop: spacing.xs, fontSize: fontSize.xs, color: colors.textMuted },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
  },
  switchLabel: { fontSize: fontSize.md, color: colors.text, fontWeight: '600' },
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
  cancel: { marginTop: spacing.lg, fontSize: fontSize.sm, color: colors.textMuted },
});