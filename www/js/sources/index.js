import { loadDemoLibrary } from './demo.js';
import { hasNativeLibrary, loadAndroidLibrary } from './android.js';

export { requestAccess, openAppSettings, hasNativeLibrary } from './android.js';

/**
 * Kies de bron: de muziek op de Shield (via de native plugin), en in een
 * gewone browser de demobibliotheek.
 * Op de Shield kan het antwoord ook { needsAccess: true, state } zijn.
 */
export async function loadLibrary() {
  if (hasNativeLibrary()) return loadAndroidLibrary();
  return loadDemoLibrary();
}
