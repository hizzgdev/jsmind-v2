import jsMind from 'jsmind';
import { attach } from 'jsmind/interact';
import { sharedLook } from './shared-look.js';

const params = new URLSearchParams(location.search);
const lang = params.get('lang') === 'en' ? 'en' : 'zh';

async function openStyled(containerId, mapUrl) {
  const res = await fetch(mapUrl);
  const data = await res.json();
  const serializer = jsMind.Serializer.create('json');
  const mind = serializer.deserialize(data);

  // One shared declaration for every map on this page.
  mind.style = { ...sharedLook };

  const jm = await jsMind.create(containerId);
  await jm.open(mind);
  attach(jm);
  jm.commander.fitToView();
  return jm;
}

await openStyled('map-onboarding', `./onboarding.${lang}.json`);
await openStyled('map-roadmap', `./roadmap.${lang}.json`);
