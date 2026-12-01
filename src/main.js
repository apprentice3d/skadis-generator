// The app shell: a tiny hash router (#/planner, #/board, #/hook...) and the help dialog.
// Each page is a module with { title, subtitle, mount(root) }, and mount() returns a function that unmounts it.
import { mountPrinterDialog } from './ui/printer-settings.js';
import './css/main.css';
import * as planner from './pages/planner.js';
import * as board from './pages/board.js';
import { accessoryPage } from './pages/accessory.js';

const pages = {
    planner,
    board,
    hook: accessoryPage('hook', 'Hook', 'J hooks, U cradles and pegs, printed on their side with the tab built in'),
    shelf: accessoryPage('shelf', 'Shelf', 'A shelf with a front lip and gussets, on pegs or built-in tabs'),
    bin: accessoryPage('bin', 'Bin', 'A bin with dividers and a sloped front, on pegs or built-in tabs'),
    holder: accessoryPage('holder', 'Holder', 'A ledge with holes or slots: screwdrivers, pliers, a mug'),
    peg: accessoryPage('peg', 'Peg', 'The clip and slide-in pegs that hang upright parts, on their own'),
};
const root = document.getElementById('page');
let unmount = null;

function route() {
    const name = location.hash.replace(/^#\/?/, '') || 'planner';
    const page = pages[name] ?? planner;
    unmount?.();
    for (const tab of document.querySelectorAll('#nav [data-page]')) {
        tab.setAttribute('aria-selected', String(tab.dataset.page === name));
    }
    document.getElementById('page-sub').textContent = page.subtitle;
    document.title = `${page.title} | Skadis Generator`;
    unmount = page.mount(root);
}

mountPrinterDialog();
window.addEventListener('hashchange', route);
route();

const help = document.getElementById('help-dialog');
document.getElementById('help').addEventListener('click', () => help.showModal());
help.querySelector('.help-close').addEventListener('click', () => help.close());
