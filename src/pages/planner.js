// The wall planner: a board, and accessories hung on its slots. Pick a type, then click a slot to hang one there;
// drag it to move it, set it up in the sidebar. The 3D view shows the wall, and the downloads give every part (board
// pieces, accessories, pegs) once, with how many to print.
//
// The layout is plain data, saved in the browser:
//   { board: { ...board settings }, addType, newParams: { hook: {...}, ... }, items: [{ id, type, c, r, params }] }
// (c, r) is the lattice position of the accessory's anchor slot: x = 20 c, z = 20 r.

import { BOARD_DEFAULTS, planBoard } from '../geometry/board.js';
import { ACCESSORIES } from '../geometry/accessories.js';
import { overlaps } from '../geometry/planning.js';
import { SKADIS, hasSlot } from '../geometry/spec.js';
import { generate } from '../worker/client.js';
import { Form, button, panel, store, stored } from '../ui/form.js';
import { ACCESSORY_FIELDS, BOARD_BUILD_FIELDS, BOARD_PRINT_FIELDS, BOARD_SIZE_FIELDS } from '../ui/fields.js';
import { onPrinterChange, printerBed } from '../ui/printer-settings.js';
import { usableBed } from '../geometry/orient.js';
import { Plan2D } from '../ui/plan2d.js';
import { PALETTE } from '../ui/viewer.js';
import { stadiumPoints } from '../geometry/shapes.js';
import { exportButtons, grams, settings, size, view3D, viewPanel, workbench } from '../ui/workbench.js';

export const title = 'Wall planner';
export const subtitle = 'Plan a wall: a board, and hooks, shelves, bins and holders hung on its slots';

const TYPES = ['hook', 'shelf', 'bin', 'holder'];
const P = SKADIS.pitch;
const GAP = 1; // mm between two accessories

const DEFAULTS = {
    board: { ...BOARD_DEFAULTS, columns: 20, rows: 14 },
    addType: 'hook',
    newParams: Object.fromEntries(TYPES.map((t) => [t, structuredClone(ACCESSORIES[t].defaults)])),
    items: [
        { id: 1, type: 'hook', c: 2, r: 12, params: { ...ACCESSORIES.hook.defaults } },
        { id: 2, type: 'hook', c: 4, r: 12, params: { ...ACCESSORIES.hook.defaults, style: 'U' } },
        { id: 3, type: 'hook', c: 6, r: 12, params: { ...ACCESSORIES.hook.defaults } },
        { id: 4, type: 'shelf', c: 10, r: 12, params: { ...ACCESSORIES.shelf.defaults } },
        { id: 5, type: 'bin', c: 2, r: 6, params: { ...ACCESSORIES.bin.defaults } },
        { id: 6, type: 'holder', c: 8, r: 6, params: { ...ACCESSORIES.holder.defaults } },
        { id: 7, type: 'bin', c: 14, r: 6, params: { ...ACCESSORIES.bin.defaults, slots: 3, front: 100, dividers: 2 } },
    ],
};

const label = (item) => {
    const p = paramsOf(item);
    return { hook: `Hook ${p.style}`, shelf: `Shelf ×${p.slots}`, bin: `Bin ×${p.slots}`, holder: `Holder ×${p.slots}` }[item.type];
};
const paramsOf = (item) => ({ ...ACCESSORIES[item.type].defaults, ...item.params });

/** What an accessory covers on the board, in mm, from the front: its footprint at its anchor slot. */
export function itemRect(item) {
    const f = ACCESSORIES[item.type].footprint(paramsOf(item));
    const x = item.c * P, z = item.r * P;
    return { x0: x + f.x0, x1: x + f.x1, z0: z + f.z0, z1: z + f.z1 };
}

/** An accessory fits when all its mounts are on slots of the board, it's on the board, and it overlaps nothing. */
export function canPlaceItem(item, items, plan) {
    for (const m of ACCESSORIES[item.type].mounts(paramsOf(item))) {
        const c = item.c + m.dc, r = item.r + m.dr;
        if (c < 0 || r < 0 || c >= plan.columns || r >= plan.rows || !hasSlot(c, r)) return false;
    }
    const rect = itemRect(item);
    const o = plan.outline;
    if (rect.x0 < o.x0 || rect.x1 > o.x1 || rect.z0 < o.z0 || rect.z1 > o.z1) return false;
    return !items.some((other) => other.id !== item.id && overlaps(rect, itemRect(other), GAP));
}

/** The slot nearest to a point in mm: the lattice point, or, if it has no slot, its nearest neighbour that has one. */
export function nearestSlot([x, z]) {
    const c = Math.round(x / P), r = Math.round(z / P);
    if (hasSlot(c, r)) return [c, r];
    const options = [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]];
    return options.sort((a, b) => Math.hypot(a[0] * P - x, a[1] * P - z) - Math.hypot(b[0] * P - x, b[1] * P - z))[0];
}

export function mount(root) {
    const layout = stored('planner', DEFAULTS);
    let plan = safePlan(layout.board);
    let selectedId = null;
    let scene = null;
    let colors = new Map();
    const { sidebar, work } = workbench(root, { twoPanes: true });

    // Sidebar 1: the board
    settings(sidebar, [
        { title: 'Board', fields: BOARD_SIZE_FIELDS },
        { title: 'Board printing', fields: [...BOARD_BUILD_FIELDS, ...BOARD_PRINT_FIELDS], collapsed: true },
    ], layout.board, () => {
        plan = safePlan(layout.board);
        changed();
    });

    // Sidebar 2: what a click on the board adds
    const addPanel = panel('Add');
    sidebar.append(addPanel.element);
    const addForm = new Form(document.createElement('div'), [
        { key: 'addType', label: 'A click on a slot hangs', type: 'choice', options: [...TYPES.map((t) => [t, ACCESSORIES[t].title]), ['none', 'Nothing']] },
    ], layout, (v) => {
        layout.addType = v.addType;
        store('planner', layout);
        refreshSidebar();
    });
    const addHint = document.createElement('div');
    addHint.className = 'message';
    addHint.innerHTML = 'Click a slot to hang the part there. Drag a part to move it. <b>Delete</b> removes the selected one, the <b>arrows</b> move it by a slot, <b>D</b> duplicates it, <b>Escape</b> deselects it.';
    addPanel.body.append(addForm.container, addHint);

    // Sidebar 3: the selected accessory, or the settings of the next one added. One form per type, made on demand.
    const partPanel = panel('New hook');
    sidebar.append(partPanel.element);
    const forms = {};
    const formFor = (type, values, onChange) => {
        forms[type] ??= {};
        if (!forms[type].form) {
            const host = document.createElement('div');
            forms[type].form = new Form(host, ACCESSORY_FIELDS[type].flatMap((g) => g.fields), values, (v) => forms[type].onChange(v));
            partPanel.body.prepend(host);
        }
        forms[type].onChange = onChange;
        forms[type].form.set(values);
        return forms[type].form;
    };
    const partButtons = document.createElement('div');
    partButtons.className = 'button-row';
    partButtons.append(
        button('Reset', () => {
            // The selected part's settings back to their defaults, if it still fits where it hangs
            const item = selected();
            if (!item) return;
            const next = { ...item, params: structuredClone(ACCESSORIES[item.type].defaults) };
            if (!canPlaceItem(next, layout.items, plan)) {
                planView.setError('With its default settings it wouldn’t fit there: move it first');
                return;
            }
            planView.setError(null);
            item.params = next.params;
            changed();
        }),
        button('Duplicate', () => duplicate()),
        button('Use for new parts', () => {
            const item = selected();
            layout.newParams[item.type] = structuredClone(item.params);
            store('planner', layout);
        }),
        button('Delete', () => removeSelected(), 'danger'),
    );
    partPanel.body.append(partButtons);

    // Sidebar 4: what to print
    const partsPanel = panel('To print');
    sidebar.append(partsPanel.element);

    // The work area: the plan and the 3D view
    const planView = viewPanel(work, 'Plan', 'plan');
    planView.overlay.textContent = 'Front view';
    const view = view3D(work);
    view.viewer.onPick = (id) => select(id);
    exportButtons(view, () => scene, () => `Skadis wall ${plan.columns}x${plan.rows}`);
    planView.exports.append(button('Reset layout', () => {
        // Back to the starting wall: saved, then the page mounts again with it
        if (!confirm('Replace this wall with the default one? Your parts and settings here will be lost.')) return;
        store('planner', DEFAULTS);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
    }));
    planView.exports.append(button('Remove all parts', () => {
        layout.items = [];
        selectedId = null;
        changed();
    }, 'danger'));
    let drawing = null; // the 2D plan, created at the end

    function safePlan(board) {
        try {
            return planBoard(board);
        } catch (error) {
            return { ...planBoard({ ...board, sizeMode: 'lattice', columns: 2, rows: 2, split: false }), error: error.message };
        }
    }

    const nextId = () => Math.max(0, ...layout.items.map((i) => i.id)) + 1;
    const selected = () => layout.items.find((i) => i.id === selectedId) ?? null;
    const fits = (item) => canPlaceItem(item, [], plan);
    const validItems = () => layout.items.filter(fits);

    function select(id) {
        selectedId = id;
        refreshSidebar();
        view.viewer.select(id);
        drawing?.redraw();
    }

    function duplicate() {
        const item = selected();
        if (!item) return;
        // The first free place, scanning from the top left
        for (let r = plan.rows - 1; r >= 0; r--) {
            for (let c = 0; c < plan.columns; c++) {
                const copy = { ...structuredClone(item), id: nextId(), c, r };
                if (hasSlot(c, r) && canPlaceItem(copy, layout.items, plan)) {
                    layout.items.push(copy);
                    selectedId = copy.id;
                    changed();
                    return;
                }
            }
        }
        planView.setError('No free place for a copy');
    }

    function removeSelected() {
        layout.items = layout.items.filter((i) => i.id !== selectedId);
        selectedId = null;
        changed();
    }

    function refreshSidebar() {
        const item = selected();
        for (const f of Object.values(forms)) f.form.container.hidden = true;
        partButtons.hidden = !item;
        if (item) {
            partPanel.title.textContent = `Selected ${ACCESSORIES[item.type].title.toLowerCase()}`;
            formFor(item.type, paramsOf(item), (v) => {
                const next = { ...item, params: { ...v } };
                if (!canPlaceItem(next, layout.items, plan)) {
                    planView.setError('That doesn’t fit there: it would overlap, or leave the board');
                    forms[item.type].form.set(paramsOf(item));
                    return;
                }
                planView.setError(null);
                item.params = { ...v };
                changed();
            }).container.hidden = false;
        } else if (layout.addType !== 'none') {
            const type = layout.addType;
            partPanel.title.textContent = `New ${ACCESSORIES[type].title.toLowerCase()}`;
            formFor(type, { ...ACCESSORIES[type].defaults, ...layout.newParams[type] }, (v) => {
                layout.newParams[type] = { ...v };
                store('planner', layout);
            }).container.hidden = false;
        } else {
            partPanel.title.textContent = 'Part';
        }
        partPanel.element.hidden = !item && layout.addType === 'none';
        refreshParts();
    }

    function refreshParts() {
        partsPanel.body.innerHTML = '';
        const list = document.createElement('ul');
        list.className = 'item-list';
        if (scene) {
            for (const part of scene.parts) {
                const li = document.createElement('li');
                const swatch = document.createElement('span');
                swatch.className = 'swatch';
                swatch.style.background = part.role === 'accessory' ? hex(colors.get(part.ids[0])) : part.role === 'peg' ? '#4a5160' : '#d8c3a0';
                const count = document.createElement('span');
                count.className = 'count';
                count.textContent = `× ${part.instances.length}`;
                li.append(swatch, part.name, count);
                if (part.role === 'accessory') li.addEventListener('click', () => select(part.ids[0]));
                list.append(li);
            }
        }
        partsPanel.body.append(list);
        partsPanel.note.textContent = scene ? `${scene.parts.reduce((n, p) => n + p.instances.length, 0)} parts` : '';
        const outside = layout.items.length - validItems().length;
        if (outside > 0) {
            const warning = document.createElement('div');
            warning.className = 'message';
            warning.innerHTML = `<b>${outside}</b> part${outside > 1 ? 's are' : ' is'} off the board (in red on the plan) and left out. `;
            warning.append(button('Remove them', () => {
                layout.items = validItems();
                changed();
            }, 'danger'));
            partsPanel.body.append(warning);
        }
    }

    // The plan: the board, its slots, the seams, and the accessories

    let preview = null; // { item, ok }: the part being moved, or the ghost of the part a click would add

    function drawPlan(ctx, p) {
        const o = plan.outline;
        ctx.beginPath();
        p.roundRect(o.x0, o.z0, o.x1, o.z1, 4);
        ctx.fillStyle = '#e4d6bd';
        ctx.fill();
        ctx.strokeStyle = '#6e645a';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        // The slots
        ctx.beginPath();
        for (let c = 0; c < plan.columns; c++) {
            for (let r = 0; r < plan.rows; r++) {
                if (hasSlot(c, r)) p.path(stadiumPoints(SKADIS.slot.width, SKADIS.slot.length, c * P, r * P));
            }
        }
        ctx.fillStyle = '#6b5d48';
        ctx.fill();
        // The seams between printed pieces
        ctx.beginPath();
        for (const piece of plan.pieces) {
            if (!piece.last.x) p.path([[(piece.col + piece.columns) * P - P / 2, Math.max(o.z0, piece.row * P - P)], [(piece.col + piece.columns) * P - P / 2, Math.min(o.z1, (piece.row + piece.rows) * P)]], false);
            if (!piece.last.y) {
                const r = piece.row + piece.rows;
                const points = [];
                for (let c = piece.col; c < piece.col + piece.columns; c++) {
                    const z = (hasSlot(c, r - 1) ? r : r - 1) * P;
                    points.push([Math.max(o.x0, c * P - P / 2), z], [Math.min(o.x1, c * P + P / 2), z]);
                }
                p.path(points, false);
            }
        }
        ctx.setLineDash([7, 4]);
        ctx.strokeStyle = '#c77d12';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.setLineDash([]);

        // The accessories, then the one being moved or the ghost
        for (const item of layout.items) {
            const moving = preview && preview.item.id === item.id;
            if (moving) continue;
            drawItem(p, item, { fill: fits(item) ? hex(colors.get(item.id) ?? 0x9aa3ad) : '#c0392b', selected: item.id === selectedId });
        }
        if (preview) {
            drawItem(p, preview.item, { fill: preview.ok ? 'rgba(46,139,87,.45)' : 'rgba(192,57,43,.4)', selected: preview.item.id === selectedId, ghost: true });
        }
        p.text(`${plan.columns} × ${plan.rows} cells · ${Math.round(plan.width)} × ${Math.round(plan.height)} mm · ${plan.pieces.length} piece${plan.pieces.length > 1 ? 's' : ''}`, [(o.x0 + o.x1) / 2, o.z0 - 14 / p.scale - 4], { size: 11, color: '#6e645a' });
    }

    function drawItem(p, item, { fill, selected: isSelected, ghost }) {
        const ctx = p.ctx;
        const rect = itemRect(item);
        ctx.beginPath();
        p.roundRect(rect.x0, rect.z0, rect.x1, rect.z1, 2);
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.lineWidth = isSelected ? 3 : 1.2;
        ctx.setLineDash(ghost ? [5, 4] : []);
        ctx.strokeStyle = isSelected ? '#2f80d0' : 'rgba(20,23,28,.6)';
        ctx.stroke();
        ctx.setLineDash([]);
        // The mounts: where the tabs and pegs go
        for (const m of ACCESSORIES[item.type].mounts(paramsOf(item))) {
            const [sx, sy] = p.toScreen([(item.c + m.dc) * P, (item.r + m.dr) * P]);
            ctx.beginPath();
            ctx.arc(sx, sy, Math.max(2.5, 2.5 * p.scale), 0, Math.PI * 2);
            ctx.fillStyle = m.stub ? '#fff' : '#14171c';
            ctx.fill();
        }
        const text = label(item);
        const room = (rect.x1 - rect.x0) * p.scale - 6;
        ctx.font = '700 11px "Avenir Next", "Segoe UI", system-ui, sans-serif';
        if (ctx.measureText(text).width <= room) p.text(text, [(rect.x0 + rect.x1) / 2, rect.z0 + 8 / p.scale + 2], { size: 11, color: '#fff' });
    }

    function itemAt(pt) {
        return [...layout.items].reverse().find((item) => {
            const r = itemRect(item);
            return pt[0] >= r.x0 && pt[0] <= r.x1 && pt[1] >= r.z0 && pt[1] <= r.z1;
        });
    }

    function planPointer() {
        let drag = null;
        return {
            down(pt) {
                planView.setError(null);
                const hit = itemAt(pt);
                if (hit) {
                    select(hit.id);
                    drag = { item: hit, grab: [pt[0] - hit.c * P, pt[1] - hit.r * P] };
                    preview = null;
                    return;
                }
                if (layout.addType === 'none') {
                    select(null);
                    return;
                }
                const [c, r] = nearestSlot(pt);
                const item = { id: nextId(), type: layout.addType, c, r, params: structuredClone({ ...ACCESSORIES[layout.addType].defaults, ...layout.newParams[layout.addType] }) };
                if (canPlaceItem(item, layout.items, plan)) {
                    layout.items.push(item);
                    selectedId = item.id;
                    preview = null;
                    changed();
                } else {
                    planView.setError('No room there: it would overlap another part, or leave the board');
                }
            },
            move(pt) {
                if (drag) {
                    const [c, r] = nearestSlot([pt[0] - drag.grab[0], pt[1] - drag.grab[1]]);
                    const item = { ...drag.item, c, r };
                    preview = { item, ok: canPlaceItem(item, layout.items, plan) };
                } else if (layout.addType !== 'none' && !itemAt(pt)) {
                    const [c, r] = nearestSlot(pt);
                    const item = { id: -1, type: layout.addType, c, r, params: { ...ACCESSORIES[layout.addType].defaults, ...layout.newParams[layout.addType] } };
                    preview = { item, ok: canPlaceItem(item, layout.items, plan) };
                    drawing.canvas.style.cursor = 'copy';
                } else {
                    preview = null;
                    drawing.canvas.style.cursor = itemAt(pt) ? 'move' : 'default';
                }
                drawing.redraw();
            },
            up() {
                if (drag && preview?.ok && (preview.item.c !== drag.item.c || preview.item.r !== drag.item.r)) {
                    drag.item.c = preview.item.c;
                    drag.item.r = preview.item.r;
                    changed();
                }
                drag = null;
                preview = null;
                drawing.redraw();
            },
        };
    }

    function fitPlan() {
        const o = plan.outline;
        drawing.setBounds({ minX: o.x0 - 4, maxX: o.x1 + 4, minY: o.z0 - 16, maxY: o.z1 + 4 });
    }

    function onKey(e) {
        if (e.target.closest?.('input, textarea, dialog')) return;
        const item = selected();
        if (e.key === 'Escape') return select(null);
        if (!item) return;
        // Moving by 2 lattice steps keeps the anchor on a slot (rows of slots are 40 mm apart in a column)
        const moves = { ArrowLeft: [-2, 0], ArrowRight: [2, 0], ArrowUp: [0, 2], ArrowDown: [0, -2] };
        if (moves[e.key]) {
            const next = { ...item, c: item.c + moves[e.key][0], r: item.r + moves[e.key][1] };
            if (canPlaceItem(next, layout.items, plan)) {
                Object.assign(item, next);
                changed();
            }
        } else if (e.key === 'Delete' || e.key === 'Backspace') {
            removeSelected();
        } else if (e.key === 'd' || e.key === 'D') {
            duplicate();
        } else return;
        e.preventDefault();
    }
    document.addEventListener('keydown', onKey);

    function changed() {
        store('planner', layout);
        fitPlan();
        refreshSidebar();
        update();
    }

    async function update() {
        planView.setError(plan.error ?? null);
        view.setBusy(true);
        try {
            const usable = usableBed(printerBed());
            const next = await generate('wall', { board: { ...layout.board, maxPrintX: usable.width, maxPrintY: usable.depth }, items: structuredClone(validItems()) });
            if (!next) return;
            scene = next;
            // The same colour per accessory shape as the 3D view: the palette, in the order of the accessory parts
            colors = new Map();
            scene.parts.filter((x) => x.role === 'accessory').forEach((part, i) => {
                for (const id of part.ids) colors.set(id, PALETTE[i % PALETTE.length]);
            });
            view.show(scene);
            view.viewer.select(selectedId);
            const { width, height, pieces, items, pegs, volume, ms } = scene.info;
            view.setFigures([['Wall', size(width, height, SKADIS.boardThickness)], ['Board pieces', pieces], ['Parts', items], ['Pegs', pegs], ['Solid', grams(volume)], ['Built in', `${ms} ms`]]);
            view.setError(null);
            refreshParts();
            drawing.redraw();
        } catch (error) {
            view.setError(error.message);
        } finally {
            view.setBusy(false);
        }
    }

    drawing = new Plan2D(planView.host, { draw: drawPlan, pointer: planPointer() });
    fitPlan();
    refreshSidebar();
    // The bed is the printer's: when it changes in the printer settings, split again
    const stopListening = onPrinterChange(() => update());
    update();
    return () => {
        stopListening();
        document.removeEventListener('keydown', onKey);
    };
}

const hex = (color) => `#${color.toString(16).padStart(6, '0')}`;
