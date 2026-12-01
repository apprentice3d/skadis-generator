// The settings of each generator, as form fields (see form.js). Shared between the single-part pages and the planner.
import { lowerPegReach } from '../geometry/accessories.js';
import { minBack } from '../geometry/mount.js';

const boardThickness = { key: 'boardThickness', label: 'Board thickness', type: 'number', min: 3, max: 8, step: 0.1, unit: 'mm', hint: 'IKEA boards and our boards are 5 mm.' };
const slots = { key: 'slots', label: 'Width', type: 'int', min: 1, max: 6, unit: 'slots', hint: 'Slots along a row, 40 mm apart: one mount in each.' };
const MOUNT_HINTS = {
    clip: 'Separate pegs, pressed into pockets in the back. Glue is optional.',
    slide: 'Hang the pegs on the board first, then push the part onto them 11 mm higher and let it drop: its weight locks it.',
    builtin: 'One piece: the tabs are part of the back. Printed upright, with break-away supports under the lips.',
};
const mount = { key: 'mount', label: 'Mount', type: 'choice', options: [['clip', 'Clip pegs'], ['slide', 'Slide-in pegs'], ['builtin', 'Built in']], hint: (v) => `${MOUNT_HINTS[v.mount]} Needs ${minBack(v.mount)} mm of back.` };
const supports = { key: 'supports', label: 'Lip supports', type: 'bool', show: (v) => v.mount === 'builtin', hint: 'Columns 0.2 mm under the lips: snap them off after printing. Off: use your slicer’s supports.' };
const lowerPegs = { key: 'lowerPegs', label: 'Lower stubs', type: 'bool', hint: (v) => `Stubs in the slots 40 mm lower, against twisting. Needs ${lowerPegReach(v.mount)} mm of back.` };
const mountGroup = { title: 'Mount', fields: [mount, supports, lowerPegs] };

export const BOARD_SIZE_FIELDS = [
    { key: 'sizeMode', label: 'Size from', type: 'choice', options: [['lattice', 'Slots'], ['area', 'Wall area']] },
    { key: 'columns', label: 'Columns', type: 'int', min: 2, max: 60, unit: '× 20 mm', show: (v) => v.sizeMode === 'lattice', hint: 'Every other column has a slot in each row.' },
    { key: 'rows', label: 'Rows', type: 'int', min: 2, max: 60, unit: '× 20 mm', show: (v) => v.sizeMode === 'lattice' },
    { key: 'areaWidth', label: 'Wall width', type: 'number', min: 50, max: 1500, sliderMax: 1000, step: 1, unit: 'mm', show: (v) => v.sizeMode === 'area' },
    { key: 'areaHeight', label: 'Wall height', type: 'number', min: 50, max: 1500, sliderMax: 1000, step: 1, unit: 'mm', show: (v) => v.sizeMode === 'area' },
    { key: 'margin', label: 'Border', type: 'number', min: 2, max: 30, step: 0.5, unit: 'mm', hint: 'Plain board around the outer slots.' },
];

export const BOARD_BUILD_FIELDS = [
    { key: 'thickness', label: 'Thickness', type: 'number', min: 3, max: 8, step: 0.1, unit: 'mm', hint: 'Keep 5 mm for IKEA accessories.' },
    { key: 'screwHoles', label: 'Screw holes', type: 'bool', hint: 'Countersunk, near the corners of each piece.' },
    { key: 'standoffs', label: 'Standoffs', type: 'number', min: 0, max: 30, step: 1, unit: 'mm', show: (v) => v.screwHoles, hint: 'Spacers on the back, so the lips of the hooks clear the wall. 0 = none (use IKEA spacers).' },
];

export const BOARD_PRINT_FIELDS = [
    { key: 'split', label: 'Split for the printer', type: 'bool', hint: 'Cuts a board bigger than the bed (the printer settings, the gear in the header) into pieces that lock together.' },
    { key: 'connectors', label: 'Joints', type: 'choice', options: [['dovetail', 'Dovetails'], ['none', 'None']], show: (v) => v.split, hint: 'The wavy seams keep the pieces aligned; dovetails also stop them pulling apart.' },
    { key: 'jointClearance', label: 'Joint clearance', type: 'number', min: 0, max: 0.8, step: 0.05, unit: 'mm', show: (v) => v.split },
];

export const ACCESSORY_FIELDS = {
    hook: [
        {
            title: 'Hook', fields: [
                { key: 'style', label: 'Style', type: 'choice', options: [['J', 'J hook'], ['U', 'U cradle'], ['peg', 'Straight peg']] },
                { key: 'reach', label: 'Reach', type: 'number', min: 10, max: 150, step: 1, unit: 'mm', show: (v) => v.style !== 'U' },
                { key: 'tipHeight', label: 'Tip height', type: 'number', min: 0, max: 60, step: 1, unit: 'mm', show: (v) => v.style === 'J' },
                { key: 'cradle', label: 'Cradle diameter', type: 'number', min: 8, max: 120, step: 1, unit: 'mm', show: (v) => v.style === 'U', hint: 'For a cable, a hose, headphones.' },
                { key: 'angle', label: 'Tilt', type: 'int', min: 0, max: 45, step: 1, unit: '°', show: (v) => v.style === 'peg' },
                { key: 'thickness', label: 'Arm thickness', type: 'number', min: 3, max: 12, step: 0.5, unit: 'mm' },
                { key: 'width', label: 'Arm width', type: 'number', min: 4.4, max: 30, step: 0.2, unit: 'mm', hint: 'Printed on its side: the width is the print height.' },
                { key: 'anchor', label: 'Anchor stub', type: 'bool', hint: 'A stub in the slot 40 mm below: the hook can’t swing.' },
            ],
        },
        { title: 'Fit', collapsed: true, fields: [boardThickness] },
    ],
    shelf: [
        {
            title: 'Shelf', fields: [
                slots,
                { key: 'depth', label: 'Depth', type: 'number', min: 20, max: 250, sliderMax: 200, step: 1, unit: 'mm' },
                { key: 'backHeight', label: 'Back height', type: 'number', min: 20, max: 150, step: 1, unit: 'mm' },
                { key: 'floor', label: 'Shelf thickness', type: 'number', min: 2, max: 8, step: 0.2, unit: 'mm' },
                { key: 'lip', label: 'Front lip', type: 'number', min: 0, max: 60, step: 1, unit: 'mm' },
                { key: 'sides', label: 'Side lips', type: 'bool', show: (v) => v.lip > 0 },
                { key: 'gussets', label: 'Gussets', type: 'bool', hint: 'Triangles at both ends: much stiffer, still printable.' },
            ],
        },
        mountGroup,
        { title: 'Fit', collapsed: true, fields: [boardThickness] },
    ],
    bin: [
        {
            title: 'Bin', fields: [
                slots,
                { key: 'depth', label: 'Depth', type: 'number', min: 20, max: 200, step: 1, unit: 'mm' },
                { key: 'height', label: 'Height', type: 'number', min: 20, max: 200, step: 1, unit: 'mm' },
                { key: 'front', label: 'Front height', type: 'int', min: 20, max: 100, step: 5, unit: '%', hint: 'Under 100 %, the front slopes down: easier to reach in.' },
                { key: 'dividers', label: 'Dividers', type: 'int', min: 0, max: 10 },
                { key: 'wall', label: 'Wall thickness', type: 'number', min: 0.8, max: 4, step: 0.1, unit: 'mm' },
                { key: 'floor', label: 'Floor thickness', type: 'number', min: 0.8, max: 5, step: 0.1, unit: 'mm' },
            ],
        },
        {
            title: 'Honeycomb', collapsed: true, fields: [
                { key: 'honeycomb', label: 'Honeycomb walls', type: 'bool', hint: 'Hexagonal holes through the sides and the front: less plastic, less printing time. Small parts fall through: for tools and bulky things.' },
                { key: 'honeycombFloor', label: 'Honeycomb floor', type: 'bool', show: (v) => v.honeycomb },
                { key: 'cell', label: 'Hole size', type: 'number', min: 4, max: 30, step: 0.5, unit: 'mm', show: (v) => v.honeycomb, hint: 'Across the flats. Holes that don’t fit between the borders are left out.' },
                { key: 'rib', label: 'Rib width', type: 'number', min: 1.2, max: 6, step: 0.1, unit: 'mm', show: (v) => v.honeycomb, hint: 'The material between two holes. Three perimeters of a 0.4 mm nozzle: 1.2 mm.' },
                { key: 'border', label: 'Solid border', type: 'number', min: 4, max: 20, step: 0.5, unit: 'mm', show: (v) => v.honeycomb, hint: 'Left solid at the rim, the corners, the floor and around the pegs.' },
            ],
        },
        mountGroup,
        { title: 'Fit', collapsed: true, fields: [boardThickness] },
    ],
    holder: [
        {
            title: 'Holder', fields: [
                slots,
                { key: 'depth', label: 'Depth', type: 'number', min: 15, max: 150, step: 1, unit: 'mm' },
                { key: 'holes', label: 'Holes per row', type: 'int', min: 1, max: 20 },
                { key: 'holeRows', label: 'Rows of holes', type: 'int', min: 1, max: 4 },
                { key: 'diameter', label: 'Hole size', type: 'number', min: 2, max: 120, step: 0.5, unit: 'mm', hint: 'Screwdrivers 8 to 12 mm, a mug ring 80 mm. Clamped to what fits.' },
                { key: 'slotLength', label: 'Slot length', type: 'number', min: 0, max: 100, step: 1, unit: 'mm', hint: 'Above 0, the holes are slots: for pliers and scissors.' },
                { key: 'ledge', label: 'Ledge thickness', type: 'number', min: 2, max: 20, step: 0.5, unit: 'mm' },
                { key: 'backHeight', label: 'Back height', type: 'number', min: 15, max: 150, step: 1, unit: 'mm' },
                { key: 'gussets', label: 'Gussets', type: 'bool' },
            ],
        },
        mountGroup,
        { title: 'Fit', collapsed: true, fields: [boardThickness] },
    ],
    peg: [
        {
            title: 'Peg', fields: [
                { key: 'style', label: 'Style', type: 'choice', options: [['clip', 'Clip'], ['slide', 'Slide-in']], hint: 'Clip pegs press into a pocket; slide-in pegs have a T head for a channel.' },
                { key: 'stub', label: 'Stub (no lip)', type: 'bool', hint: 'Stubs go in the lower slots, against twisting.' },
                boardThickness,
            ],
        },
    ],
};
