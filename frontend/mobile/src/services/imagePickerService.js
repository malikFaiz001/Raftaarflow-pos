// src/services/imagePickerService.js
import { NativeModules, Platform } from 'react-native';

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const ALLOWED_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Formats bytes to human-readable size.
 * @param {number} bytes
 * @returns {string}
 */
export function formatFileSize(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

/**
 * Launch native Android image picker to select an image from the device.
 * @returns {Promise<{ didCancel: boolean, uri?: string, fileName?: string, type?: string, fileSize?: number }>}
 */
export async function pickImageFromDevice() {
  const { NativeImagePicker } = NativeModules;

  if (!NativeImagePicker || typeof NativeImagePicker.pickImage !== 'function') {
    // In test or non-Android environment, return mock or handle safely
    if (Platform.OS !== 'android') {
      return { didCancel: true };
    }
    throw new Error('Native image picker is not available on this device.');
  }

  try {
    const result = await NativeImagePicker.pickImage();

    if (result && result.didCancel) {
      return { didCancel: true };
    }

    if (!result || !result.uri) {
      return { didCancel: true };
    }

    // Size validation
    if (result.fileSize && result.fileSize > MAX_IMAGE_SIZE_BYTES) {
      throw new Error('Selected image exceeds the 5 MB size limit. Please choose a smaller image.');
    }

    // Type validation (allow fallback if mime type not strictly resolved by content provider)
    if (result.type) {
      const isAllowed = ALLOWED_MIME_TYPES.some((mime) =>
        result.type.toLowerCase().includes(mime.replace('image/', ''))
      );
      if (!isAllowed) {
        throw new Error('Unsupported image format. Please select a JPEG, PNG, or WebP image.');
      }
    }

    return {
      didCancel: false,
      uri: result.uri,
      fileName: result.fileName || 'selected_image.jpg',
      type: result.type || 'image/jpeg',
      fileSize: result.fileSize || 0,
    };
  } catch (error) {
    if (error && error.code === 'NO_ACTIVITY') {
      throw new Error('Cannot open file picker without an active application window.');
    }
    throw error;
  }
}
