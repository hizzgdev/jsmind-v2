# 178-brand-tones

Small runnable page for tutorial 178: open a release-check map and apply a brand tone palette via `mind.style`.

## Run

Serve this folder over HTTP (ES modules + fetch need a server):

```bash
npx --yes serve .
# open http://localhost:3000
```

Add `?lang=en` for the English map.

## Place in the repo

Copy this folder to `tutorials/examples/178-brand-tones/`.

VitePress must `srcExclude` `tutorials/examples/` so these files are not treated as docs pages.
