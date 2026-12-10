import { h, setTitle } from '../core.js';
export async function calendarView(root) { setTitle('Kalender'); root.replaceChildren(h('p', { class: 'empty' }, 'Kommt in Schritt 3.')); }
