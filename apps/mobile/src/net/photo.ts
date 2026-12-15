/**
 * D33 in the apps — a profile photo from the phone's photo library: the
 * system picker (no permission to read all photos is needed), cropped square
 * by the player, then a 256 px JPEG under the server's size limit.
 */
import { PHOTO_MAX_BYTES } from '@l400/shared';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { fromBase64 } from './base64';

const SIZE = 256;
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
