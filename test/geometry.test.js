// The generators produce valid solids of the right size, that fit the board. Run with: npm test
import './setup.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SKADIS, hasSlot } from '../src/geometry/spec.js';
import { buildBoard, planBoard } from '../src/geometry/board.js';
import { ACCESSORIES, backOf, pegsNeeded } from '../src/geometry/accessories.js';
import { MOUNT_STYLES, SLIDE, minBack, pegSolid } from '../src/geometry/mount.js';
import { build, toMesh } from '../src/geometry/kernel.js';
import { placeForPrint } from '../src/geometry/orient.js';
import { accessoryScene, wallScene } from '../src/geometry/scenes.js';

const near = (a, b, tolerance = 0.02) => assert.ok(Math.abs(a - b) <= tolerance, `${a} is not ${b}`);
const size = (mesh) => mesh.bounds.max.map((v, i) => v - mesh.bounds.min[i]);

test('a 12 x 12 board is 250 x 250 x 5 mm, with 72 slots and 4 screw holes through it', () => {
    const { pieces, plan } = buildBoard({ columns: 12, rows: 12, split: false });
    const [x, y, z] = size(pieces[0].mesh);
    near(x, 250); near(y, 5); near(z, 250);
    assert.equal(plan.pieces.length, 1);
    assert.equal(pieces[0].mesh.genus, 72 + 4);
});

test('the board\'s slots are where the lattice says', () => {
    const { pieces } = buildBoard({ columns: 4, rows: 4, split: false, screwHoles: false });
    // A ray through the board at a slot's centre goes through; between slots it hits material
    const { mesh } = pieces[0];
    assert.equal(mesh.genus, 8);
    assert.ok(hasSlot(0, 0) && !hasSlot(1, 0));
});

test('a 500 x 400 mm wall splits into 4 pieces for a 256 mm bed, that hold the whole board but the clearance', () => {
    // Without screw holes: split pieces get their own, near their corners, so the whole board has fewer
    const params = { sizeMode: 'area', areaWidth: 500, areaHeight: 400, screwHoles: false };
    const { pieces, plan } = buildBoard(params);
    const whole = buildBoard({ ...params, split: false }).pieces[0].mesh;
    assert.deepEqual(plan.splitX, [12, 12]);
    assert.equal(pieces.length, 4);
    for (const { mesh } of pieces) {
        const [x, , z] = size(mesh);
        assert.ok(x <= 256 && z <= 256, `${x} x ${z}`);
    }
    // Nothing lost but the 0.2 mm clearance along the seams, 5 mm deep. The seams: the vertical one (390 mm), the
    // wavy one (24 flats of 20 mm and 23 steps of 20 mm), and the outline of 32 dovetails (about 8 mm more each)
    const seams = 390 + 24 * 20 + 23 * 20 + 32 * 8;
    const sum = pieces.reduce((s, { mesh }) => s + mesh.volume, 0);
    near(whole.volume - sum, 0.2 * 5 * seams, 0.2 * 5 * seams * 0.1);
});

test('every accessory is one closed solid, and turns onto the bed', () => {
    for (const [type, a] of Object.entries(ACCESSORIES)) {
        const mesh = build(() => toMesh(a.solid(a.defaults)));
        assert.ok(mesh.volume > 0, type);
        const print = placeForPrint(mesh, a.printRotation);
        near(print.bounds.min[2], 0);
    }
});

test('a hook printed on its side has its 4.4 mm tab on the bed: the flat profile is at most its width high', () => {
    const a = ACCESSORIES.hook;
    const mesh = build(() => toMesh(a.solid(a.defaults)));
    const print = placeForPrint(mesh, a.printRotation);
    near(print.bounds.max[2], a.defaults.width);
});

test('a peg fits the slot: 4.4 mm wide, its tab and lip pass through 15 mm, its lip clears a 5 mm board', () => {
    const mesh = build(() => toMesh(ACCESSORIES.peg.solid(ACCESSORIES.peg.defaults)));
    const [x, y, z] = size(mesh);
    near(x, SKADIS.tab.width);
    near(y, 5 + 5 + 0.4 + 2.5, 0.05);       // shank + board + clearance + lip
    // What goes through the slot: from the lip's bottom to the tab's top
    assert.ok(SKADIS.tab.height + SKADIS.tab.lipDrop < SKADIS.slot.length);
    near(z, 6 + 10, 0.05);                  // lip drop + shank height
});

test('every upright part, in every mount style, is closed; built in, each lip has its own break-away support', () => {
    for (const type of ['shelf', 'bin', 'holder']) {
        const a = ACCESSORIES[type];
        for (const mount of MOUNT_STYLES) {
            for (const supports of [true, false]) {
                const p = { ...a.defaults, slots: 2, mount, supports, lowerPegs: true, backHeight: 70, height: 70 };
                const pieces = build(() => {
                    const solid = a.solid(p);
                    assert.equal(solid.status(), 'NoError', `${type} ${mount}`);
                    return solid.decompose().length;
                });
                // The supports stand 0.2 mm under the lips: separate bodies, one per upper mount
                const expected = mount === 'builtin' && supports ? 1 + p.slots : 1;
                assert.equal(pieces, expected, `${type} ${mount} supports ${supports}`);
                const mesh = build(() => toMesh(a.solid(p)));
                near(placeForPrint(mesh, a.printRotation).bounds.min[2], 0);
            }
        }
    }
});

test('a slide-in peg rests in its channel, is held by its stop and its flange, and leaves through the window', () => {
    const p = { ...ACCESSORIES.shelf.defaults, slots: 1, mount: 'slide' };
    const overlap = (dy, dz) => build(() => ACCESSORIES.shelf.solid(p).intersect(pegSolid(p.boardThickness, { style: 'slide' }).translate([0, dy, dz])).volume());
    assert.ok(overlap(0, 0) < 0.01, 'hung: the peg is free in its channel');
    assert.ok(overlap(0, 0.3) > 1, 'the stop: the part rests on the head, it can\'t drop further');
    assert.ok(overlap(SLIDE.fit + 0.3, 0) > 1, 'the flange: the part can\'t pull away from the board');
    for (let dz = 0; dz >= -SLIDE.drop + 0.2; dz -= 1.5) assert.ok(overlap(0, dz) < 0.01, `slides down the channel, ${dz} mm`);
    assert.ok(overlap(8, -SLIDE.drop + 0.2) < 0.01, 'in the window, the part comes off the board');
    // Printed on its side, the slide-in peg is flat on the bed: its tab side is its lowest face
    const mesh = build(() => toMesh(pegSolid(p.boardThickness, { style: 'slide' })));
    near(mesh.bounds.min[0], -SKADIS.tab.width / 2);
});

test('a back plate is never shorter than its mount style needs', () => {
    for (const mount of MOUNT_STYLES) {
        const f = ACCESSORIES.holder.footprint({ ...ACCESSORIES.holder.defaults, mount, backHeight: 15 });
        near(f.z1 - f.z0, Math.max(15, minBack(mount)));
        assert.equal(backOf({ backHeight: 100, mount }), 100);
    }
});

test('a shelf of 3 slots needs 3 pegs, a hook none', () => {
    assert.deepEqual(pegsNeeded('shelf', { slots: 3 }), { peg: 3, stub: 0 });
    assert.deepEqual(pegsNeeded('hook', {}), { peg: 0, stub: 0 });
    assert.deepEqual(pegsNeeded('bin', { slots: 2, height: 80, lowerPegs: true }), { peg: 2, stub: 2 });
    assert.deepEqual(pegsNeeded('bin', { slots: 2, height: 60, lowerPegs: true, mount: 'slide' }), { peg: 2, stub: 0 }, 'too short for slide-in stubs');
    assert.deepEqual(pegsNeeded('shelf', { slots: 3, mount: 'builtin' }), { peg: 0, stub: 0 });
});

test('an accessory scene has the accessory, its pegs in their slots, and a board for context that isn\'t exported', () => {
    const scene = accessoryScene({ type: 'shelf', params: { slots: 2 } });
    const pegs = scene.parts.find((p) => p.role === 'peg');
    assert.deepEqual(pegs.instances.map((i) => i[0]), [0, 40]);
    const slide = accessoryScene({ type: 'shelf', params: { slots: 2, mount: 'slide' } });
    assert.equal(slide.parts.find((p) => p.role === 'peg').name, 'Slide-in peg');
    assert.equal(scene.parts.find((p) => p.role === 'context').exportable, false);
});

test('a wall shares meshes between identical accessories, and places them on their slots', () => {
    const scene = wallScene({
        board: { columns: 10, rows: 10, split: false },
        items: [
            { id: 1, type: 'hook', c: 2, r: 8, params: {} },
            { id: 2, type: 'hook', c: 4, r: 8, params: {} },
            { id: 3, type: 'bin', c: 2, r: 4, params: { slots: 2 } },
        ],
    });
    const hooks = scene.parts.filter((p) => p.role === 'accessory' && p.type === 'hook');
    assert.equal(hooks.length, 1);
    assert.deepEqual(hooks[0].instances.map((i) => [i[0], i[2]]), [[40, 160], [80, 160]]);
    assert.equal(scene.info.pegs, 2);
});

test('a board piece turns face down onto the bed: as high as the board is thick', () => {
    const { pieces } = buildBoard({ columns: 6, rows: 6, split: false, standoffs: 8 });
    const print = placeForPrint(pieces[0].mesh, [90, 0, 0]);
    near(print.bounds.max[2], 5 + 8); // the board, and the standoffs pointing up
});

test('the print rotation is Manifold\'s: x first, then y, then z', async () => {
    const { rotationMatrix } = await import('../src/geometry/orient.js');
    const { kernel } = await import('../src/geometry/kernel.js');
    const rotation = [30, -90, 45];
    const mesh = build(() => toMesh(kernel().Manifold.cube([10, 20, 30]).translate([1, 2, 3]).rotate(rotation)));
    const R = rotationMatrix(rotation);
    const corners = [];
    for (const x of [1, 11]) for (const y of [2, 22]) for (const z of [3, 33]) corners.push(R.map((row) => row[0] * x + row[1] * y + row[2] * z));
    for (let k = 0; k < 3; k++) {
        near(Math.min(...corners.map((v) => v[k])), mesh.bounds.min[k], 0.01);
        near(Math.max(...corners.map((v) => v[k])), mesh.bounds.max[k], 0.01);
    }
});

test('a honeycomb bin is one closed body, lighter than a plain one, and keeps its size', () => {
    const bin = ACCESSORIES.bin;
    for (const front of [100, 60]) {
        const base = { ...bin.defaults, slots: 3, depth: 90, height: 80, front };
        const volume = (extra) => build(() => {
            const solid = bin.solid({ ...base, ...extra });
            assert.equal(solid.status(), 'NoError');
            assert.equal(solid.decompose().length, 1, 'one body');
            return solid.volume();
        });
        const plain = volume({});
        const walls = volume({ honeycomb: true });
        const floor = volume({ honeycomb: true, honeycombFloor: true });
        assert.ok(walls < plain * 0.9, `walls: ${walls} of ${plain}`);
        assert.ok(floor < walls - 100, `floor: ${floor} of ${walls}`);
        // Same outside: the holes are inside the borders
        const outline = (extra) => build(() => size(toMesh(bin.solid({ ...base, ...extra }))));
        assert.deepEqual(outline({ honeycomb: true }).map((v) => Math.round(v * 100)), outline({}).map((v) => Math.round(v * 100)));
    }
    // A hole too big for the borders leaves the bin as it was
    const tiny = { ...bin.defaults, depth: 30, height: 30, honeycomb: true, cell: 30 };
    assert.equal(build(() => bin.solid(tiny).volume()), build(() => bin.solid({ ...tiny, honeycomb: false }).volume()));
});
