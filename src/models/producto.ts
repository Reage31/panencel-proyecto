export interface Product {
  id: string;
  name: string;
  description: string;   // nuevo
  category: string;
  price: number;
  emoji: string;
  available: boolean;
  catalogIds: string[];
  /** Existencias disponibles para apartar. */
  stock: number;
  /** Ruta de la foto en Storage (null = sin foto, se muestra el emoji). */
  imagePath: string | null;
  /** Dirección pública de la foto, lista para mostrarla. */
  imageUrl: string | null;
}

/** Foto elegida en el teléfono, lista para subir. */
export interface PickedImage {
  base64: string;
  mimeType: string;
}

/** Qué hacer con la foto al guardar el formulario de producto. */
export type ImageChange =
  | { kind: 'keep' }
  | { kind: 'remove' }
  | { kind: 'new'; image: PickedImage; previewUri: string };
