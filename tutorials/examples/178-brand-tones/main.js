import jsMind from 'jsmind';
import { attach } from 'jsmind/interact';
import { brandLook } from './brand-look.js';

const params = new URLSearchParams(location.search);
const mapFile = params.get('lang') === 'en' ? './map.en.json' : './map.json';

const res = await fetch(mapFile);
const data = await res.json();

const serializer = jsMind.Serializer.create('json');
const mind = serializer.deserialize(data);

// Nested sections must be assigned as a whole so StyleUpdated fires.
mind.style = {
  ...mind.style,
  ...brandLook,
  tones: brandLook.tones,
};

const jm = await jsMind.create('map');
await jm.open(mind);
attach(jm);
jm.commander.fitToView();
