import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Vector3 } from 'three';
import { cubeOrientation, faceInView, ViewCube, viewCubeParts } from './ViewCube';
import { AppContext } from '../state/AppContext';
import { createSampleModel } from '../domain/sampleModel';
import { createInitialState } from '../state/store';

vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>();
  class MockWebGLRenderer {
    domElement = document.createElement('canvas');
    setPixelRatio = vi.fn();
    setSize = vi.fn();
    render = vi.fn();
    dispose = vi.fn();
  }
  return {
    ...actual,
    WebGLRenderer: MockWebGLRenderer,
  };
});

describe('ViewCube 3D component', () => {
  it('renders 3D ViewCube container and canvas', () => {
    const model = createSampleModel();
    const state = createInitialState(model, 'light');
    render(
      <AppContext.Provider value={{ state, dispatch: () => {}, viewer: null }}>
        <ViewCube />
      </AppContext.Provider>,
    );

    const cube = screen.getByTestId('viewcube-3d');
    expect(cube).toBeInTheDocument();
    expect(screen.getByTestId('viewcube-canvas')).toBeInTheDocument();
  });

  it('handles pointer events on canvas without crashing', () => {
    const model = createSampleModel();
    const state = createInitialState(model, 'light');
    const fakeViewer: any = {
      getCamera: () => ({ ok: true, value: { position: [10, 10, 10], target: [0, 0, 0], projection: 'perspective' } }),
      on: () => () => {},
      orbitBy: () => ({ ok: true }),
      setViewPreset: () => ({ ok: true }),
    };

    render(
      <AppContext.Provider value={{ state, dispatch: () => {}, viewer: fakeViewer }}>
        <ViewCube />
      </AppContext.Provider>,
    );

    const canvas = screen.getByTestId('viewcube-canvas');
    canvas.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 50, clientY: 50 }));
    canvas.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 60, clientY: 50 }));
    canvas.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 60, clientY: 50 }));
    expect(canvas).toBeInTheDocument();
  });

  it('calls beginOrbit when dragging past 4px threshold', () => {
    const model = createSampleModel();
    const state = createInitialState(model, 'light');
    const beginOrbitSpy = vi.fn();
    const orbitBySpy = vi.fn();
    const fakeViewer: any = {
      getCamera: () => ({ ok: true, value: { position: [10, 10, 10], target: [0, 0, 0], projection: 'perspective' } }),
      on: () => () => {},
      orbitBy: orbitBySpy,
      beginOrbit: beginOrbitSpy,
      setViewPreset: () => ({ ok: true }),
    };

    render(
      <AppContext.Provider value={{ state, dispatch: () => {}, viewer: fakeViewer }}>
        <ViewCube />
      </AppContext.Provider>,
    );

    const canvas = screen.getByTestId('viewcube-canvas');
    canvas.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, clientX: 50, clientY: 50 }));
    // Move < 4px: should not trigger beginOrbit
    canvas.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 52, clientY: 50 }));
    expect(beginOrbitSpy).not.toHaveBeenCalled();

    // Move > 4px: triggers beginOrbit exactly once
    canvas.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 56, clientY: 50 }));
    expect(beginOrbitSpy).toHaveBeenCalledTimes(1);

    // Further moves in same drag: orbitBy called, beginOrbit not called again
    canvas.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 60, clientY: 50 }));
    expect(beginOrbitSpy).toHaveBeenCalledTimes(1);
    expect(orbitBySpy).toHaveBeenCalled();
  });
});

describe('ViewCube parts', () => {
  it('covers 6 faces, 12 edges and 8 corners with known view names', () => {
    const names = viewCubeParts().map((p) => p.preset);
    expect(new Set(names).size).toBe(26);
    for (const name of ['top', 'front-left', 'back-right', 'bottom-back', 'top-front-right']) expect(names).toContain(name);
  });

  it.each([-6.679, -120.91])('keeps the heading of a view from above turned by %s degrees', (deg) => {
    const rad = (deg * Math.PI) / 180;
    // Camera above a building turned by `deg`, set square to it: the building's X runs to the right.
    const dir = new Vector3(Math.sin(rad) * 1e-4, 1, Math.cos(rad) * 1e-4).normalize();
    const right = new Vector3(Math.cos(rad), 0, -Math.sin(rad)).applyQuaternion(cubeOrientation(dir));
    expect(right.x).toBeCloseTo(1, 5);
    expect(right.y).toBeCloseTo(0, 5);
  });

  it('knows when a face is looked at straight on', () => {
    expect(faceInView(new Vector3(0, 0, 1))).toBe('front');
    expect(faceInView(new Vector3(0, -1, 0))).toBe('bottom');
    expect(faceInView(new Vector3(1, 1, 1).normalize())).toBeNull();
  });
});
