/** Exporters write the spatial structure near the start or the end of the file. */
const WINDOW = 4 * 1024 * 1024;

/** Placements nest site → building → storey; more levels than this means a broken file. */
const MAX_DEPTH = 10;

/**
 * Angle in degrees, counter-clockwise, from the file's X axis to the building's own X axis.
 *
 * Revit's "Shared Coordinates" export turns the whole project so that Y is true north and
 * records the turn in the placement of IfcSite. Other tools turn the site one way and the
 * building back, so the turns are added up from a storey (or building, or site) to the root.
 * Returns 0 when nothing is turned or nothing is found.
 */
export function readProjectRotation(ifc: Uint8Array): number {
  const latin1 = new TextDecoder('latin1');
  const parts = [latin1.decode(ifc.subarray(0, WINDOW))];
  if (ifc.length > WINDOW) parts.push(latin1.decode(ifc.subarray(Math.max(WINDOW, ifc.length - WINDOW))));
  const text = parts.join('\n');

  const entity = (id: string | undefined): string =>
    (id && new RegExp(`(?:^|[;\\s])${id}\\s*=\\s*([^;]*);`).exec(text)?.[1]) || '';
  const refs = (body: string) => body.match(/#\d+|\$/g) ?? [];

  const placementOf = (type: string): string | undefined => {
    const body = new RegExp(`=\\s*${type}\\s*\\(((?:'(?:[^']|'')*'|[^;'])*);`).exec(text)?.[1] ?? '';
    // Names may contain '#' or '$', so strings are dropped before looking for references.
    return refs(body.replace(/'(?:[^']|'')*'/g, "''")).find((r) => /^IFCLOCALPLACEMENT/i.test(entity(r)));
  };

  // IfcAxis2Placement3D(Location, Axis, RefDirection)
  const turnOf = (axisPlacement: string | undefined): number => {
    const body = entity(axisPlacement);
    const direction = /^IFCAXIS2PLACEMENT3D/i.test(body) ? entity(refs(body)[2]) : '';
    const [x, y] = (/\(\s*\(([^)]*)\)/.exec(direction)?.[1] ?? '').split(',').map(Number);
    return Number.isFinite(x) && Number.isFinite(y) && (x !== 0 || y !== 0) ? Math.atan2(y!, x!) : 0;
  };

  // IfcLocalPlacement(PlacementRelTo, RelativePlacement)
  let placement = placementOf('IFCBUILDINGSTOREY') ?? placementOf('IFCBUILDING') ?? placementOf('IFCSITE');
  let angle = 0;
  for (let depth = 0; placement && depth < MAX_DEPTH; depth++) {
    const [parent, own] = refs(entity(placement));
    angle += turnOf(own);
    placement = parent === '$' ? undefined : parent;
  }

  const degrees = (Math.atan2(Math.sin(angle), Math.cos(angle)) * 180) / Math.PI;
  return Math.abs(degrees) < 1e-3 ? 0 : degrees;
}
