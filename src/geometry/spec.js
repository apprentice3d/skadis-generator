// The IKEA Skadis pegboard, as numbers. Every generator reads its dimensions from here, so the parts fit real Skadis
// boards and each other. Measured on a printed Skadis board and checked against the IKEA board's pattern.
//
// The wall frame, used by every part: x to the right, z up, and y into the wall. The board's FRONT face is the plane
// y = 0, its back is y = board thickness, and accessories stand in front of it, at y < 0.
//
// The slot lattice: slot centres sit on a 20 mm grid, at (20 c, 20 r) for every column c and row r where c + r is
// even. So in a row the slots are 40 mm apart, rows are 20 mm apart, and every other row is shifted by 20 mm.

export const SKADIS = Object.freeze({
    pitch: 20,              // the lattice: 20 mm between columns, and between rows
    slot: Object.freeze({
        width: 5,           // a slot is a vertical 5 x 15 mm stadium (rounded ends)
        length: 15,
        chamfer: 0.5,       // on both faces of a printed board: no elephant foot, easier to hook in
    }),
    boardThickness: 5,      // IKEA's boards are 5 mm; so are ours, by default
    // The part of an accessory that goes through a slot
    tab: Object.freeze({
        width: 4.4,         // across the 5 mm slot: 0.3 mm of play on each side
        height: 5,          // the tab rests on the bottom of the slot
        clearance: 0.4,     // between the board's back and the lip
        lipThickness: 2.5,
        lipDrop: 6,         // how far the lip hangs behind the board, under the slot
    }),
});

/** True when the lattice position (column c, row r) has a slot. */
export function hasSlot(c, r) {
    return (((c + r) % 2) + 2) % 2 === 0;
}

/** The centre of the slot or lattice position (c, r), in mm. */
export function latticePoint(c, r) {
    return [c * SKADIS.pitch, r * SKADIS.pitch];
}

/** The bottom of a slot, relative to its centre: where a tab rests. */
export const SLOT_BOTTOM = -SKADIS.slot.length / 2;
