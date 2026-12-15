/**
 * D33 in the apps — a profile photo from the phone's photo library: the
 * system picker (no permission to read all photos is needed), cropped square
 * by the player, then a 256 px JPEG under the server's size limit.
 */
import { PHOTO_MAX_BYTES } from '@l400/shared';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

const SIZE = 256;
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Base64 to bytes (phones' JavaScript has no `atob`). */
export function fromBase64(b64: string): Uint8Array<ArrayBuffer> {
  const clean = b64.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(new ArrayBuffer(Math.floor((clean.length * 3) / 4)));
  let bits = 0;
  let value = 0;
  let n = 0;
  for (const ch of clean) {
    value = (value << 6) | B64.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[n++] = (value >> bits) & 0xff;
    }
  }
  return out.subarray(0, n);
}

/** Lets the player pick and crop a photo; null if they closed the picker. Throws if it cannot be made small enough. */
export async function pickPhoto(): Promise<Uint8Array<ArrayBuffer> | null> {
  const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1, exif: false });
  const asset = picked.canceled ? null : picked.assets[0];
  if (!asset) return null;
  // the phone's cropper is square already; the browser build has none, so take the middle square
  const side = Math.min(asset.width, asset.height);
  let job = ImageManipulator.manipulate(asset.uri);
  if (side > 0 && asset.width !== asset.height) job = job.crop({ originX: Math.floor((asset.width - side) / 2), originY: Math.floor((asset.height - side) / 2), width: side, height: side });
  const image = await job.resize({ width: SIZE, height: SIZE }).renderAsync();
  for (const compress of [0.86, 0.72, 0.55]) {
    const saved = await image.saveAsync({ compress, format: SaveFormat.JPEG, base64: true });
    const bytes = saved.base64 ? fromBase64(saved.base64) : null;
    if (bytes && bytes.length > 0 && bytes.length <= PHOTO_MAX_BYTES) return bytes;
  }
  throw new Error('too large');
}
