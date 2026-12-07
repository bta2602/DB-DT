export type ProfilePhotoCrop = { x: number; y: number; size: number };

export const photoReadError = 'Не удалось прочитать фото. Выберите другое изображение.';

export async function openProfilePhoto(file: File): Promise<ImageBitmap> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type))
    throw new Error('Выберите фотографию в формате JPG, PNG или WebP.');
  if (!file.size || file.size > 12 * 1024 * 1024)
    throw new Error('Фотография должна быть не больше 12 МБ.');
  try {
    // Use the oriented pixels for both the interactive preview and the saved file.
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error(photoReadError);
  }
}

export function fitCrop(
  image: ImageBitmap,
  size: number,
  centerX: number,
  centerY: number,
): ProfilePhotoCrop {
  const side = Math.min(size, image.width, image.height);
  return {
    size: side,
    x: Math.max(0, Math.min(centerX - side / 2, image.width - side)),
    y: Math.max(0, Math.min(centerY - side / 2, image.height - side)),
  };
}

export function drawCrop(canvas: HTMLCanvasElement, image: ImageBitmap, crop: ProfilePhotoCrop) {
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error(photoReadError);
  context.imageSmoothingQuality = 'high';
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, crop.x, crop.y, crop.size, crop.size, 0, 0, canvas.width, canvas.height);
}

export async function prepareProfilePhoto(
  image: ImageBitmap,
  crop: ProfilePhotoCrop,
): Promise<File> {
  const canvas = document.createElement('canvas');
  let size = Math.max(1, Math.min(384, Math.round(crop.size)));
  // The API accepts square PNGs up to 384 pixels and 512 KiB.
  for (;;) {
    canvas.width = canvas.height = size;
    drawCrop(canvas, image, crop);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) throw new Error(photoReadError);
    if (blob.size <= 512 * 1024) return new File([blob], 'profile.png', { type: 'image/png' });
    if (size <= 320) throw new Error(photoReadError);
    size = 320;
  }
}
