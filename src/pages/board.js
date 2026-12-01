// The board page: a Skadis-compatible pegboard of any size, split into pieces that fit on the printer.
import { BOARD_DEFAULTS } from '../geometry/board.js';
import { generate } from '../worker/client.js';
import { button, panel, store, stored } from '../ui/form.js';
import { BOARD_BUILD_FIELDS, BOARD_PRINT_FIELDS, BOARD_SIZE_FIELDS } from '../ui/fields.js';
import { onPrinterChange, printerBed } from '../ui/printer-settings.js';
import { usableBed } from '../geometry/orient.js';
import { exportButtons, grams, mm, settings, size, view3D, workbench } from '../ui/workbench.js';

export const title = 'Board';
export const subtitle = 'A pegboard of any size, split for the printer, with joints that lock the pieces together';

export function mount(root) {
    const values = stored('board', BOARD_DEFAULTS);
    const { sidebar, work } = workbench(root);
    const view = view3D(work);
    let scene = null;

    const form = settings(sidebar, [
        { title: 'Size', fields: BOARD_SIZE_FIELDS },
        { title: 'Build', fields: BOARD_BUILD_FIELDS },
        { title: 'Printing', fields: BOARD_PRINT_FIELDS },
    ], values, update);

    const plan = panel('Plan');
    sidebar.append(plan.element);
    const reset = button('Reset to defaults', () => {
        form.set(structuredClone(BOARD_DEFAULTS));
        update();
    });
    reset.style.alignSelf = 'flex-start';
    sidebar.append(reset);

    exportButtons(view, () => scene, (s) => `Skadis board ${s.info.columns}x${s.info.rows}`);

    async function update() {
        store('board', values);
        view.setBusy(true);
        try {
            const usable = usableBed(printerBed()); // the printer's bed, less the areas it keeps clear
            const next = await generate('board', { ...values, maxPrintX: usable.width, maxPrintY: usable.depth });
            if (!next) return;
            scene = next;
            view.show(scene);
            const { width, height, thickness, slots, pieces, volume, ms } = scene.info;
            view.setFigures([['Size', size(width, height, thickness)], ['Slots', slots], ['Pieces', pieces], ['Solid', grams(volume)], ['Built in', `${ms} ms`]]);
            view.setError(null);
            showPlan(scene);
        } catch (error) {
            view.setError(error.message, { label: 'Reset to defaults', run: () => reset.click() });
        } finally {
            view.setBusy(false);
        }
    }

    function showPlan(s) {
        const { splitX, splitY } = s.plan;
        plan.note.textContent = `${s.info.pieces} piece${s.info.pieces > 1 ? 's' : ''}`;
        plan.body.innerHTML = `
            <div class="message">
                <b>${s.info.columns} × ${s.info.rows}</b> lattice cells of 20 mm, <b>${s.info.slots}</b> slots,
                <b>${mm(s.info.width)} × ${mm(s.info.height)}</b> in all.<br>
                ${s.info.pieces > 1 ? `Split in <b>${splitX.join(' + ')}</b> columns and <b>${splitY.join(' + ')}</b> rows. Horizontal seams weave between the slots.` : 'Prints in one piece.'}
            </div>
            <ul class="item-list"></ul>`;
        const list = plan.body.querySelector('ul');
        for (const part of s.parts) {
            const li = document.createElement('li');
            const b = part.mesh.bounds;
            li.textContent = part.name;
            const dims = document.createElement('span');
            dims.className = 'count';
            dims.textContent = `${Math.round(b.max[0] - b.min[0])} × ${Math.round(b.max[2] - b.min[2])}`;
            li.append(dims);
            list.append(li);
        }
    }

    // The bed is the printer's: when it changes in the printer settings, split again
    const stopListening = onPrinterChange(() => update());
    update();
    return () => stopListening();
}
