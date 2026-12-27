import { describe, it, expect } from 'vitest';
import { applyOp, newBoard } from '@flamingo/engine';
import type { Board, Footprint, Op, PathSeg } from '@flamingo/engine';
import { exportDSN } from '../src/dsn.js';

const R0603: Footprint = {
  name: 'R0603',
  lcsc: 'C25804',
  pads: [
    { number: '1', shape: 'rect', at: { x: -0.75, y: 0 }, rotation: 0, size: { w: 0.8, h: 0.9 }, layer: 'top' },
    { number: '2', shape: 'rect', at: { x: 0.75, y: 0 }, rotation: 0, size: { w: 0.8, h: 0.9 }, layer: 'top' },
  ],
  silk: [],
  courtyard: [],
};

const RECT_OUTLINE: PathSeg[] = [
  { type: 'line', start: { x: 0, y: 0 }, end: { x: 20, y: 0 } },
  { type: 'line', start: { x: 20, y: 0 }, end: { x: 20, y: 15 } },
  { type: 'line', start: { x: 20, y: 15 }, end: { x: 0, y: 15 } },
  { type: 'line', start: { x: 0, y: 15 }, end: { x: 0, y: 0 } },
];

function apply(b: Board, op: Op): Board {
  const r = applyOp(b, op);
  if (!r.ok) throw new Error(`op ${op.op} failed: ${r.error}`);
  return r.board;
}

/** A tiny 2-resistor board: R1, R2 (shared R0603 footprint), one net N1. */
function tinyBoard(): Board {
  let b = newBoard('t', 2);
  b = apply(b, { op: 'setOutline', outline: RECT_OUTLINE });
  b = apply(b, {
    op: 'placeComponent',
    refdes: 'R1',
    lcsc: 'C25804',
    footprint: R0603,
    at: { x: 5, y: 5 },
    rotation: 0,
    side: 'top',
    fields: {},
  });
  b = apply(b, {
    op: 'placeComponent',
    refdes: 'R2',
    lcsc: 'C25804',
    footprint: R0603,
    at: { x: 10, y: 5 },
    rotation: 0,
    side: 'top',
    fields: {},
  });
  b = apply(b, { op: 'connectPins', net: 'N1', pins: ['R1.2', 'R2.1'] });
  return b;
}

const GOLDEN = `(pcb t
  (parser
    (string_quote ")
    (space_in_quoted_tokens on)
    (host_cad flamingo)
    (host_version 0.1.0)
  )
  (resolution um 1)
  (unit um)
  (structure
    (layer F.Cu (type signal))
    (layer B.Cu (type signal))
    (boundary (path pcb 0 0 0 20000 0 20000 15000 0 15000 0 0))
    (via V_300_600)
    (rule (width 250) (clearance 200))
  )
  (placement
    (component R0603
      (place R1 5000 5000 front 0)
      (place R2 10000 5000 front 0)
    )
  )
  (library
    (image R0603
      (pin rect_800x900_F 1 -750 0)
      (pin rect_800x900_F 2 750 0)
    )
    (padstack rect_800x900_F (shape (rect F.Cu -400 -450 400 450)) (attach off))
    (padstack V_300_600 (shape (circle F.Cu 600)) (shape (circle B.Cu 600)) (attach off))
  )
  (network
    (net N1 (pins R1-2 R2-1))
    (class default N1 (circuit (use_via V_300_600)) (rule (width 250) (clearance 200)))
  )
)
`;

describe('exportDSN', () => {
  it('produces the exact golden DSN for a tiny 2-part board', () => {
    expect(exportDSN(tinyBoard())).toBe(GOLDEN);
  });

  it('dedupes identical pad geometry into a single padstack', () => {
    const dsn = exportDSN(tinyBoard());
    const matches = dsn.match(/\(padstack rect_800x900_F /g) ?? [];
    expect(matches).toHaveLength(1);
  });

  it('emits (side back) as `back` for bottom-side components', () => {
    let b = tinyBoard();
    b = apply(b, { op: 'moveComponent', refdes: 'R2', side: 'bottom' });
    const dsn = exportDSN(b);
    expect(dsn).toContain('(place R2 10000 5000 back 0)');
    expect(dsn).toContain('(place R1 5000 5000 front 0)');
  });

  it('subsetting: only routed nets in (network); others become protect wiring', () => {
    let b = tinyBoard();
    b = apply(b, { op: 'connectPins', net: 'N2', pins: ['R1.1', 'R2.2'] });
    // Give N2 an existing track so it must be emitted as a protect obstacle.
    b = apply(b, {
      op: 'addTrack',
      track: {
        layer: 'F.Cu',
        width: 0.25,
        net: 'N2',
        seg: { type: 'line', start: { x: 4.25, y: 5 }, end: { x: 10.75, y: 5 } },
      },
    });

    const dsn = exportDSN(b, { nets: ['N1'] });
    expect(dsn).toContain('(net N1 (pins R1-2 R2-1))');
    expect(dsn).not.toContain('(net N2 (pins');
    expect(dsn).toContain('(wiring');
    expect(dsn).toContain(
      '(wire (path F.Cu 250 4250 5000 10750 5000) (net N2) (type protect))',
    );
  });

  it('bottom-side place line keeps the component origin (Specctra mirrors around it, not it)', () => {
    // Specctra mirrors a back-side image around the component origin; the
    // origin coordinate itself is NOT mirrored. So the (place ...) x/y must
    // equal the component's placement coordinates verbatim, with `back` and
    // the placement rotation preserved.
    let b = tinyBoard();
    b = apply(b, { op: 'moveComponent', refdes: 'R2', side: 'bottom', rotation: 90 });
    const dsn = exportDSN(b);
    // R2 was placed at (10,5) => 10000 5000 um; rotation 90; side back.
    expect(dsn).toContain('(place R2 10000 5000 back 90)');
    // Top-side sibling untouched.
    expect(dsn).toContain('(place R1 5000 5000 front 0)');
  });

  it('emits copper keepouts per-layer as (keepout ...) polygons', () => {
    let b = tinyBoard();
    b = apply(b, {
      op: 'addKeepout',
      keepout: {
        layers: ['F.Cu'],
        polygon: [
          { x: 2, y: 2 },
          { x: 4, y: 2 },
          { x: 4, y: 4 },
          { x: 2, y: 4 },
        ],
        keepout: { copper: true, via: false },
      },
    });
    const dsn = exportDSN(b);
    expect(dsn).toContain('(keepout "" (polygon F.Cu 0 2000 2000 4000 2000 4000 4000 2000 4000))');
    // copper:true, via:false => no via_keepout for this shape.
    expect(dsn).not.toContain('(via_keepout "" (polygon signal 0 2000 2000');
  });

  it('emits an all-layer via keepout as a single (via_keepout ...) on signal', () => {
    let b = tinyBoard();
    b = apply(b, {
      op: 'addKeepout',
      keepout: {
        layers: 'all',
        polygon: [
          { x: 6, y: 6 },
          { x: 8, y: 6 },
          { x: 8, y: 8 },
          { x: 6, y: 8 },
        ],
        keepout: { copper: false, via: true },
      },
    });
    const dsn = exportDSN(b);
    expect(dsn).toContain('(via_keepout "" (polygon signal 0 6000 6000 8000 6000 8000 8000 6000 8000))');
    // copper:false => no copper keepout lines for this shape.
    expect(dsn).not.toContain('(keepout "" (polygon F.Cu 0 6000 6000');
    expect(dsn).not.toContain('(keepout "" (polygon B.Cu 0 6000 6000');
  });

  it('does not emit any keepout line for a pour-only keepout', () => {
    let b = tinyBoard();
    b = apply(b, {
      op: 'addKeepout',
      keepout: {
        layers: ['F.Cu'],
        polygon: [
          { x: 2, y: 2 },
          { x: 4, y: 2 },
          { x: 4, y: 4 },
          { x: 2, y: 4 },
        ],
        keepout: { copper: false, via: false, pour: true },
      },
    });
    const dsn = exportDSN(b);
    // pour-only => no router keepout and no via_keepout.
    expect(dsn).not.toContain('(keepout "" (polygon F.Cu 0 2000 2000');
    expect(dsn).not.toContain('(via_keepout "" (polygon signal 0 2000 2000');
  });

  it('bakes pad rotation (mod 180 != 0) into a polygon padstack', () => {
    const fp: Footprint = {
      name: 'ROT',
      lcsc: 'X',
      pads: [
        { number: '1', shape: 'rect', at: { x: 0, y: 0 }, rotation: 90, size: { w: 1.0, h: 0.5 }, layer: 'top' },
      ],
      silk: [],
      courtyard: [],
    };
    let b = newBoard('r', 2);
    b = apply(b, {
      op: 'placeComponent',
      refdes: 'U1',
      lcsc: 'X',
      footprint: fp,
      at: { x: 5, y: 5 },
      rotation: 0,
      side: 'top',
      fields: {},
    });
    const dsn = exportDSN(b);
    expect(dsn).toMatch(/\(padstack poly_[0-9a-f]{8}_F \(shape \(polygon F\.Cu 0 /);
  });

  describe('plane layers', () => {
    const zone = (layer: 'F.Cu' | 'In1.Cu' | 'In2.Cu', net: string): Op => ({
      op: 'addZone',
      zone: {
        layer,
        net,
        polygon: [
          { x: 0, y: 0 },
          { x: 20, y: 0 },
          { x: 20, y: 15 },
        ],
        clearance: 0.25,
        minWidth: 0.2,
        thermal: { gap: 0.3, spokeWidth: 0.3 },
      },
    });
    /** tinyBoard on 4 layers, with a second net N2 so planes can mix nets. */
    function fourLayer(): Board {
      let b: Board = { ...tinyBoard(), copperLayers: 4 };
      b = apply(b, { op: 'connectPins', net: 'N2', pins: ['R1.1', 'R2.2'] });
      return b;
    }

    it('keeps every layer signal when there are no inner zones', () => {
      const dsn = exportDSN(fourLayer());
      expect(dsn).not.toContain('(type power)');
      expect(dsn).not.toContain('(plane ');
      // 2-layer boards are unchanged (golden test above covers the full text).
      expect(exportDSN(tinyBoard())).not.toContain('(type power)');
    });

    it('exports a single-net inner zone as a power layer with a plane', () => {
      let b = fourLayer();
      b = apply(b, zone('In1.Cu', 'N1'));
      const dsn = exportDSN(b);
      expect(dsn).toContain('(layer In1.Cu (type power))');
      expect(dsn).toContain('(layer In2.Cu (type signal))');
      expect(dsn).toContain('(plane N1 (polygon In1.Cu 0 0 0 20000 0 20000 15000))');
    });

    it('leaves outer-layer pours and evenly split inner layers as signal layers', () => {
      let b = fourLayer();
      b = apply(b, zone('F.Cu', 'N1'));
      // Two nets, each covering under half the board: not a plane layer.
      b = apply(b, { ...zone('In2.Cu', 'N1'), zone: { ...(zone('In2.Cu', 'N1') as any).zone, polygon: [
        { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 15 }, { x: 0, y: 15 },
      ] } } as Op);
      b = apply(b, { ...zone('In2.Cu', 'N2'), zone: { ...(zone('In2.Cu', 'N2') as any).zone, polygon: [
        { x: 10, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 15 }, { x: 10, y: 15 },
      ] } } as Op);
      const dsn = exportDSN(b);
      expect(dsn).toContain('(layer F.Cu (type signal))');
      expect(dsn).toContain('(layer In2.Cu (type signal))');
      expect(dsn).not.toContain('(plane ');
    });

    it('treats a dominant plane with a small island of another net as a split plane', () => {
      let b = fourLayer();
      b = apply(b, { ...zone('In2.Cu', 'N1'), zone: { ...(zone('In2.Cu', 'N1') as any).zone, polygon: [
        { x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 15 }, { x: 0, y: 15 },
      ] } } as Op);
      b = apply(b, { ...zone('In2.Cu', 'N2'), zone: { ...(zone('In2.Cu', 'N2') as any).zone, polygon: [
        { x: 1, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 3 }, { x: 1, y: 3 },
      ] } } as Op);
      const dsn = exportDSN(b);
      expect(dsn).toContain('(layer In2.Cu (type power))');
      expect(dsn).toContain('(plane N1 (polygon In2.Cu 0 ');
      expect(dsn).toContain('(plane N2 (polygon In2.Cu 0 1000 1000 3000 1000 3000 3000 1000 3000))');
    });

    it('keeps the layer power but omits the plane when its net is not being routed', () => {
      let b = fourLayer();
      b = apply(b, zone('In1.Cu', 'N2'));
      const dsn = exportDSN(b, { nets: ['N1'] });
      expect(dsn).toContain('(layer In1.Cu (type power))');
      expect(dsn).not.toContain('(plane N2');
    });
  });
});
