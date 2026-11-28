import React, { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

interface Props {
  imageUrl: string | null;
  emoji: string;
  /** Lado del cuadro en puntos. */
  size?: number;
}

/**
 * Foto del producto en un cuadro redondeado. Si el producto no tiene foto,
 * o la foto no carga (por ejemplo, sin internet), muestra su emoji.
 */
export function ProductImage({ imageUrl, emoji, size = 56 }: Props) {
  // Dirección que falló al cargar; si cambia la foto, se vuelve a intentar.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const box = { width: size, height: size, borderRadius: size * 0.2 };

  if (imageUrl && failedUrl !== imageUrl) {
    return (
      <Image
        source={{ uri: imageUrl }}
        style={[styles.image, box]}
        resizeMode="cover"
        onError={() => setFailedUrl(imageUrl)}
        accessibilityIgnoresInvertColors
      />
    );
  }
  return (
    <View style={[styles.placeholder, box]}>
      <Text style={{ fontSize: size * 0.55 }}>{emoji || '🍞'}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  image: { backgroundColor: colors.cream },
  placeholder: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.cream },
});
