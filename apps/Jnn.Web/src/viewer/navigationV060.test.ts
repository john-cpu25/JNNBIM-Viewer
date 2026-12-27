import { describe, expect, it } from 'vitest';
import CameraControls from 'camera-controls';
import {
  baseMapping,
  dollyToCursorFor,
  intentOnDown,
  smoothTimeFor,
  usesPivotAnchoring,
} from './navigation';
import { DEFAULT_NAV } from './ViewerAdapter';
import { migrateNavSettings, NAV_SETTINGS_VERSION } from '../state/store';

const A = CameraControls.ACTION;

describe('v0.6.0 standard preset', () => {
  it('maps LMB orbit, MMB/RMB pan, wheel dolly (zoom in ortho)', () => {
    expect(baseMapping('standard', false)).toEqual({ left: A.ROTATE, middle: A.TRUCK, right: A.TRUCK, wheel: A.DOLLY });
    expect(baseMapping('standard', true).wheel).toBe(A.ZOOM);
  });

  it('intent: LMB orbit immediately, Ctrl+LMB box-select, MMB/RMB pan, Shift ignored', () => {
    expect(intentOnDown('standard', 0, false)).toBe('orbit');
    expect(intentOnDown('standard', 0, true)).toBe('orbit');
    expect(intentOnDown('standard', 0, false, true)).toBe('none');
    expect(intentOnDown('standard', 1, false)).toBe('pan');
    expect(intentOnDown('standard', 1, true)).toBe('pan');
    expect(intentOnDown('standard', 2, false)).toBe('pan');
  });

  it('legacy presets keep their behaviour', () => {
    expect(intentOnDown('revit', 0, false)).toBe('none');
    expect(intentOnDown('revit', 0, true)).toBe('orbit-pending');
    expect(intentOnDown('classic', 0, false)).toBe('orbit-pending');
  });

  it('orbits around view centre, zooms to screen centre with slight inertia', () => {
    expect(usesPivotAnchoring('standard')).toBe(false);
    expect(usesPivotAnchoring('revit')).toBe(true);
    expect(dollyToCursorFor('standard')).toBe(false);
    expect(dollyToCursorFor('classic')).toBe(true);
    expect(smoothTimeFor('standard')).toBeGreaterThan(smoothTimeFor('revit'));
  });
});

describe('nav settings migration to v3', () => {
  it('switches the old default presets to autodesk, keeps speeds', () => {
    const { settings, migrated } = migrateNavSettings({ ...DEFAULT_NAV, preset: 'revit', rotateSpeed: 0.8, zoomSpeed: 1.5 });
    expect(migrated).toBe(true);
    expect(settings.preset).toBe('autodesk');
    expect(migrateNavSettings({ ...DEFAULT_NAV, preset: 'standard', version: 2 }).settings.preset).toBe('autodesk');
    expect(settings.rotateSpeed).toBe(0.8);
    expect(settings.zoomSpeed).toBe(1.5);
    expect((settings as any).version).toBeUndefined();
  });

  it('keeps a preset the user chose', () => {
    expect(migrateNavSettings({ ...DEFAULT_NAV, preset: 'classic', version: 2 }).settings.preset).toBe('classic');
    expect(migrateNavSettings({ ...DEFAULT_NAV, preset: 'standard', version: 3 }).settings.preset).toBe('standard');
    const { settings, migrated } = migrateNavSettings({ ...DEFAULT_NAV, preset: 'revit', version: NAV_SETTINGS_VERSION });
    expect(migrated).toBe(false);
    expect(settings.preset).toBe('revit');
  });

  it('falls back to default for garbage', () => {
    expect(migrateNavSettings(null).settings).toEqual(DEFAULT_NAV);
    expect(migrateNavSettings({ preset: 'weird', version: 2 }).settings.preset).toBe('autodesk');
  });
});
