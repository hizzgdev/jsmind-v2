import jsMind from 'jsmind';
import { attach } from 'jsmind/interact';

const params = new URLSearchParams(location.search);
const mapFile = params.get('lang') === 'en' ? './map.en.json' : './map.json';

const res = await fetch(mapFile);
const data = await res.json();
const serializer = jsMind.Serializer.create('json');
const mind = serializer.deserialize(data);

const jm = await jsMind.create('map');
await jm.open(mind);
attach(jm);
await jm.commands.fitToView();

const ZOOM_STEP = 1.2;
const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4;

function clampZoom(scale) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, scale));
}

function setSectionsFolded(folded) {
  for (const child of mind.root.children) {
    child.folded = folded;
  }
}

document.querySelector('.toolbar').addEventListener('click', (event) => {
  const btn = event.target.closest('button[data-cmd]');
  if (!btn) return;

  const { scale } = jm.commands.getViewport();

  switch (btn.dataset.cmd) {
    case 'zoom-in':
      jm.commands.zoomTo(clampZoom(scale * ZOOM_STEP));
      break;
    case 'zoom-out':
      jm.commands.zoomTo(clampZoom(scale / ZOOM_STEP));
      break;
    case 'fit':
      jm.commands.fitToView();
      break;
    case 'pan-left':
      jm.commands.panBy(80, 0);
      break;
    case 'center-root':
      jm.commands.centerOn(mind.root.id);
      break;
    case 'fold-sections':
      setSectionsFolded(true);
      break;
    case 'expand-sections':
      setSectionsFolded(false);
      break;
  }
});
