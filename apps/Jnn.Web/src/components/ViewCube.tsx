import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Home, RotateCcw, RotateCw } from 'lucide-react';
import { useApp } from '../state/AppContext';
import { savedViewsKey } from '../state/store';
import { clearHomeView, loadHomeView, saveHomeView } from '../lib/homeView';
import type { ViewPreset } from '../viewer/ViewerAdapter';
import { useTranslation } from '../i18n';
import { cn } from '../lib/cn';
import { PopupMenu } from './PopupMenu';

const SIZE = 150;
/** Half size of the scene seen by the cube camera; the cube itself is 2 × 2 × 2. */
const EXTENT = 2.55;
/** Width of the clickable edge and corner strips. */
const STRIP = 0.4;
const DRAG_RAD_PER_PX = 0.015;

type Face = 'top' | 'bottom' | 'front' | 'back' | 'left' | 'right';

/** Three.js box order: +x, -x, +y, -y, +z, -z. */
const FACES: Face[] = ['right', 'left', 'top', 'bottom', 'front', 'back'];

const COMPASS: { letter: string; preset: ViewPreset; angle: number }[] = [
  { letter: 'N', preset: 'back', angle: 0 },
  { letter: 'E', preset: 'right', angle: 90 },
  { letter: 'S', preset: 'front', angle: 180 },
  { letter: 'W', preset: 'left', angle: 270 },
];

const PALETTE = {
  light: { face: '#fbfcfd', text: '#5a6572', line: 0x9aa5b1, ring: 0xd9dee4, letter: '#5a6572', hover: 0x5aa9e6 },
  dark: { face: '#c9d0d8', text: '#3b444f', line: 0x6d7884, ring: 0x39424d, letter: '#c3ccd6', hover: 0x5aa9e6 },
} as const;

/** The 26 clickable parts: x, y, z are -1, 0 or 1 towards right, top and front. */
export function viewCubeParts(): { preset: ViewPreset; at: [number, number, number] }[] {
  const parts: { preset: ViewPreset; at: [number, number, number] }[] = [];
  for (const y of [1, 0, -1])
    for (const z of [1, 0, -1])
      for (const x of [-1, 0, 1]) {
        const name = [
          y === 0 ? '' : y > 0 ? 'top' : 'bottom',
          z === 0 ? '' : z > 0 ? 'front' : 'back',
          x === 0 ? '' : x > 0 ? 'right' : 'left',
        ].filter(Boolean);
        if (name.length > 0) parts.push({ preset: name.join('-') as ViewPreset, at: [x, y, z] });
      }
  return parts;
}

/** Face looked at straight on, or null. `dir` points from the target to the camera (Three.js axes). */
export function faceInView(dir: THREE.Vector3): Face | null {
  const axes = [dir.x, dir.y, dir.z];
  const i = axes.findIndex((v) => Math.abs(v) > 0.9995);
  return i === -1 ? null : FACES[i * 2 + (axes[i]! > 0 ? 0 : 1)]!;
}

/** Turns the cube so it is seen as the camera sees the model. `dir` as in faceInView. */
export function cubeOrientation(dir: THREE.Vector3): THREE.Quaternion {
  // Views from above are tilted by a hair, and that hair carries their heading.
  // Only an exactly vertical view has none.
  const vertical = Math.hypot(dir.x, dir.z) < 1e-8;
  const up = vertical ? new THREE.Vector3(0, 0, -Math.sign(dir.y)) : new THREE.Vector3(0, 1, 0);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(dir, new THREE.Vector3(), up)).invert();
}

function textTexture(text: string, color: string, background: string | null, fontPx: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    if (background) {
      ctx.fillStyle = background;
      ctx.fillRect(0, 0, 256, 256);
    }
    ctx.fillStyle = color;
    ctx.font = `600 ${fontPx}px "IBM Plex Sans", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 134);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function ViewCube() {
  const { viewer, state, dispatch } = useApp();
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [face, setFace] = useState<Face | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const homeKey = savedViewsKey(state.models);
  const rotation = state.model.projectRotation ?? 0;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(SIZE, SIZE);

    const colors = PALETTE[state.theme];
    const disposables: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(d: T): T => {
      disposables.push(d);
      return d;
    };

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-EXTENT, EXTENT, EXTENT, -EXTENT, 0.1, 50);
    camera.position.set(0, 0, 10);
    // Lights stay with the viewer, so the faces shade differently as the cube turns.
    const light = new THREE.DirectionalLight(0xffffff, 1.5);
    light.position.set(-1.5, 4, 6);
    scene.add(new THREE.AmbientLight(0xffffff, 1.9), light);

    const cubeGroup = new THREE.Group();
    scene.add(cubeGroup);
    // The faces are the building's own sides; the compass stays with true north, as in Revit.
    const turn = THREE.MathUtils.degToRad(rotation);
    const building = new THREE.Group();
    building.rotation.y = turn;
    cubeGroup.add(building);

    const cubeGeometry = keep(new THREE.BoxGeometry(2, 2, 2));
    const faceMaterials = FACES.map((f) =>
      keep(
        new THREE.MeshLambertMaterial({ map: keep(textTexture(f.toUpperCase(), colors.text, colors.face, f === 'bottom' ? 46 : 54)) }),
      ),
    );
    building.add(new THREE.Mesh(cubeGeometry, faceMaterials));
    building.add(
      new THREE.LineSegments(
        keep(new THREE.EdgesGeometry(cubeGeometry)),
        keep(new THREE.LineBasicMaterial({ color: colors.line })),
      ),
    );

    // Invisible hit zones over the faces, edges and corners; the hovered one lights up.
    const hitTargets = new Map<THREE.Object3D, { preset: ViewPreset; material: THREE.MeshBasicMaterial; rest: number }>();
    const reach = 1.012;
    for (const { preset, at } of viewCubeParts()) {
      const size = at.map((v) => (v === 0 ? 2 * (reach - STRIP) : STRIP)) as [number, number, number];
      const material = keep(new THREE.MeshBasicMaterial({ color: colors.hover, transparent: true, opacity: 0, depthWrite: false }));
      const zone = new THREE.Mesh(keep(new THREE.BoxGeometry(...size)), material);
      zone.position.set(...(at.map((v) => v * (reach - STRIP / 2)) as [number, number, number]));
      building.add(zone);
      hitTargets.set(zone, { preset, material, rest: 0 });
    }

    // Compass lying on the ground around the cube. North is +Y of the model, i.e. -Z here.
    const ringMaterial = keep(
      new THREE.MeshBasicMaterial({ color: colors.ring, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }),
    );
    const ring = new THREE.Mesh(keep(new THREE.RingGeometry(1.72, 2.32, 64)), ringMaterial);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -1.12;
    cubeGroup.add(ring);
    const letterGeometry = keep(new THREE.PlaneGeometry(0.62, 0.62));
    for (const { letter, preset, angle } of COMPASS) {
      const material = keep(
        new THREE.MeshBasicMaterial({
          map: keep(textTexture(letter, colors.letter, null, 190)),
          transparent: true,
          depthWrite: false,
          side: THREE.DoubleSide,
        }),
      );
      const mesh = new THREE.Mesh(letterGeometry, material);
      const rad = THREE.MathUtils.degToRad(angle);
      mesh.position.set(Math.sin(rad) * 2.02, -1.1, -Math.cos(rad) * 2.02);
      mesh.rotation.set(-Math.PI / 2, 0, -rad);
      cubeGroup.add(mesh);
      hitTargets.set(mesh, { preset, material, rest: 1 });
    }

    const render = () => renderer.render(scene, camera);

    const dir = new THREE.Vector3();
    const facing = new THREE.Vector3();
    const vertical = new THREE.Vector3(0, 1, 0);
    const updateFromCamera = () => {
      const cam = viewer?.getCamera();
      if (!cam?.ok) return;
      const { position: p, target: q } = cam.value;
      dir.set(p[0] - q[0], p[2] - q[2], -(p[1] - q[1]));
      if (dir.lengthSq() < 1e-12) return;
      dir.normalize();
      cubeGroup.quaternion.copy(cubeOrientation(dir));
      setFace(faceInView(facing.copy(dir).applyAxisAngle(vertical, -turn)));
      render();
    };
    updateFromCamera();
    render();
    const unsubscribe = viewer?.on('cameraChange', updateFromCamera);

    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let hovered: THREE.Object3D | null = null;
    let drag: { startX: number; startY: number; x: number; y: number; moved: boolean; compass: boolean } | null = null;

    const hitTest = (e: PointerEvent): { target: THREE.Object3D | null; compass: boolean } => {
      const rect = canvas.getBoundingClientRect();
      ndc.set(((e.clientX - rect.left) / (rect.width || 1)) * 2 - 1, -((e.clientY - rect.top) / (rect.height || 1)) * 2 + 1);
      raycaster.setFromCamera(ndc, camera);
      const object = raycaster.intersectObjects([...hitTargets.keys(), ring])[0]?.object ?? null;
      const letter = !!object && hitTargets.get(object)?.rest === 1;
      return { target: object === ring ? null : object, compass: object === ring || letter };
    };

    const setHovered = (next: THREE.Object3D | null) => {
      if (next === hovered) return;
      const previous = hovered && hitTargets.get(hovered);
      if (previous) {
        previous.material.opacity = previous.rest;
        if (previous.rest) previous.material.color.set(0xffffff);
      }
      const current = next && hitTargets.get(next);
      if (current) {
        current.material.opacity = current.rest || 0.55;
        if (current.rest) current.material.color.set(colors.hover);
      }
      hovered = next;
      render();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      drag = { startX: e.clientX, startY: e.clientY, x: e.clientX, y: e.clientY, moved: false, compass: hitTest(e).compass };
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch {}
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!drag) {
        const hit = hitTest(e);
        setHovered(hit.target);
        canvas.style.cursor = hit.target ? 'pointer' : 'grab';
        return;
      }
      if (!drag.moved && Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 4) {
        drag.moved = true;
        viewer?.beginOrbit?.();
        setHovered(null);
        canvas.style.cursor = 'grabbing';
      }
      if (!drag.moved) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      // The compass only turns the model left and right, as in Revit.
      viewer?.orbitBy?.(-dx * DRAG_RAD_PER_PX, drag.compass ? 0 : -dy * DRAG_RAD_PER_PX, false);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!drag) return;
      const wasDrag = drag.moved;
      drag = null;
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {}
      canvas.style.cursor = 'grab';
      if (wasDrag) return;
      const { target } = hitTest(e);
      const part = target && hitTargets.get(target);
      if (part) viewer?.setViewPreset(part.preset, { trueNorth: part.rest === 1 });
    };

    const onPointerLeave = () => {
      if (!drag) setHovered(null);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointerleave', onPointerLeave);

    return () => {
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      unsubscribe?.();
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
    };
  }, [viewer, state.theme, rotation]);

  const goHome = () => {
    const home = loadHomeView(homeKey);
    if (!home) {
      viewer?.setViewPreset('iso');
      return;
    }
    viewer?.setCamera(home, true);
    dispatch({ type: 'setProjection', projection: home.projection });
  };

  const turn = (azimuth: number, polar: number) => {
    viewer?.beginOrbit?.();
    viewer?.orbitBy?.(azimuth, polar, true);
  };
  const quarter = Math.PI / 2;
  const plan = face === 'top' || face === 'bottom';
  // From a plan view, stepping to a side means tilting back to the horizon.
  const tilt = face === 'top' ? quarter : -quarter;
  const arrow =
    'absolute grid h-5 w-5 place-items-center rounded text-muted opacity-0 transition hover:bg-surface-3 hover:text-ink group-hover:opacity-100 focus-visible:opacity-100';

  return (
    <div
      data-testid="viewcube-3d"
      className="group absolute top-2 right-2 z-20 h-[150px] w-[150px] touch-none select-none"
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <canvas
        ref={canvasRef}
        data-testid="viewcube-canvas"
        className="h-full w-full cursor-grab opacity-80 transition-opacity group-hover:opacity-100"
      />
      <button
        type="button"
        data-testid="viewcube-home"
        aria-label={t('viewcube.home')}
        title={t('viewcube.home')}
        onClick={goHome}
        className="absolute top-0 left-0 grid h-6 w-6 place-items-center rounded text-muted opacity-60 transition hover:bg-surface-3 hover:text-ink group-hover:opacity-100"
      >
        <Home size={15} />
      </button>
      {face && (
        <div data-testid="viewcube-face-arrows">
          <button type="button" aria-label="Up" className={cn(arrow, 'top-0 left-1/2 -translate-x-1/2')} onClick={() => (face === 'top' ? turn(Math.PI, quarter) : turn(0, -quarter))}>
            <ChevronUp size={14} />
          </button>
          <button type="button" aria-label="Down" className={cn(arrow, 'bottom-0 left-1/2 -translate-x-1/2')} onClick={() => (face === 'bottom' ? turn(Math.PI, -quarter) : turn(0, quarter))}>
            <ChevronDown size={14} />
          </button>
          <button type="button" aria-label="Left" className={cn(arrow, 'top-1/2 left-0 -translate-y-1/2')} onClick={() => turn(-quarter, plan ? tilt : 0)}>
            <ChevronLeft size={14} />
          </button>
          <button type="button" aria-label="Right" className={cn(arrow, 'top-1/2 right-0 -translate-y-1/2')} onClick={() => turn(quarter, plan ? tilt : 0)}>
            <ChevronRight size={14} />
          </button>
          {plan && (
            <>
              <button type="button" aria-label={t('viewcube.rollLeft')} title={t('viewcube.rollLeft')} className={cn(arrow, 'top-0 right-6')} onClick={() => turn(quarter, 0)}>
                <RotateCcw size={13} />
              </button>
              <button type="button" aria-label={t('viewcube.rollRight')} title={t('viewcube.rollRight')} className={cn(arrow, 'top-0 right-0')} onClick={() => turn(-quarter, 0)}>
                <RotateCw size={13} />
              </button>
            </>
          )}
        </div>
      )}
      {menu && (
        <PopupMenu
          at={menu}
          onClose={() => setMenu(null)}
          testId="viewcube-menu"
          items={[
            { id: 'home', label: t('viewcube.home'), onSelect: goHome },
            {
              id: 'set-home',
              label: t('viewcube.setHome'),
              onSelect: () => {
                const cam = viewer?.getCamera();
                if (cam?.ok) saveHomeView(homeKey, cam.value);
              },
            },
            { id: 'reset-home', label: t('viewcube.resetHome'), onSelect: () => clearHomeView(homeKey) },
            'divider',
            {
              id: 'perspective',
              label: t('viewcube.perspective'),
              checked: state.projection === 'perspective',
              onSelect: () => dispatch({ type: 'setProjection', projection: 'perspective' }),
            },
            {
              id: 'orthographic',
              label: t('viewcube.orthographic'),
              checked: state.projection === 'orthographic',
              onSelect: () => dispatch({ type: 'setProjection', projection: 'orthographic' }),
            },
          ]}
        />
      )}
    </div>
  );
}
