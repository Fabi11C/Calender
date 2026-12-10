import { h, setTitle } from '../core.js';
export async function listsView(root) { setTitle('Einkauf'); root.replaceChildren(h('p', { class: 'empty' }, 'Kommt in Schritt 2.')); }
