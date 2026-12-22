import type { CameraState } from '../viewer/ViewerAdapter';

const storageKey = (modelsKey: string) => `jnn-home-view-${modelsKey}`;

export function loadHomeView(modelsKey: string): CameraState | null {
  try {
    const cam = JSON.parse(localStorage.getItem(storageKey(modelsKey)) ?? 'null') as CameraState | null;
    return cam?.position?.length === 3 && cam.target?.length === 3 ? cam : null;
  } catch {
    return null;
  }
}

export function saveHomeView(modelsKey: string, camera: CameraState): void {
  try {
    localStorage.setItem(storageKey(modelsKey), JSON.stringify(camera));
  } catch {}
}

export function clearHomeView(modelsKey: string): void {
  try {
    localStorage.removeItem(storageKey(modelsKey));
  } catch {}
}
