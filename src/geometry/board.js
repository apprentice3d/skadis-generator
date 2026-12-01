// The board generator: a Skadis-compatible pegboard of any size, cut into pieces that fit on the printer and lock
// together.
//
//   1. plan:      how many lattice columns and rows, and how to split them into pieces (planning.js)
//   2. the board: the whole board in one solid: a slab, minus the slots, minus the screw holes, plus the standoffs
//   3. pieces:    the board intersected with each piece's "jigsaw region": the piece's area, bounded by straight
//                 vertical seams and wavy horizontal seams (planning.js, seamHeight), plus the dovetail tabs it gives
//                 its neighbours, minus the ones it receives, shrunk by half the clearance.
//
// The board is built in its own frame (x right, y up, thickness along z from -T at the back to 0 at the front), then
// turned into the wall frame (x right, z up, front at y = 0, back at y = T) with a rotation of 90° about x.
// The lattice is global: the slot of column 0, row 0 is at x = 0, z = 0.

import { SKADIS, hasSlot } from './spec.js';
import { build, keep, kernel, toMesh } from './kernel.js';
import { fitLength, seamHeight, splitAxis } from './planning.js';
import { cylinder, hull, roundedBox, stadiumPoints, unionAll } from './shapes.js';

export const BOARD_DEFAULTS = Object.freeze({
    sizeMode: 'lattice',    // 'lattice': columns x rows | 'area': fit a wall area in mm
    columns: 12,            // 20 mm each: 12 columns = 6 slots per row
    rows: 12,
    areaWidth: 400,         // mm
    areaHeight: 300,
    margin: 5,              // mm of plain border, outside the outer lattice cells
    thickness: SKADIS.boardThickness,
    cornerRadius: 4,
    screwHoles: true,       // countersunk, near the corners of every piece
    standoffs: 0,           // mm: spacers on the back, around the screw holes, so hooks clear the wall. 0 = none
    split: true,
    maxPrintX: 256,         // the print bed: 256 x 256 mm is an Elegoo Centauri Carbon 2
    maxPrintY: 256,
    connectors: 'dovetail', // 'dovetail' | 'none' (the wavy seams still keep the pieces aligned sideways)
    jointClearance: 0.2,    // mm of play in the joints, in total
});

// A dovetail tab: narrow at the seam, wider at its tip, so it locks
export const DOVETAIL = Object.freeze({ neck: 2.8, head: 4.6, depth: 3 });

const FAR = 5000; // outer edges of the jigsaw regions reach far out: the board's outline trims them

/** The board's lattice size, padding and pieces. Pieces are { col, row, columns, rows, index, first, last }. */
export function planBoard(params) {
    const p = { ...BOARD_DEFAULTS, ...params };
    const columns = p.sizeMode === 'area' ? fitLength(p.areaWidth, p.margin) : p.columns;
    const rows = p.sizeMode === 'area' ? fitLength(p.areaHeight, p.margin) : p.rows;
    if (columns < 2 || rows < 2) throw new Error('The board needs at least 2 x 2 lattice cells (40 x 40 mm)');

    // Split only an axis that doesn't fit on the bed. A piece then sticks out of its cells by the tabs (sideways),
    // and by up to half a cell at each wavy seam (up and down): the planner keeps room for both.
    const outline = boardOutline({ columns, rows, margin: p.margin });
    const tabs = p.connectors === 'dovetail' ? DOVETAIL.depth + 0.5 : 0;
    const splitX = p.split && outline.x1 - outline.x0 > p.maxPrintX
        ? splitAxis(columns, p.margin, p.margin, p.maxPrintX - tabs, SKADIS.pitch, 2) : [columns];
    const splitY = p.split && outline.z1 - outline.z0 > p.maxPrintY
        ? splitAxis(rows, p.margin, p.margin, p.maxPrintY - tabs - SKADIS.pitch, SKADIS.pitch, 2) : [rows];

    const pieces = [];
    let row = 0;
    splitY.forEach((ny, j) => {
        let col = 0;
        splitX.forEach((nx, i) => {
            pieces.push({
                col, row, columns: nx, rows: ny, index: [i, j],
                first: { x: i === 0, y: j === 0 },
                last: { x: i === splitX.length - 1, y: j === splitY.length - 1 },
            });
            col += nx;
        });
        row += ny;
    });
    return { columns, rows, splitX, splitY, pieces, outline, width: outline.x1 - outline.x0, height: outline.z1 - outline.z0 };
}

/** The board's outline in the wall frame: the lattice cells (20 mm, centred on the slots) plus the margin. */
export function boardOutline({ columns, rows, margin }) {
    const h = SKADIS.pitch / 2;
    return { x0: -h - margin, z0: -h - margin, x1: (columns - 1) * SKADIS.pitch + h + margin, z1: (rows - 1) * SKADIS.pitch + h + margin };
}

/** Build every piece of a board. Returns { plan, pieces: [{ piece, mesh }] }, meshes in the wall frame. */
export function buildBoard(params) {
    const p = { ...BOARD_DEFAULTS, ...params };
    const plan = planBoard(p);
    const pieces = build(() => {
        const board = wholeBoard(plan, p);
        const toWall = (solid) => solid.rotate([90, 0, 0]); // board frame -> wall frame: y up becomes z up
        if (plan.pieces.length === 1) return [{ piece: plan.pieces[0], mesh: toMesh(toWall(board)) }];
        return plan.pieces.map((piece) => {
            const region = jigsawRegion(plan, piece, p).extrude(p.thickness + p.standoffs + 2).translate([0, 0, -p.thickness - p.standoffs - 1]);
            return { piece, mesh: toMesh(toWall(board.intersect(region))) };
        });
    });
    return { plan, pieces };
}

/** The whole board, in the board frame, as a Manifold solid. Call it inside build(). */
export function wholeBoard(plan, p) {
    const T = p.thickness;
    const o = plan.outline;
    let solid = roundedBox(o.x1 - o.x0, o.z1 - o.z0, p.cornerRadius, -T, 0, (o.x0 + o.x1) / 2, (o.z0 + o.z1) / 2);

    // The slots, with a chamfer on both faces: the hull of the stadium at 4 depths
    const { width, length, chamfer } = SKADIS.slot;
    const cutters = [];
    for (let c = 0; c < plan.columns; c++) {
        for (let r = 0; r < plan.rows; r++) {
            if (!hasSlot(c, r)) continue;
            const [x, y] = [c * SKADIS.pitch, r * SKADIS.pitch];
            const level = (grow, z) => stadiumPoints(width + 2 * grow, length + 2 * grow, x, y).map(([a, b]) => [a, b, z]);
            cutters.push(hull([...level(chamfer + 0.01, 0.01), ...level(0, -chamfer), ...level(0, -T + chamfer), ...level(chamfer + 0.01, -T - 0.01)]));
        }
    }
    solid = solid.subtract(unionAll(cutters));

    // Screw holes (countersunk on the front) and standoffs (on the back), near the corners of every piece
    const holes = p.screwHoles ? screwPositions(plan) : [];
    if (holes.length && p.standoffs > 0) {
        solid = unionAll([solid, ...holes.map(([x, y]) => cylinder(12, 'z', x, y, -T - p.standoffs, -T + 0.01, 40))]);
    }
    if (holes.length) {
        const { Manifold } = kernel();
        const cuts = holes.flatMap(([x, y]) => [
            cylinder(4.5, 'z', x, y, -T - p.standoffs - 1, 1, 24),
            Manifold.cylinder(2.26, 4.5 / 2, 9 / 2 + 0.01, 32).translate([x, y, -2.25]), // 90° countersink, 9 mm
        ]);
        solid = solid.subtract(unionAll(cuts));
    }
    return solid;
}

/**
 * Where the screw holes go: on a lattice position without a slot, the closest one to each corner of each piece,
 * at least a cell away from the piece's seams (so a hole never meets a seam or a tab).
 */
export function screwPositions(plan) {
    const positions = [];
    for (const piece of plan.pieces) {
        const c0 = piece.col + 1, c1 = piece.col + piece.columns - 2;
        const r0 = piece.row + 1, r1 = piece.row + piece.rows - 2;
        if (c1 < c0 || r1 < r0) continue;
        for (const [c, r] of [[c0, r0], [c1, r0], [c0, r1], [c1, r1]]) {
            // Step inwards until the position has no slot
            const cc = hasSlot(c, r) ? (c === c0 ? c + 1 : c - 1) : c;
            const key = `${cc},${r}`;
            if (!positions.some((q) => q.key === key)) positions.push({ key, at: [cc * SKADIS.pitch, r * SKADIS.pitch] });
        }
    }
    return positions.map((q) => q.at);
}

/**
 * The 2D region of one piece, in the board frame (x right, y up), as a CrossSection. Vertical seams are straight,
 * halfway between two lattice columns; horizontal seams follow seamHeight(). Across a vertical seam the left piece
 * gives the dovetails, across a horizontal seam the piece below gives them.
 */
export function jigsawRegion(plan, piece, p) {
    const { CrossSection } = kernel();
    const P = SKADIS.pitch;
    const c0 = piece.col, c1 = piece.col + piece.columns;   // the piece's columns: c0 .. c1 - 1
    const r0 = piece.row, r1 = piece.row + piece.rows;
    const xL = piece.first.x ? -FAR : c0 * P - P / 2;
    const xR = piece.last.x ? FAR : c1 * P - P / 2;

    // A wavy boundary, from left to right: flat over each column, stepping halfway between columns
    const wave = (r, straight) => {
        if (straight !== null) return [[xL, straight], [xR, straight]];
        const points = [];
        for (let c = c0; c < c1; c++) {
            const z = seamHeight(c, r);
            points.push([c === c0 ? xL : c * P - P / 2, z], [c === c1 - 1 ? xR : c * P + P / 2, z]);
        }
        return points;
    };
    const bottom = wave(r0, piece.first.y ? -FAR : null);
    const top = wave(r1, piece.last.y ? FAR : null);
    let region = keep(new CrossSection([[...bottom, ...top.reverse()]], 'Positive'));

    if (p.connectors === 'dovetail') {
        const give = [], take = [];
        // Vertical seams: a tab at each inner row whose slot is missing in the column right of the seam
        // (away from the piece's top and bottom rows, where the wavy seams step)
        const vertical = (xSeam, cRight, list) => {
            for (let r = r0 + 1; r <= r1 - 2; r++) if (!hasSlot(cRight, r)) list.push(tab(xSeam, r * P, 'x'));
        };
        if (!piece.last.x) vertical(xR, c1, give);
        if (!piece.first.x) vertical(xL, c0, take);
        // Wavy seams: a tab in the middle of each column, pointing up
        for (let c = c0; c < c1; c++) {
            if (!piece.last.y) give.push(tab(seamHeight(c, r1), c * P, 'y'));
            if (!piece.first.y) take.push(tab(seamHeight(c, r0), c * P, 'y'));
        }
        if (give.length) region = region.add(CrossSection.union(give.map((t) => keep(new CrossSection([t])))));
        if (take.length) region = region.subtract(CrossSection.union(take.map((t) => keep(new CrossSection([t])))));
    }
    // Half the clearance on each side of every seam: two pieces together leave the full clearance
    return p.jointClearance > 0 ? region.offset(-p.jointClearance / 2, 'Miter') : region;
}

// A dovetail tab sticking out of a seam at `s` (an x for a vertical seam, a y for a horizontal one), centred on `c`
function tab(s, c, axis) {
    const { neck, head, depth } = DOVETAIL;
    const local = [[-0.5, -neck / 2], [0, -neck / 2], [depth, -head / 2], [depth, head / 2], [0, neck / 2], [-0.5, neck / 2]];
    return axis === 'x'
        ? local.map(([u, v]) => [s + u, c + v])
        : local.map(([u, v]) => [c - v, s + u]); // turned a quarter, still counter-clockwise
}
