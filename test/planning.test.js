// The planning algorithms are plain arithmetic: no WebAssembly needed. Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasSlot, SKADIS } from '../src/geometry/spec.js';
import { fitLength, overlaps, seamHeight, splitAxis } from '../src/geometry/planning.js';

test('the lattice: slots 40 mm apart in a row, rows shifted by 20 mm', () => {
    assert.equal(hasSlot(0, 0), true);
    assert.equal(hasSlot(1, 0), false);
    assert.equal(hasSlot(2, 0), true);
    assert.equal(hasSlot(1, 1), true);
    assert.equal(hasSlot(-1, 1), true); // negative positions work too
});

test('fitLength: 20 mm cells in a length, with a margin at each end', () => {
    assert.equal(fitLength(500, 5), 24);   // 490 / 20
    assert.equal(fitLength(250, 5), 12);
});

test('splitAxis: even pieces of at least 2 cells', () => {
    assert.deepEqual(splitAxis(24, 5, 5, 252.5, 20, 2), [12, 12]);
    assert.deepEqual(splitAxis(25, 5, 5, 252.5, 20, 2), [8, 9, 8]); // the unpadded middle piece gets the extra cell
    assert.deepEqual(splitAxis(12, 5, 5, 0), [12]); // no limit
});

test('the wavy seam keeps at least 12.5 mm between every slot end and the seam', () => {
    const half = SKADIS.slot.length / 2;
    for (let r = -3; r < 6; r++) {
        for (let c = -3; c < 6; c++) {
            const z = seamHeight(c, r);
            // Every slot of this column, near the seam
            for (let rr = r - 3; rr <= r + 3; rr++) {
                if (!hasSlot(c, rr)) continue;
                const centre = rr * SKADIS.pitch;
                const gap = Math.abs(centre - z) - half;
                assert.ok(gap >= 12.5 - 1e-9, `column ${c}, seam ${r}, slot row ${rr}: ${gap} mm`);
            }
        }
    }
});

test('overlaps: rectangles that touch with a gap overlap', () => {
    const a = { x0: 0, z0: 0, x1: 10, z1: 10 };
    assert.equal(overlaps(a, { x0: 11, z0: 0, x1: 20, z1: 10 }), false);
    assert.equal(overlaps(a, { x0: 11, z0: 0, x1: 20, z1: 10 }, 2), true);
    assert.equal(overlaps(a, { x0: 5, z0: 5, x1: 20, z1: 20 }), true);
});
