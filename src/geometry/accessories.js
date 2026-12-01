// The accessories. Each one is described the same way, so the pages, the wall planner and the exports treat them alike:
//
//   defaults            its parameters
//   solid(p)            the part, as a Manifold solid in the wall frame (anchor slot at x = z = 0, board front y = 0)
//   footprint(p)        what it covers on the board, seen from the front: { x0, z0, x1, z1 } in mm from the anchor
//   mounts(p)           the slots it uses: [{ dc, dr, kind }], in lattice steps from the anchor (2 columns = 40 mm).
//                       kind 'tab': built-in; 'peg': a separate peg; 'stub': a separate peg without a lip.
//                       Separate pegs have a `style` ('clip' or 'slide'); `stub` marks the anti-twist mounts
//   printRotation       how to turn it onto the bed (degrees about x, y, z)
//
// Pieces in a row of slots are 40 mm apart: an accessory `slots` wide has its pegs at x = 0, 40, 80... and its back
// plate reaches 18 mm past the outer ones, so neighbours on the same row keep a 4 mm gap.

import { SKADIS, SLOT_BOTTOM } from './spec.js';
import { PLATE_TOP, builtInMount, lipSupport, minBack, mountBottom, mountProfile, pegBoss, pegPocket, pegSolid, roundProfile, SLIDE } from './mount.js';
import { hexagons } from './honeycomb.js';
import { box, extrudeFront, extrudeProfile, polyline, rect, roundedBox, section, union2D, unionAll } from './shapes.js';

const ROW = 40;        // mm between two slots of a row (and of a column)
const OVERHANG = 18;   // how far a back plate reaches past its outer pegs
const SIDE = [0, -90, 0]; // printed on its side: the extrusion axis (x) becomes vertical, the tab side on the bed

const spanX = (slots) => ({ x0: -OVERHANG, x1: (slots - 1) * ROW + OVERHANG });

// The back plate of an upright accessory: a plate against the board, with what its mount style needs at each slot:
// a boss and a pocket (clip pegs), a boss and a T-channel (slide-in pegs), or nothing (built in: added by finish())
function backPlate(p, { x0, x1, z0, thickness }) {
    const mounts = mountsOf(p);
    const separate = p.mount !== 'builtin';
    const at = (m) => [m.dc * SKADIS.pitch, m.dr * SKADIS.pitch];
    const plate = unionAll([
        box(x0, -thickness, z0, x1, 0, PLATE_TOP),
        ...(separate ? mounts.map((m) => pegBoss(...at(m), p.mount)) : []),
    ]);
    return { plate, pockets: separate ? mounts.flatMap((m) => pegPocket(...at(m), p.mount)) : [] };
}

// The last step of every upright part: cut the pockets, then add the built-in tabs and their supports
function finish(solid, p, pockets, bedZ) {
    let out = pockets.length ? solid.subtract(unionAll(pockets)) : solid;
    if (p.mount !== 'builtin') return out;
    const extras = mountsOf(p).flatMap((m) => {
        const [x, z] = [m.dc * SKADIS.pitch, m.dr * SKADIS.pitch];
        const tab = builtInMount(x, z, p.boardThickness, { stub: m.stub });
        return m.stub || !p.supports ? [tab] : [tab, lipSupport(x, z, p.boardThickness, bedZ)];
    });
    return unionAll([out, ...extras]);
}

/** The back plate's height: what the user asked for, but never less than the mount style needs. */
export const backOf = (p) => Math.max(p.backHeight ?? p.height, minBack(p.mount));

/** Lower pegs (stubs, in the slots 40 mm below) fit when the back plate reaches past them: 55 to 66 mm, by style. */
export const lowerPegReach = (style) => Math.ceil(PLATE_TOP + ROW - mountBottom(style));

function mountsOf(p) {
    const lower = p.lowerPegs && backOf(p) >= lowerPegReach(p.mount);
    const row = (dr, stub) => Array.from({ length: p.slots }, (_, i) => ({
        dc: 2 * i, dr, kind: p.mount === 'builtin' ? 'tab' : stub ? 'stub' : 'peg', style: p.mount, stub,
    }));
    return [...row(0, false), ...(lower ? row(-2, true) : [])];
}

// What every upright part adds to its defaults
const MOUNT_DEFAULTS = {
    mount: 'clip',       // 'clip' | 'slide' | 'builtin' (see mount.js)
    supports: true,      // built in: break-away supports under the lips
    lowerPegs: false,
    boardThickness: SKADIS.boardThickness,
};

// --- Hook: printed on its side, with the tab built in -------------------------------------------------------------

const hook = {
    title: 'Hook',
    defaults: {
        style: 'J',          // 'J': an arm with an upturned tip | 'U': a round cradle | 'peg': a straight, tilted pin
        reach: 40,           // mm from the board to the tip
        tipHeight: 12,       // mm, the J's tip
        cradle: 30,          // mm, the U's inside diameter
        angle: 15,           // degrees up, the peg's tilt
        thickness: 5,        // mm, the arm's section in the profile
        width: 6,            // mm, across (the tab is 4.4 mm of it)
        anchor: true,        // a stub in the slot 40 mm below, so the hook can't swing sideways
        boardThickness: SKADIS.boardThickness,
    },
    mounts: (p) => [{ dc: 0, dr: 0, kind: 'tab' }, ...(p.anchor ? [{ dc: 0, dr: -2, kind: 'tab' }] : [])],
    printRotation: SIDE,
    plateBottom: (p) => (p.anchor ? -ROW + SLOT_BOTTOM - 2 : -18),
    footprint(p) {
        const tip = hookTip(p);
        return { x0: -SKADIS.tab.width / 2, x1: -SKADIS.tab.width / 2 + p.width, z0: Math.min(this.plateBottom(p), tip.zMin), z1: Math.max(-0.5, tip.zMax) };
    },
    solid(p) {
        const t = p.thickness;
        const bottom = this.plateBottom(p);
        // The back plate against the board, the tab and lip at the top, and the stub below
        const mount = union2D([
            rect(-4, bottom, 0.01, -0.5),
            ...mountProfile(p.boardThickness),
            ...(p.anchor ? mountProfile(p.boardThickness, { stub: true }).map((r) => r.map(([y, z]) => [y, z - ROW])) : []),
        ]);
        const arm = polyline(hookTip(p).points, t);
        // The mount is 4.4 mm wide (it goes through the slot), the arm is the full width
        const x0 = -SKADIS.tab.width / 2;
        return unionAll([
            extrudeProfile(roundProfile(mount, 0.5), x0, -x0),
            extrudeProfile(union2D([arm, rect(-4, bottom, 0, bottom + t + 4)]), x0, x0 + p.width),
        ]);
    },
};

// The arm of a hook, as a polyline in the profile (y out of the board is negative)
function hookTip(p) {
    const t = p.thickness;
    const z = hook.plateBottom(p) + t / 2;
    const y0 = -t / 2;
    let points;
    if (p.style === 'U') {
        const r = p.cradle / 2 + t / 2;
        const cy = y0 - r;
        points = [[y0, z]];
        for (let i = 0; i <= 12; i++) {
            const a = (Math.PI * i) / 12; // 0: at the back, pi/2: at the bottom, pi: at the front
            points.push([cy + r * Math.cos(a), z - r * Math.sin(a)]);
        }
        // ...then up a little at the front
        points.push([cy - r, z + t]);
    } else if (p.style === 'peg') {
        const a = (p.angle * Math.PI) / 180;
        points = [[y0, z], [y0 - p.reach * Math.cos(a), z + p.reach * Math.sin(a)]];
    } else {
        points = [[y0, z], [-p.reach, z], [-p.reach, z + p.tipHeight]];
    }
    const zs = points.map((q) => q[1]);
    return { points, zMin: Math.min(...zs) - t / 2, zMax: Math.max(...zs) + t / 2 };
}

// --- Shelf: printed upright, on clip pegs --------------------------------------------------------------------------

const shelf = {
    title: 'Shelf',
    defaults: {
        slots: 3,            // pegs along the row (40 mm apart): 3 slots = 116 mm wide
        depth: 80,           // mm, from the board
        backHeight: 40,      // mm, the back plate
        floor: 3,            // mm, the shelf's thickness
        lip: 10,             // mm, the front lip (0 = none)
        sides: false,        // lips on the sides too
        gussets: true,       // triangles at the ends, under nothing: printable, and much stiffer
        ...MOUNT_DEFAULTS,
    },
    mounts: mountsOf,
    printRotation: [0, 0, 0],
    footprint(p) {
        return { ...spanX(p.slots), z0: PLATE_TOP - backOf(p), z1: PLATE_TOP };
    },
    solid(p) {
        const { x0, x1 } = spanX(p.slots);
        const back = backOf(p);
        const zb = PLATE_TOP - back;
        const wall = 2;
        const { plate, pockets } = backPlate(p, { x0, x1, z0: zb, thickness: 3 });
        const parts = [plate, box(x0, -p.depth, zb, x1, 0, zb + p.floor)];
        if (p.lip > 0) {
            parts.push(box(x0, -p.depth, zb, x1, -p.depth + wall, zb + p.floor + p.lip));
            if (p.sides) for (const x of [x0, x1 - wall]) parts.push(box(x, -p.depth, zb, x + wall, 0, zb + p.floor + p.lip));
        }
        if (p.gussets) {
            const g = Math.min(p.depth, back - p.floor) - 4; // no higher than the back plate
            const tri = section([[[-g - 3, 0], [-3, 0], [-3, g]].map(([y, z]) => [y, z + zb + p.floor - 0.01])]);
            for (const x of [x0, x1 - 3]) parts.push(extrudeProfile(tri, x, x + 3));
        }
        return finish(unionAll(parts), p, pockets, zb);
    },
};

// --- Bin: printed upright, on clip pegs ----------------------------------------------------------------------------

/**
 * Hexagonal holes through a bin's side walls and front wall (and its floor), as solids to subtract. Every hole stays
 * `border` mm away from the rim, the corners, the back plate (where the pegs are) and the floor, and under the
 * sloped front's edge, so the bin keeps its shape and its stiffness. `top(y)` is the height of the bin's upper edge.
 */
function honeycombCuts(p, { x0, x1, zb, wall, top }) {
    const { cell, rib, border } = p;
    const z0 = zb + p.floor + border, z1 = PLATE_TOP - border;
    const cuts = [];
    // The side walls: holes in the y-z plane, across each wall
    const side = hexagons({ u0: -p.depth + border, v0: z0, u1: -border, v1: z1, cell, rib, top: (y) => top(y) - border });
    if (side.length) {
        const profile = section(side);
        cuts.push(extrudeProfile(profile, x0 - 1, x0 + wall + 0.5), extrudeProfile(profile, x1 - wall - 0.5, x1 + 1));
    }
    // The front wall: holes in the x-z plane
    const front = hexagons({ u0: x0 + border, v0: z0, u1: x1 - border, v1: z1, cell, rib, top: () => top(-p.depth + wall) - border });
    if (front.length) cuts.push(extrudeFront(section(front), -p.depth - 1, -p.depth + wall + 0.01));
    // The floor: holes seen from above
    if (p.honeycombFloor) {
        const floor = hexagons({ u0: x0 + border, v0: -p.depth + border, u1: x1 - border, v1: -border, cell, rib });
        if (floor.length) cuts.push(section(floor).extrude(p.floor + 1.01).translate([0, 0, zb - 1]));
    }
    return cuts;
}

const bin = {
    title: 'Bin',
    defaults: {
        slots: 2,
        depth: 60,
        height: 60,          // mm, at the back
        front: 60,           // % of the height at the front: under 100, the front slopes down (easier to reach in)
        wall: 1.6,
        floor: 2,
        dividers: 0,         // across, from front to back
        honeycomb: false,    // hexagonal holes through the walls: less plastic, less time (see honeycombCuts)
        honeycombFloor: false, // ...and through the floor
        cell: 10,            // mm, a hole across its flats
        rib: 2,              // mm, the material between two holes
        border: 6,           // mm, left solid at the rim, the corners, the floor and the back
        ...MOUNT_DEFAULTS,
    },
    mounts: mountsOf,
    printRotation: [0, 0, 0],
    footprint(p) {
        return { ...spanX(p.slots), z0: PLATE_TOP - backOf(p), z1: PLATE_TOP };
    },
    solid(p) {
        const { x0, x1 } = spanX(p.slots);
        const height = backOf(p);
        const zb = PLATE_TOP - height;
        const w = x1 - x0, cx = (x0 + x1) / 2, cy = -p.depth / 2;
        const outer = roundedBox(w, p.depth, 4, zb, PLATE_TOP, cx, cy);
        const inner = roundedBox(w - 2 * p.wall, p.depth - 2 * p.wall, 4 - p.wall, zb + p.floor, PLATE_TOP + 1, cx, cy);
        const dividers = Array.from({ length: p.dividers }, (_, i) => {
            const x = x0 + (w * (i + 1)) / (p.dividers + 1);
            return box(x - p.wall / 2, -p.depth + 1, zb, x + p.wall / 2, -1, PLATE_TOP);
        });
        const { plate, pockets } = backPlate(p, { x0, x1, z0: zb, thickness: p.wall });
        let solid = unionAll([outer.subtract(inner), ...dividers, plate.intersect(outer)]);
        // A sloped front: cut everything above the line from the back's top to the front's height
        const zf = zb + (height * p.front) / 100;
        const slope = p.front < 100 ? [[-p.depth - 1, zf - (PLATE_TOP - zf) / (p.depth - 6)], [-6, PLATE_TOP]] : null;
        if (slope) {
            const cut = section([[slope[0], slope[1], [-6, PLATE_TOP + 50], [-p.depth - 1, PLATE_TOP + 50]]]);
            solid = solid.subtract(extrudeProfile(cut, x0 - 1, x1 + 1));
        }
        if (p.honeycomb) {
            const holes = honeycombCuts(p, { x0, x1, zb, wall: p.wall, top: (y) => (slope ? Math.min(PLATE_TOP, slope[0][1] + ((PLATE_TOP - slope[0][1]) * (y - slope[0][0])) / (slope[1][0] - slope[0][0])) : PLATE_TOP) });
            if (holes.length) solid = solid.subtract(unionAll(holes));
        }
        return finish(solid, p, pockets, zb);
    },
};

// --- Holder: a ledge with holes (screwdrivers, pliers, a cup ring), printed upright, on clip pegs ------------------

const holder = {
    title: 'Holder',
    defaults: {
        slots: 2,
        depth: 40,           // mm, the ledge
        ledge: 6,            // mm, its thickness
        backHeight: 30,
        holes: 4,            // per row
        holeRows: 1,
        diameter: 9,         // mm
        slotLength: 0,       // mm: 0 = round holes, more = slots (for pliers, scissors)
        gussets: true,
        ...MOUNT_DEFAULTS,
    },
    mounts: mountsOf,
    printRotation: [0, 0, 0],
    footprint(p) {
        return { ...spanX(p.slots), z0: PLATE_TOP - backOf(p), z1: PLATE_TOP };
    },
    solid(p) {
        const { x0, x1 } = spanX(p.slots);
        const back = backOf(p);
        const zb = PLATE_TOP - back;
        const { plate, pockets } = backPlate(p, { x0, x1, z0: zb, thickness: 3 });
        const ledge = roundedBox(x1 - x0, p.depth, 3, zb, zb + p.ledge, (x0 + x1) / 2, -p.depth / 2);
        const parts = [plate, ledge];
        if (p.gussets) {
            const g = Math.min(p.depth, back - p.ledge) - 4;
            const tri = section([[[-g - 3, 0], [-3, 0], [-3, g]].map(([y, z]) => [y, z + zb + p.ledge - 0.01])]);
            for (const x of [x0, x1 - 3]) parts.push(extrudeProfile(tri, x, x + 3));
        }
        // The holes, evenly spread over the ledge, in front of the back plate
        const cuts = [];
        // Each hole gets a cell of the ledge; it's clamped to leave 2 mm of material around it, so holes never merge
        const across = (x1 - x0) / p.holes;
        const deep = (p.depth - 4) / p.holeRows;
        const d = Math.max(2, Math.min(p.diameter, across - 2, deep - 2));
        const length = Math.max(0, Math.min(p.slotLength, deep - 2 - d));
        for (let i = 0; i < p.holes; i++) {
            for (let j = 0; j < p.holeRows; j++) {
                const x = x0 + across * (i + 0.5);
                const y = -4 - deep * (j + 0.5);
                cuts.push(roundedBox(d, d + length, d / 2, zb - 1, zb + p.ledge + 1, x, y));
            }
        }
        return finish(unionAll(parts).subtract(unionAll(cuts)), p, pockets, zb);
    },
};

// --- Pegs, on their own ---------------------------------------------------------------------------------------------

const peg = {
    title: 'Peg',
    defaults: { style: 'clip', stub: false, boardThickness: SKADIS.boardThickness }, // style: 'clip' | 'slide'
    mounts: () => [{ dc: 0, dr: 0, kind: 'tab' }],
    printRotation: SIDE,
    footprint: (p) => ({
        x0: -SKADIS.tab.width / 2, x1: SKADIS.tab.width / 2 + (p.style === 'slide' ? SLIDE.flangeWidth : 0),
        z0: SLOT_BOTTOM - (p.stub ? 0 : SKADIS.tab.lipDrop), z1: SLOT_BOTTOM + 10,
    }),
    solid: (p) => pegSolid(p.boardThickness, { stub: p.stub, style: p.style }),
};

export const ACCESSORIES = { hook, shelf, bin, holder, peg };

/** The separate pegs an accessory needs: { peg: n, stub: n } (of its mount style: clip or slide-in). */
export function pegsNeeded(type, params) {
    const mounts = ACCESSORIES[type].mounts({ ...ACCESSORIES[type].defaults, ...params });
    return { peg: mounts.filter((m) => m.kind === 'peg').length, stub: mounts.filter((m) => m.kind === 'stub').length };
}

