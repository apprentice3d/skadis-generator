// The planning algorithms: plain arithmetic on the slot lattice, with no geometry, so they're easy to test.
//
//   fitLength()   how many 20 mm lattice columns (or rows) fit in a length, keeping a margin
//   splitAxis()   how to cut a run of columns (or rows) into pieces that fit on the printer's bed
//   seamHeight()  where the wavy horizontal seam between two rows of pieces runs, column by column
//   canPlace()    whether an accessory fits on the wall: on real slots, and clear of the others

import { SKADIS, hasSlot } from './spec.js';

/** How many lattice cells of `pitch` mm fit in `length` mm with `margin` mm at each end. */
export function fitLength(length, margin, pitch = SKADIS.pitch) {
    return Math.max(0, Math.floor((length - 2 * margin) / pitch + 1e-9));
}

/**
 * Split `cells` cells into the fewest pieces that each fit in `maxLength` mm, as evenly as possible, with at least
 * `minCells` per piece. The first piece also carries `padStart` mm, and the last one `padEnd` mm.
 * Returns the number of cells of each piece, e.g. splitAxis(25, 0, 0, 256, 20) -> [9, 8, 8].
 *
 * For k pieces, each piece has a capacity: the cells that fit with its padding. If the capacities add up to the
 * cells, we "pour" the cells one at a time into the emptiest piece that still has room (ties go to the pieces without
 * padding, so the padded ends get the smaller share).
 */
export function splitAxis(cells, padStart, padEnd, maxLength, pitch = SKADIS.pitch, minCells = 1) {
    if (!(maxLength > 0)) return [cells];
    for (let k = 1; k <= Math.max(1, Math.floor(cells / minCells)); k++) {
        const padding = Array.from({ length: k }, (_, i) => (i === 0 ? padStart : 0) + (i === k - 1 ? padEnd : 0));
        const capacity = padding.map((pad) => Math.floor((maxLength - pad) / pitch + 1e-9));
        if (capacity.some((c) => c < minCells)) continue;
        if (capacity.reduce((a, b) => a + b, 0) < cells) continue;

        const sizes = new Array(k).fill(0);
        for (let n = 0; n < cells; n++) {
            let best = -1;
            for (let i = 0; i < k; i++) {
                if (sizes[i] >= capacity[i]) continue;
                if (best < 0 || sizes[i] < sizes[best] || (sizes[i] === sizes[best] && padding[i] < padding[best])) best = i;
            }
            sizes[best]++;
        }
        if (sizes.some((s) => s < minCells)) continue;
        return sizes;
    }
    throw new Error(`The board can't be cut into pieces of ${maxLength} mm: increase the print size`);
}

/**
 * The wavy seam between row r - 1 and row r, at column c: its height in mm.
 *
 * A straight seam between two rows would pass 2.5 mm from the ends of the slots. So the seam steps around them:
 * in a column where row r - 1 has a slot, the seam runs higher, at row r's height (where that column has no slot);
 * in the other columns it runs lower, at row r - 1's height. It changes height halfway between two columns, 10 mm
 * from the slots' centres. Every slot then keeps 12.5 mm of material above and below, and 7.5 mm at the sides.
 */
export function seamHeight(c, r) {
    return (hasSlot(c, r - 1) ? r : r - 1) * SKADIS.pitch;
}

/** The axis-aligned rectangles { x0, z0, x1, z1 } overlap. */
export function overlaps(a, b, gap = 0) {
    return a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.z0 < b.z1 + gap && b.z0 < a.z1 + gap;
}
