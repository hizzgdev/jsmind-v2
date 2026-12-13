import jsMind from 'jsmind';
import { attach } from 'jsmind/interact';

const params = new URLSearchParams(location.search);
const langEn = params.get('lang') === 'en';
const mapFile = langEn ? './map.en.json' : './map.json';
const newChildText = langEn ? 'New item' : '新条目';

const res = await fetch(mapFile);
const data = await res.json();
const serializer = jsMind.Serializer.create('json');
const mind = serializer.deserialize(data);

const jm = await jsMind.create('map');
await jm.open(mind);

// viewport + browse + editing: pan/zoom/fold, plus drag-to-move on nodes.
attach(jm, { groups: ['viewport', 'browse', 'editing'] });
await jm.commander.fitToView();

let selectedId = null;

const selectedEl = document.getElementById('selected');
const textInput = document.getElementById('text');
const applyBtn = document.getElementById('apply');
const addBtn = document.getElementById('add-child');
const removeBtn = document.getElementById('remove');

function setSelected(nodeId) {
  selectedId = nodeId;
  if (!nodeId) {
    selectedEl.textContent = langEn
      ? 'No selection — click a node'
      : '未选中节点 — 在图上点一下';
    textInput.value = '';
    textInput.disabled = true;
    applyBtn.disabled = true;
    addBtn.disabled = true;
    removeBtn.disabled = true;
    return;
  }

  const node = mind.findNodeById(nodeId);
  if (!node) {
    setSelected(null);
    return;
  }

  selectedEl.textContent = langEn ? `Selected: ${nodeId}` : `已选中：${nodeId}`;
  textInput.disabled = false;
  textInput.value = node.content.isText() ? node.content.getText() : '';
  applyBtn.disabled = false;
  addBtn.disabled = false;
  // Root cannot be removed.
  removeBtn.disabled = nodeId === mind.root.id;
}

// Clicks are retargeted at the shadow host, so pass CSS viewport coordinates
// (same as MouseEvent.clientX / clientY). Do not pass the Event object.
jm.commander.getContainer().addEventListener('click', (event) => {
  const hit = jm.commander.hitTarget({ x: event.clientX, y: event.clientY });
  if (hit.target === 'node' || hit.target === 'expander') {
    setSelected(hit.nodeId);
  } else {
    setSelected(null);
  }
});

applyBtn.addEventListener('click', () => {
  if (!selectedId) return;
  const node = mind.findNodeById(selectedId);
  if (!node) return;
  // Content is immutable: assign a new object, do not mutate .value in place.
  node.content = jsMind.NodeContent.createText(textInput.value);
});

addBtn.addEventListener('click', () => {
  if (!selectedId) return;
  const created = mind.addNode(jsMind.NodeContent.createText(newChildText), {
    parentId: selectedId,
  });
  setSelected(created.id);
});

removeBtn.addEventListener('click', () => {
  if (!selectedId || selectedId === mind.root.id) return;
  const parentId = mind.findNodeById(selectedId)?.parent?.id ?? null;
  mind.removeNode(selectedId);
  setSelected(parentId);
});
