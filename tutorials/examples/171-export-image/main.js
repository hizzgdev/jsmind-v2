import jsMind from 'jsmind';
import { attach } from 'jsmind/interact';

const params = new URLSearchParams(location.search);
const langEn = params.get('lang') === 'en';
const mapFile = langEn ? './map.en.json' : './map.json';
const downloadName = langEn ? 'roadmap.png' : 'roadmap.png';

const res = await fetch(mapFile);
const data = await res.json();
const serializer = jsMind.Serializer.create('json');
const mind = serializer.deserialize(data);

const jm = await jsMind.create('map');
await jm.open(mind);
attach(jm);
await jm.commands.fitToView();

const btn = document.getElementById('export-btn');
const status = document.getElementById('status');

btn.addEventListener('click', async () => {
  btn.disabled = true;
  status.textContent = '导出中…';
  try {
    // Same capability as jm.exportImage(...). Catalog / toolbar hosts often hold jm.commands.
    const { blob, width, height } = await jm.commands.exportImage({
      scale: 2,
      type: 'image/png',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = downloadName;
    a.click();
    URL.revokeObjectURL(url);
    status.textContent = `${width}×${height} px`;
  } catch (err) {
    console.error(err);
    status.textContent = err.message || String(err);
  } finally {
    btn.disabled = false;
  }
});
