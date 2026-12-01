// Scenes: what each page shows and exports. A scene is a list of parts, each a mesh (in the wall frame) with one or
// more placements ("instances"), and how to turn it for printing:
//
//   { parts: [{ key, name, role, mesh, instances: [[x, y, z]], ids, print: [rx, ry, rz], exportable }], info }
//
// Meshes are cached by their parameters: moving an accessory on the wall rebuilds nothing, and changing one rebuilds
// only that one.

import { SKADIS } from './spec.js';
import { build, toMesh } from './kernel.js';
import { BOARD_DEFAULTS, buildBoard } from './board.js';
import { ACCESSORIES } from './accessories.js';

const cache = new Map();
const CACHE_SIZE = 120;

function cached(key, make) {
    if (cache.has(key)) {
        const value = cache.get(key);
        cache.delete(key);
        cache.set(key, value);
        return value;
    }
    const value = make();
    cache.set(key, value);
    if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value);
    return value;
}

const BOARD_PRINT = [90, 0, 0]; // front face down on the bed, standoffs up

export function boardScene(params, gap = 4) {
    const p = { ...BOARD_DEFAULTS, ...params };
    const key = 'board:' + JSON.stringify(Object.keys(BOARD_DEFAULTS).map((k) => p[k]));
    const { plan, pieces } = cached(key, () => buildBoard(p));
    const split = pieces.length > 1;
    const parts = pieces.map(({ piece, mesh }, i) => ({
        key: `${key}#${i}`,
        name: split ? `Board piece ${piece.index[0] + 1}-${piece.index[1] + 1}` : `Board ${plan.columns}x${plan.rows}`,
        role: 'board',
        mesh,
        // Split pieces are drawn apart, so the seams show
        instances: [[piece.index[0] * gap, 0, piece.index[1] * gap]],
        print: BOARD_PRINT,
    }));
    return {
        parts,
        plan,
        info: {
            width: plan.width, height: plan.height, thickness: p.thickness + p.standoffs,
            columns: plan.columns, rows: plan.rows, pieces: pieces.length,
            slots: countSlots(plan),
            volume: pieces.reduce((s, x) => s + x.mesh.volume, 0),
            triangles: pieces.reduce((s, x) => s + x.mesh.triangles, 0),
        },
    };
}

function countSlots(plan) {
    let n = 0;
    for (let c = 0; c < plan.columns; c++) for (let r = 0; r < plan.rows; r++) if ((c + r) % 2 === 0) n++;
    return n;
}

/** One accessory mesh, cached by its type and parameters. */
function accessoryPart(type, params) {
    const a = ACCESSORIES[type];
    const p = { ...a.defaults, ...params };
    const key = `${type}:` + JSON.stringify(Object.keys(a.defaults).map((k) => p[k]));
    const mesh = cached(key, () => build(() => toMesh(a.solid(p))));
    return { key, p, mesh, a };
}

function pegPart(kind, style, boardThickness) {
    const p = { stub: kind === 'stub', style: style === 'slide' ? 'slide' : 'clip', boardThickness };
    const { key, mesh } = accessoryPart('peg', p);
    return { key, mesh, name: accessoryName('peg', p), role: 'peg', print: ACCESSORIES.peg.printRotation, instances: [], ids: [] };
}

export function accessoryName(type, p) {
    switch (type) {
        case 'hook': return `Hook ${p.style} ${p.style === 'U' ? p.cradle : p.reach} mm`;
        case 'shelf': return `Shelf ${p.slots} slots x ${p.depth} mm`;
        case 'bin': return `Bin ${p.slots} slots ${p.depth}x${p.height} mm`;
        case 'holder': return `Holder ${p.slots} slots, ${p.holes * p.holeRows} holes`;
        case 'peg': return p.style === 'slide' ? (p.stub ? 'Slide-in stub' : 'Slide-in peg') : p.stub ? 'Stub peg' : 'Clip peg';
        default: return type;
    }
}

/**
 * One accessory, with its pegs in place and a patch of board behind it for context (not exported). The anchor slot
 * is at the origin.
 */
export function accessoryScene({ type, params }) {
    const { key, p, mesh, a } = accessoryPart(type, params);
    const parts = [{ key, name: accessoryName(type, p), role: 'accessory', mesh, instances: [[0, 0, 0]], print: a.printRotation }];
    addPegs(parts, type, p, 0, 0, null);
    parts.push(contextBoard(a.footprint(p), p.boardThickness));
    const f = a.footprint(p);
    return {
        parts,
        info: {
            width: mesh.bounds.max[0] - mesh.bounds.min[0], depth: mesh.bounds.max[1] - mesh.bounds.min[1], height: mesh.bounds.max[2] - mesh.bounds.min[2],
            footprint: f, volume: parts.filter((x) => x.role !== 'context').reduce((s, x) => s + x.mesh.volume * x.instances.length, 0),
            pegs: parts.filter((x) => x.role === 'peg').reduce((s, x) => s + x.instances.length, 0),
            triangles: mesh.triangles,
        },
    };
}

// The separate pegs of an accessory anchored at lattice (c, r): one part per kind, an instance per mount
function addPegs(parts, type, p, c, r, id) {
    for (const m of ACCESSORIES[type].mounts(p)) {
        if (m.kind === 'tab') continue;
        const made = pegPart(m.kind, m.style, p.boardThickness);
        let part = parts.find((x) => x.key === made.key);
        if (!part) {
            part = made;
            parts.push(part);
        }
        part.instances.push([(c + m.dc) * SKADIS.pitch, 0, (r + m.dr) * SKADIS.pitch]);
        part.ids.push(id);
    }
}

// A small board behind an accessory, to show how it hangs. Its lattice is placed on the global one (same parity).
function contextBoard(f, thickness) {
    let c0 = Math.floor((f.x0 - 10) / SKADIS.pitch) - 1;
    const r0 = Math.floor((f.z0 - 10) / SKADIS.pitch) - 1;
    if ((c0 + r0) % 2 !== 0) c0 -= 1;
    const c1 = Math.ceil((f.x1 + 10) / SKADIS.pitch) + 1;
    const r1 = Math.ceil((f.z1 + 10) / SKADIS.pitch) + 1;
    const board = boardScene({ columns: c1 - c0 + 1, rows: r1 - r0 + 1, split: false, screwHoles: false, margin: 2, thickness });
    return { ...board.parts[0], key: `context:${board.parts[0].key}`, role: 'context', exportable: false, instances: [[c0 * SKADIS.pitch, 0, r0 * SKADIS.pitch]] };
}

/**
 * The wall planner: a board, and accessories hung on its slots. `layout.items` is a list of
 * { id, type, c, r, params }, where (c, r) is the lattice position of the accessory's anchor slot.
 */
export function wallScene(layout) {
    const board = boardScene(layout.board, 0);
    const parts = [...board.parts];
    const groups = new Map();
    for (const item of layout.items) {
        const { key, p, mesh, a } = accessoryPart(item.type, item.params);
        if (!groups.has(key)) {
            groups.set(key, { key, name: accessoryName(item.type, p), role: 'accessory', type: item.type, mesh, instances: [], ids: [], print: a.printRotation });
        }
        const g = groups.get(key);
        g.instances.push([item.c * SKADIS.pitch, 0, item.r * SKADIS.pitch]);
        g.ids.push(item.id);
    }
    parts.push(...groups.values());
    const pegs = [];
    for (const item of layout.items) {
        const a = ACCESSORIES[item.type];
        addPegs(pegs, item.type, { ...a.defaults, ...item.params }, item.c, item.r, item.id);
    }
    parts.push(...pegs);
    return {
        parts,
        plan: board.plan,
        info: {
            ...board.info,
            items: layout.items.length,
            pegs: pegs.reduce((s, x) => s + x.instances.length, 0),
            volume: parts.reduce((s, x) => s + x.mesh.volume * x.instances.length, 0),
            triangles: parts.reduce((s, x) => s + x.mesh.triangles * x.instances.length, 0),
        },
    };
}
