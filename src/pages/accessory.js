// One page for every accessory: its settings in the sidebar, the 3D view with the part hanging on a patch of board
// (or, with "As printed", turned onto the bed with its pegs), and the downloads.
import { ACCESSORIES, pegsNeeded } from '../geometry/accessories.js';
import { generate } from '../worker/client.js';
import { button, panel, store, stored } from '../ui/form.js';
import { ACCESSORY_FIELDS } from '../ui/fields.js';
import { exportButtons, grams, settings, size, view3D, workbench } from '../ui/workbench.js';

const PRINT_BED = 256; // mm: warn when a part is bigger than the bed

export function accessoryPage(type, title, subtitle) {
    return {
        title,
        subtitle,
        mount(root) {
            const a = ACCESSORIES[type];
            const values = stored(type, a.defaults);
            const { sidebar, work } = workbench(root);
            const view = view3D(work);
            let scene = null;

            const form = settings(sidebar, ACCESSORY_FIELDS[type], values, update);
            const hang = panel('How it hangs');
            sidebar.append(hang.element);
            const reset = button('Reset to defaults', () => {
                form.set(structuredClone(a.defaults));
                update();
            });
            reset.style.alignSelf = 'flex-start';
            sidebar.append(reset);

            exportButtons(view, () => scene, (s) => s.parts[0].name);

            async function update() {
                store(type, values);
                view.setBusy(true);
                try {
                    const next = await generate('accessory', { type, params: { ...values } });
                    if (!next) return;
                    scene = next;
                    view.show(scene);
                    const { width, depth, height, volume, ms } = scene.info;
                    view.setFigures([['Size', size(width, depth, height)], ['Solid', grams(volume)], ['Built in', `${ms} ms`]]);
                    view.setError(Math.max(width, depth, height) > PRINT_BED ? `Bigger than a ${PRINT_BED} mm print bed` : null);
                    explain();
                } catch (error) {
                    view.setError(error.message, { label: 'Reset to defaults', run: () => reset.click() });
                } finally {
                    view.setBusy(false);
                }
            }

            // How this part hangs, in words: the user prints it, then hangs it
            function explain() {
                const pegs = pegsNeeded(type, values);
                const lines = [];
                const n = (count, one) => `<b>${count} ${one}${count > 1 ? 's' : ''}</b>`;
                const stubs = pegs.stub ? ` and ${n(pegs.stub, 'stub')}` : '';
                if (type === 'hook' || type === 'peg') {
                    lines.push('Printed on its side, with the <b>tab built in</b>: the profile lies flat on the bed, so it is strong and needs no supports.');
                    lines.push('To hang it: lift it 6 mm, push the tab through the slot, and let it drop.');
                } else if (values.mount === 'builtin') {
                    lines.push('Printed upright, in <b>one piece</b>: the tabs are part of the back.');
                    lines.push(values.supports
                        ? 'A column stands under each lip, one layer below it: snap them off after printing.'
                        : 'Turn on your slicer’s supports, for the lips (or turn on <b>Lip supports</b>).');
                    lines.push('To hang it: lift it 6 mm, push the tabs through the slots, and let it drop.');
                } else if (values.mount === 'slide') {
                    lines.push(`Printed upright, with ${n(pegs.peg, 'slide-in peg')}${stubs}, printed on their side (they're in the downloads).`);
                    lines.push('1. Hang the pegs on the board: lift each 6 mm, push it through its slot, let it drop.');
                    lines.push('2. Hold the part 11 mm above its place, flat against the board: the peg heads go into the windows in its back.');
                    lines.push('3. Let it drop: the heads slide up the T-channels to their stops. Its weight holds it; lift it to take it off.');
                } else {
                    lines.push(`Printed upright, and hung on ${n(pegs.peg, 'clip peg')}${stubs}, printed on their side (they're in the downloads).`);
                    lines.push('Press each peg into its pocket in the back, lip pointing down: a press fit, glue is optional.');
                    lines.push('To hang it: lift it 6 mm, push the tabs through the slots, and let it drop.');
                }
                hang.body.innerHTML = `<div class="message">${lines.join('<br>')}</div>`;
            }

            update();
            return () => {};
        },
    };
}
