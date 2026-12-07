import png from 'pngjs';

export const maxProfilePhotoBytes = 512 * 1024;
const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// The browser crops a local photograph before upload. Bound both the byte count
// and the decoded pixel count, then store only the re-encoded image.
export function cleanProfilePhoto(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 33 || bytes.length > maxProfilePhotoBytes)
    return null;
  const buffer = Buffer.from(bytes);
  if (!buffer.subarray(0, 8).equals(signature) || buffer.toString('ascii', 12, 16) !== 'IHDR')
    return null;
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width < 1 || height !== width || width > 384 || buffer[28] !== 0) return null;
  try {
    const { data } = png.PNG.sync.read(buffer);
    const clean = png.PNG.sync.write({ width, height, data }, { colorType: 2, inputColorType: 6 });
    return clean.length <= maxProfilePhotoBytes ? clean : null;
  } catch {
    return null;
  }
}
