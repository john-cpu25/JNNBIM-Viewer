import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import CameraControls from 'camera-controls';
import { DEFAULT_NAV } from './ViewerAdapter';
import { baseMapping, dollyToCursorFor, frameBox, intentOnDown, orbitPivotFor } from './navigation';
import { groundGridSpec } from './groundGrid';
import { boxForStorey, storeyRange } from './sectionMath';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

describe("preset 'autodesk'", () => {
  it('is the default: left drag orbits, middle and right pan, wheel zooms to the cursor', () => {
    expect(DEFAULT_NAV.preset).toBe('autodesk');
    expect(intentOnDown('autodesk', 0, false)).toBe('orbit-pending');
    expect(intentOnDown('autodesk', 0, false, true)).toBe('none'); // Ctrl: box select
    expect(intentOnDown('autodesk', 1, false)).toBe('pan');
    expect(intentOnDown('autodesk', 1, true)).toBe('orbit-pending');
    expect(intentOnDown('autodesk', 2, false)).toBe('pan');
    expect(baseMapping('autodesk', false).left).toBe(CameraControls.ACTION.NONE);
    expect(dollyToCursorFor('autodesk')).toBe(true);
  });

  it('picks the pivot: visible selection, cursor, visible model centre, view target', () => {
    const all = { selection: v(1, 0, 0), cursor: v(2, 0, 0), modelCenter: v(3, 0, 0), viewTarget: v(4, 0, 0) };
    const seen = () => true;
    expect(orbitPivotFor({ ...all, onScreen: seen }).source).toBe('selection');
    expect(orbitPivotFor({ ...all, onScreen: (p) => p.x !== 1 }).source).toBe('cursor');
    expect(orbitPivotFor({ ...all, selection: null, cursor: null, onScreen: seen }).source).toBe('model');
    expect(orbitPivotFor({ ...all, selection: null, cursor: null, onScreen: () => false }).point.x).toBe(4);
  });
});

describe('frameBox', () => {
  it.each([v(1, 0.8, 1), v(0, 1, 0.0001), v(1, 0, 0), v(-1, -1, 0.3)])('shows every corner from direction %o', (dir) => {
    const box = new THREE.Box3(v(-40, -10, 5), v(60, 25, 45));
    const { center, distance, viewHeight } = frameBox(box, dir, 60, 1.5);
    const from = center.clone().addScaledVector(dir.clone().normalize(), distance);
    const persp = new THREE.PerspectiveCamera(60, 1.5, 0.1, 1000);
    const ortho = new THREE.OrthographicCamera(-0.75 * viewHeight, 0.75 * viewHeight, viewHeight / 2, -viewHeight / 2, 0.1, 1000);
    let widest = 0;
    for (const cam of [persp, ortho]) {
      cam.position.copy(from);
      cam.lookAt(center);
      cam.updateMatrixWorld();
      for (const x of [-40, 60]) for (const y of [-10, 25]) for (const z of [5, 45]) {
        const p = v(x, y, z).project(cam);
        widest = Math.max(widest, Math.abs(p.x), Math.abs(p.y));
      }
    }
    expect(widest).toBeLessThanOrEqual(1);
    expect(widest).toBeGreaterThan(0.85); // and does not leave the model tiny
  });
});

describe('groundGridSpec', () => {
  it('lies just under the lowest point and covers the footprint', () => {
    const box = new THREE.Box3(v(100, -11.4, 20), v(205, 27, 118));
    const { size, divisions, center } = groundGridSpec(box);
    expect(center[1]).toBeLessThan(-11.4);
    expect(center[1]).toBeGreaterThan(-11.5);
    expect(center[0] - size / 2).toBeLessThan(100);
    expect(center[0] + size / 2).toBeGreaterThan(205);
    expect(divisions).toBeLessThanOrEqual(42);
  });
});

describe('storey heights', () => {
  // Levels as in a site with several buildings; the file's elevations are 58.65 m above the viewer's.
  const storeys = [
    { name: 'B_L1', elevation: 59.08, z: 0.43 },
    { name: 'D_L1', elevation: 59.38, z: 0.73 },
    { name: 'B_L2', elevation: 62.23, z: 3.58 },
  ];
  it('cuts at the viewer height, up to the next real floor', () => {
    expect(storeyRange(storeys, storeys[0]!, 20)).toEqual([0.43 - 0.05, 3.58 - 0.05]);
    expect(storeyRange(storeys, storeys[2]!, 20)[1]).toBe(20.5);
    const bounds = { min: [-5, -5, -11] as [number, number, number], max: [5, 5, 20] as [number, number, number] };
    expect(boxForStorey(storeys, 1, bounds, bounds).min[2]).toBeCloseTo(0.68);
  });
});
