import { describe, expect, it } from 'vitest';
import { mapIfcToJnnModel, withModelId } from '../ifc/mapToJnn';
import type { SerializedElementPayload } from '../clash/clash.worker';
import type { Bounds } from '../viewer/ViewerAdapter';
import type { PropertySet } from '../domain/model';
import { BUILTIN_RULES } from './builtinRules';
import { findDuplicateElements } from './duplicates';

const item = (id: number, category: string, name?: string) => ({
  _localId: { value: id },
  _category: { value: category },
  ...(name ? { Name: { value: name } } : {}),
});
/** That Open wraps items in a category node: { category, children: [{ localId }] }. */
const node = (localId: number, ...children: object[]) => ({
  category: null,
  localId,
  ...(children.length ? { children } : {}),
});
const group = (category: string, ...children: object[]) => ({ category, localId: null, children });

/** Runs the rules on elements produced by the real IFC mapping, not on hand-made ones. */
const model = mapIfcToJnnModel({
  modelId: 'a.ifc',
  filename: 'a.ifc',
  spatialHeadersData: [item(4, 'IFCBUILDINGSTOREY', 'L1')],
  spatialRoot: group(
    'IFCPROJECT',
    node(
      1,
      group(
        'IFCBUILDING',
        node(
          3,
          group(
            'IFCBUILDINGSTOREY',
            node(4, group('IFCWALL', node(10), node(11), node(12)), group('IFCROOF', node(20, group('IFCSLAB', node(21))))),
          ),
          group('IFCWALL', node(13)),
        ),
      ),
    ),
  ) as any,
  geometryLocalIds: new Set([10, 11, 13, 21, 99]),
  itemsBasicData: [
    item(1, 'IFCPROJECT'),
    item(10, 'IFCWALL', 'Tường W200'),
    item(11, 'IFCWALL'), // no name
    item(12, 'IFCWALL', 'Tường mất hình'), // no geometry
    item(13, 'IFCWALL', 'Tường ngoài tầng'), // under the building
    item(20, 'IFCROOF', 'Mái'), // geometry on its slab
    item(21, 'IFCSLAB', 'Sàn mái'),
    item(99, 'IFCWALL', 'Tường ngoài cây'), // not in the spatial tree
    item(30, 'IFCGRID', 'Default Grid'), // never flagged by any rule
  ],
});

const props: Record<string, PropertySet[]> = {
  'a.ifc:10': [{ name: 'Type', properties: { Width: 0.2 } }],
  'a.ifc:11': [{ name: 'Type', properties: { NominalWidth: null } }],
  'a.ifc:12': [{ name: 'Type', properties: { Width: 0.2 } }],
  'a.ifc:13': [{ name: 'Type', properties: { b: 200 } }],
  'a.ifc:21': [{ name: 'Type', properties: { 'Default Thickness': 0.15 } }],
  'a.ifc:99': [{ name: 'Type', properties: { Width: 0.2 } }],
};

const flagged = async (ruleId: string) => {
  const rule = BUILTIN_RULES.find((r) => r.id === ruleId)!;
  const violations = await rule.check({
    models: [model],
    elements: model.elements,
    getProperties: async (id) => props[id] ?? [],
  });
  return violations.map((v) => v.elementId.split(':')[1]);
};

describe('built-in rules on mapped IFC elements', () => {
  it('R-GEO-01 flags only elements without geometry, not assemblies made of parts', async () => {
    expect(await flagged('R-GEO-01')).toEqual(['12']);
  });
  it('R-SPA-01 flags elements outside every storey, not the project itself', async () => {
    expect(await flagged('R-SPA-01')).toEqual(['13', '99']);
  });
  it('R-NAM-01 flags elements the importer had to name', async () => {
    expect(await flagged('R-NAM-01')).toEqual(['11']);
  });
  it('R-PROP-01 accepts known aliases and ignores empty values', async () => {
    expect(await flagged('R-PROP-01')).toEqual(['11']);
  });
  it('withModelId rewrites ids when a cached file is opened under another name', () => {
    const renamed = withModelId(model, 'b.ifc');
    expect(renamed.elements.map((e) => e.id)).toContain('b.ifc:10');
    expect(new Set(renamed.elements.map((e) => e.modelId))).toEqual(new Set(['b.ifc']));
    expect(withModelId(model, 'a.ifc')).toBe(model);
  });
});

describe('findDuplicateElements', () => {
  const el = (id: string, category = 'IfcMember') => ({ ...model.elements[1]!, id, category });
  const box: Bounds = { min: [0, 0, 0], max: [1, 0, 1] };
  const mesh = (id: string, v: number[]): SerializedElementPayload => ({
    id,
    positions: new Float32Array(v).buffer as ArrayBuffer,
    indices: new ArrayBuffer(0),
    box,
  });
  const rising = [0, 0, 0, 1, 0, 1];
  const falling = [0, 0, 1, 1, 0, 0];

  it('reports the copy but not a crossing brace with the same box, nor another class', async () => {
    const elements = [el('a'), el('copy'), el('cross'), el('beam', 'IfcBeam')];
    const meshes = [mesh('a', rising), mesh('copy', rising.map((v) => v + 0.0004)), mesh('cross', falling)];
    const found = await findDuplicateElements(elements, new Map(elements.map((e) => [e.id, box])), async (ids) =>
      meshes.filter((m) => ids.includes(String(m.id))),
    );
    expect(found.map((f) => [f.aId, f.bId])).toEqual([['a', 'copy']]);
  });

  it('reports nothing when boxes differ', async () => {
    const far: Bounds = { min: [5, 0, 0], max: [6, 0, 1] };
    expect(await findDuplicateElements([el('a'), el('b')], new Map([['a', box], ['b', far]]))).toEqual([]);
  });
});
