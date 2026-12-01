// How accessories hang on the board. Every mount is the same side profile (in the y-z plane, at a slot):
//
//   - a TAB through the slot, resting on the slot's bottom (5 mm high, 4.4 mm wide in a 5 mm slot)
//   - a LIP behind the board, hanging 6 mm below the slot, so the tab can't pull out
//
// To hang an accessory, lift it 6 mm, push the tabs through the slots, and let it drop: the lips go behind the board.
//
// The lip hangs in mid-air when a part is printed upright. Hooks print on their side, so their tab is built in and
// prints perfectly. Upright parts (shelves, bins, holders) have three mount styles to choose from:
//
//   - 'clip':    a small separate peg, printed on its side, with a shank pressed into a pocket in the back plate
//   - 'slide':   a separate peg with a half-T head. The pegs hang on the board first; the part is pushed onto their
//                heads through windows, and drops 11 mm into T-channels. The top of a channel is a stop that rests
//                on the head: the part's own weight locks it, no press fit and no glue.
//   - 'builtin': the tabs and lips are part of the accessory, printed upright, with a break-away support column
//                under each lip (0.2 mm below it, so it snaps off)
//
// Coordinates: the wall frame, with the anchor slot's centre at x = 0, z = 0 and the board's front at y = 0.

import { SKADIS, SLOT_BOTTOM } from './spec.js';
import { box, extrudeProfile, hull, rect, union2D } from './shapes.js';

export const MOUNT_STYLES = ['clip', 'slide', 'builtin'];

export const PEG = Object.freeze({
    shankDepth: 5,          // how deep the peg's shank goes into the accessory
    shankHeight: 10,        // from the slot's bottom up
    fit: 0.15,              // mm of play around the shank in its pocket: a firm press fit
    bossWall: 1.6,          // material around the pocket
});

/** The slide-in peg's head: a neck behind the tab, and a flange to one side (+x) that the T-channel holds. */
export const SLIDE = Object.freeze({
    neck: 2,                // from the board's face into the part: the neck, 4.4 mm wide like the tab
    flange: 2.5,            // then the flange, deeper in the part...
    flangeWidth: 2.5,       // ...reaching 2.5 mm past the tab on the +x side only, so the peg prints flat on its side
    height: 10,             // the head, from the slot's bottom up
    fit: 0.2,               // play in the channel: a sliding fit
    drop: 11,               // the entry window under each channel: the part goes on 11 mm higher, then drops
});

/** Under each built-in lip: the gap to its break-away support (one 0.2 mm layer). */
export const SUPPORT_GAP = 0.2;

const HALF = SKADIS.tab.width / 2;
const HEAD_DEPTH = SLIDE.neck + SLIDE.flange;

/** The top of a back plate that carries mounts: above the shank and its pocket's wall. */
export const PLATE_TOP = SLOT_BOTTOM + PEG.shankHeight + PEG.fit + PEG.bossWall + 1.4; // 6 mm

/** How far below its slot's centre a mount needs the back plate to reach: its pocket and boss, or its tab. */
export function mountBottom(style) {
    if (style === 'slide') return SLOT_BOTTOM - SLIDE.drop - SLIDE.fit - PEG.bossWall;
    if (style === 'builtin') return SLOT_BOTTOM - SKADIS.tab.lipDrop - 2.5; // the lip, and room for its support
    return SLOT_BOTTOM - PEG.fit - PEG.bossWall;
}

/** The shortest back plate a mount style allows (the part's bottom must stay below the mount). */
export const minBack = (style) => Math.ceil(PLATE_TOP - mountBottom(style));

/** The tab and the lip, as 2D rectangles of the side profile. `stub`: a tab only, for an anti-tilt peg. */
export function mountProfile(boardThickness = SKADIS.boardThickness, { stub = false } = {}) {
    const { height, clearance, lipThickness, lipDrop } = SKADIS.tab;
    const back = boardThickness + clearance;
    const shapes = [rect(-0.01, SLOT_BOTTOM, stub ? boardThickness - 0.5 : back + 0.01, SLOT_BOTTOM + height)];
    if (!stub) shapes.push(rect(back, SLOT_BOTTOM - lipDrop, back + lipThickness, SLOT_BOTTOM + height));
    return shapes;
}

/** A separate peg, in the wall frame at its slot: shank + tab + lip (or + tab only, for a stub). */
export function pegSolid(boardThickness, { stub = false, style = 'clip' } = {}) {
    const depth = style === 'slide' ? HEAD_DEPTH : PEG.shankDepth;
    const height = style === 'slide' ? SLIDE.height : PEG.shankHeight;
    const shank = rect(-depth, SLOT_BOTTOM, 0, SLOT_BOTTOM + height);
    const profile = roundProfile(union2D([shank, ...mountProfile(boardThickness, { stub })]), 0.5);
    const peg = extrudeProfile(profile, -HALF, HALF);
    if (style !== 'slide') return peg;
    // The flange: on the +x side only. Printed on its side (x up, the -x face on the bed), it stands on the neck
    return peg.add(box(HALF - 0.01, -HEAD_DEPTH, SLOT_BOTTOM, HALF + SLIDE.flangeWidth, -SLIDE.neck, SLOT_BOTTOM + SLIDE.height));
}

/**
 * The cut in the back plate for a separate peg at a slot position (x, z), open to the board:
 *   clip:  a blind pocket for the shank
 *   slide: a T-channel for the head, closed at the top (the stop), with an entry window under it
 */
export function pegPocket(x, z, style = 'clip') {
    if (style === 'slide') {
        const f = SLIDE.fit, b = z + SLOT_BOTTOM, top = b + SLIDE.height;
        const left = x - HALF - f, right = x + HALF + SLIDE.flangeWidth + f, back = -HEAD_DEPTH - f;
        return [
            box(left, back, b, x + HALF + f, 0.01, top),                      // the neck's channel (the stop is its top)
            box(left, back, b, right, -SLIDE.neck + f, top),                  // the flange's channel, behind a 1.8 mm strip
            box(left, back, b - SLIDE.drop, right, 0.01, b + 0.01),           // the window: the head goes in here
        ];
    }
    const w = HALF + PEG.fit;
    return [box(x - w, -PEG.shankDepth - PEG.fit - 0.3, z + SLOT_BOTTOM - PEG.fit, x + w, 0.01, z + SLOT_BOTTOM + PEG.shankHeight + PEG.fit)];
}

/** A block around a pocket, so a thin back plate still holds the peg. In front of the plate (inside the part). */
export function pegBoss(x, z, style = 'clip') {
    const extra = PEG.bossWall + 1;
    if (style === 'slide') {
        return box(x - HALF - SLIDE.fit - extra, -HEAD_DEPTH - SLIDE.fit - PEG.bossWall, z + mountBottom('slide'),
            x + HALF + SLIDE.flangeWidth + SLIDE.fit + extra, 0, z + PLATE_TOP);
    }
    const w = HALF + PEG.fit + extra;
    return box(x - w, -PEG.shankDepth - PEG.fit - PEG.bossWall, z + mountBottom('clip'), x + w, 0, z + PLATE_TOP);
}

/**
 * A built-in mount at (x, z), for an upright part: the tab and lip (or a stub), joined to the back plate.
 * A stub's underside slopes at 45°, so it prints upright without support; it only stops the part from twisting.
 */
export function builtInMount(x, z, boardThickness, { stub = false } = {}) {
    const root = rect(-0.6, SLOT_BOTTOM - 2, 0, SLOT_BOTTOM + 7); // inside the back plate: the fillets join it smoothly
    let shapes;
    if (stub) {
        const l = boardThickness - 0.5;
        shapes = [root, [[-0.01, SLOT_BOTTOM], [l, SLOT_BOTTOM + l], [l, SLOT_BOTTOM + 8], [-0.01, SLOT_BOTTOM + 8]]];
    } else {
        shapes = [root, ...mountProfile(boardThickness)];
    }
    return extrudeProfile(roundProfile(union2D(shapes), 0.5), x - HALF, x + HALF).translate([0, 0, z]);
}

/**
 * The break-away support under a built-in lip at (x, z), standing on the bed at `bedZ`: a tapered column behind the
 * board's position, one layer below the lip. The tab then bridges the 5.4 mm from the back plate to the lip.
 */
export function lipSupport(x, z, boardThickness, bedZ) {
    const { clearance, lipThickness, lipDrop } = SKADIS.tab;
    const y0 = boardThickness + clearance;
    const top = z + SLOT_BOTTOM - lipDrop - SUPPORT_GAP;
    const corners = (x0, x1, y1, z0, z1) => [x0, x1].flatMap((a) => [y0, y1].flatMap((b) => [z0, z1].map((c) => [a, b, c])));
    const foot = Math.min(4, (top - bedZ) / 2);
    return hull([
        ...corners(x - 5, x + 5, y0 + lipThickness + 6, bedZ, bedZ + foot), // a wide foot on the bed
        ...corners(x - HALF, x + HALF, y0 + lipThickness, top - 0.4, top),  // just the lip's footprint at the top
    ]);
}

/** Round a profile's corners: convex ones by shrinking then growing, concave ones by growing then shrinking. */
export function roundProfile(profile, r) {
    return profile.offset(-r, 'Round', 2, 16).offset(2 * r, 'Round', 2, 16).offset(-r, 'Round', 2, 16);
}
