/**
 * IFC4 Reference View exports (Revit "IFC4 Reference View") store walls and slabs
 * with their openings already cut, and list the openings again only for reference.
 * web-ifc still subtracts them one by one: a 777-wall precast model spent over
 * half an hour on it, and some walls came out with the wrong volume.
 *
 * Blanks every IfcRelVoidsElement of such a file in place, so nothing is cut twice.
 * Returns the number of relations removed; other files are left untouched.
 */
export function dropRedundantOpenings(ifc: Uint8Array): number {
  const header = new TextDecoder('latin1').decode(ifc.subarray(0, 4096));
  if (!/ViewDefinition\s*\[[^\]]*ReferenceView/i.test(header)) return 0;

  const HASH = 35; // #
  const SEMICOLON = 59; // ;
  const SPACE = 32;
  const key = new TextEncoder().encode('IFCRELVOIDSELEMENT');
  let removed = 0;
  // "V" is rare in the file, so searching for it natively skips most bytes.
  const vOffset = key.indexOf(86);
  let at = ifc.indexOf(86, vOffset);
  while (at !== -1) {
    const start = at - vOffset;
    if (key.every((c, i) => ifc[start + i] === c)) {
      const from = ifc.lastIndexOf(HASH, start);
      const to = ifc.indexOf(SEMICOLON, start);
      if (from === -1 || to === -1) break;
      ifc.fill(SPACE, from, to + 1);
      removed++;
      at = to;
    }
    at = ifc.indexOf(86, at + 1);
  }
  return removed;
}
