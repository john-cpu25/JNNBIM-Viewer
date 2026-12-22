import { describe, expect, it } from 'vitest';
import { readProjectRotation } from './projectRotation';

const read = (lines: string[]) => readProjectRotation(new TextEncoder().encode(['DATA;', ...lines].join('\n')));

describe('readProjectRotation', () => {
  it('reads the turn Revit writes for shared coordinates', () => {
    expect(
      read([
        "#150=IFCDIRECTION((0.99321418398,-0.11629941583,0.));",
        '#151=IFCCARTESIANPOINT((26805.66,-2344.9,47450.));',
        '#152=IFCAXIS2PLACEMENT3D(#151,#9,#150);',
        '#153=IFCLOCALPLACEMENT($,#152);',
        "#154=IFCSITE('3I6j',#18,'Site #1; $A''s',$,$,#153,$,$,.ELEMENT.,(-37,-49,0),(144,58,0),0.,$,$);",
      ]),
    ).toBeCloseTo(-6.6786, 3);
  });

  it('adds up the turns down to the storey', () => {
    const nested = (building: string) => [
      '#10=IFCDIRECTION((0.5,-0.866025403784,0.));',
      '#11=IFCDIRECTION((0.5,0.866025403784,0.));',
      '#12=IFCAXIS2PLACEMENT3D(#9,#8,#10);',
      `#13=IFCAXIS2PLACEMENT3D(#9,#8,${building});`,
      '#14=IFCAXIS2PLACEMENT3D(#9,$,$);',
      '#22=IFCLOCALPLACEMENT($,#12);',
      '#23=IFCLOCALPLACEMENT(#22,#13);',
      '#24=IFCLOCALPLACEMENT(#23,#14);',
      "#30=IFCSITE('s',#1,$,$,$,#22,$,$,.ELEMENT.,$,$,0.,$,$);",
      "#31=IFCBUILDING('b',#1,$,$,$,#23,$,$,.ELEMENT.,$,$,$);",
      "#32=IFCBUILDINGSTOREY('l',#1,'00',$,$,#24,$,$,.ELEMENT.,0.);",
    ];
    expect(read(nested('#11'))).toBe(0); // site -60°, building +60°
    expect(read(nested('$'))).toBeCloseTo(-60);
  });

  it('is 0 without a direction, without a placement and without a site', () => {
    const placed = (axes: string) => [axes, '#3=IFCLOCALPLACEMENT($,#2);', "#4=IFCSITE('x',#1,$,$,$,#3,$,$,.ELEMENT.,$,$,0.,$,$);"];
    expect(read(placed('#2=IFCAXIS2PLACEMENT3D(#9,$,$);'))).toBe(0);
    expect(read(["#4=IFCSITE('x',#1,$,$,$,$,$,$,.ELEMENT.,$,$,0.,$,$);"])).toBe(0);
    expect(read(["#4=IFCWALL('x',#1,$,$,$,$,$,$);"])).toBe(0);
  });
});
