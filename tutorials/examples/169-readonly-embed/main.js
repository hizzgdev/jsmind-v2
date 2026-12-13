import jsMind from 'jsmind';
import { attach } from 'jsmind/interact';

const params = new URLSearchParams(location.search);
const mapFile = params.get('lang') === 'en' ? './map.en.json' : './map.json';

const res = await fetch(mapFile);
const data = await res.json();

const serializer = jsMind.Serializer.create('json');
const mind = serializer.deserialize(data);

// Default viewportMode is 'viewport'. Pair it with attach() so pan/zoom work.
const jm = await jsMind.create('map');
await jm.open(mind);

// Default groups: viewport + browse (pan, zoom, fold; includes touch).
// Do NOT add 'editing' here — this page is read-only.
const ui = attach(jm);
await jm.commander.fitToView();

// If the host tears the page down later: ui.detach();
void ui;
