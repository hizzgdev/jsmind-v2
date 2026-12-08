# 169-readonly-embed

Small runnable page for tutorial 169: open an official `.json` map read-only with `create` / `open` / `attach()`.

## Run

Serve this folder over HTTP (ES modules + `fetch` need a server):

```bash
npx --yes serve .
# open http://localhost:3000
```

Add `?lang=en` for the English map.

## Place in the repo

Copy this folder to `tutorials/examples/169-readonly-embed/`.

VitePress must `srcExclude` `tutorials/examples/` so these files are not treated as docs pages.
