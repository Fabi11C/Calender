import { h, setTitle } from '../core.js';
export async function offersView(root) { setTitle('Angebote'); root.replaceChildren(h('p', { class: 'empty' }, 'Kommt in Schritt 4.')); }
