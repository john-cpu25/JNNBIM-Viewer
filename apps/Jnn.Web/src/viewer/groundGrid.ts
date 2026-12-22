import * as THREE from 'three';

export interface GroundGridSpec {
  /** Side length in metres. */
  size: number;
  divisions: number;
  /** Centre of the grid in Three.js coordinates; `y` is the base of the model. */
  center: [number, number, number];
}

const STEPS = [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];

/** Grid that lies under the lowest point of the model and reaches a little past its footprint. */
export function groundGridSpec(box: THREE.Box3): GroundGridSpec {
  const size = box.getSize(new THREE.Vector3());
  const extent = Math.max(size.x, size.z, 5) * 1.4;
  const step = STEPS.find((s) => extent / s <= 40) ?? 1000;
  const divisions = Math.max(2, Math.ceil(extent / step / 2) * 2);
  const snap = (v: number) => Math.round(v / step) * step;
  // Just below the model so its underside does not flicker against the lines.
  const gap = Math.max(0.01, size.y * 0.0005);
  return {
    size: divisions * step,
    divisions,
    center: [snap((box.min.x + box.max.x) / 2), box.min.y - gap, snap((box.min.z + box.max.z) / 2)],
  };
}

const LINE = { light: { color: 0x7c8794, opacity: 0.17 }, dark: { color: 0xa3b0bf, opacity: 0.1 } } as const;

/** `turn` (radians): the grid is laid out along axes turned about the vertical through the origin. */
export function createGroundGrid(spec: GroundGridSpec, theme: 'light' | 'dark', turn = 0): THREE.GridHelper {
  const { color, opacity } = LINE[theme];
  const grid = new THREE.GridHelper(spec.size, spec.divisions, color, color);
  const material = grid.material as THREE.LineBasicMaterial;
  material.transparent = true;
  material.opacity = opacity;
  material.depthWrite = false;
  grid.position.set(...spec.center).applyAxisAngle(new THREE.Vector3(0, 1, 0), turn);
  grid.rotation.y = turn;
  return grid;
}
