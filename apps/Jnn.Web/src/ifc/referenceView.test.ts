import { describe, expect, it } from 'vitest';
import { dropRedundantOpenings } from './referenceView';

const file = (view: string) =>
  [
    'ISO-10303-21;',
    'HEADER;',
    `FILE_DESCRIPTION(('ViewDefinition [${view}]'),'2;1');`,
    'ENDSEC;',
    'DATA;',
    "#1=IFCWALL('VOIDS',$,'Vách V1',$,$,$,$,$,$);",
    "#3= IFCRELVOIDSELEMENT('a',$,$,$,#1,#2);",
    "#4=IFCRELVOIDSELEMENT('b',$,$,$,#1,#5);",
    'ENDSEC;',
  ].join('\n');

const run = (text: string) => {
  const bytes = new TextEncoder().encode(text);
  const removed = dropRedundantOpenings(bytes);
  return { removed, text: new TextDecoder().decode(bytes) };
};

describe('dropRedundantOpenings', () => {
  it('blanks only the void relations of a Reference View file', () => {
    const input = file('ReferenceView_V1.2');
    const out = run(input);
    expect(out.removed).toBe(2);
    expect(out.text).not.toContain('IFCRELVOIDSELEMENT');
    expect(out.text).toContain("#1=IFCWALL('VOIDS',$,'Vách V1',$,$,$,$,$,$);");
    expect(out.text.length).toBe(input.length);
  });

  it('leaves other views untouched, because their openings are not cut yet', () => {
    const input = file('CoordinationView_V2.0');
    expect(run(input)).toEqual({ removed: 0, text: input });
  });
});
