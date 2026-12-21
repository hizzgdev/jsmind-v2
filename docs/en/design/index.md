# Design overview

These pages explain why jsMind V2 is structured the way it is, and how the layers work together. They are not a getting-started guide. For usage, see the [Guide](/en/guide/).

Related design articles:

- [Layout system](./layout-system) — coordinate system, box model, layout pipeline, and spacing
- [Theme system](./theme-system) — data-driven themes, tones, the override chain, and shadow merging
- [Hybrid edge system](./hybrid-edge-system) — tree relationships use direct fields; extra relationships use edges

jsMind v2 is organized in six layers, from the bottom up: model → serialization → arranger → view → application → CLI.

## 1. Layers

```
CLI         jsMind command entry point, argument parsing, exit codes, headless browser wrapper
application JsMind facade, JmMindChangeCoordinator (passive observation), JmCommander (active commands)
view        Rendering: Shadow DOM isolation, nodes / connections / expanders, theme variables, image export
arranger    Pure layout calculation: feed in node sizes → compute coordinates. Zero DOM dependency
serialization JSON/FreeMind read and write, validator (22 error codes)
model       JmMind / JmNode / JmEdge / JmNodeContent / style / theme type system
```

Of these, data / layout / view are the three core layers; jsmind / commander / coordinator form the application layer wrapped around them:

<div style="text-align:center">
<svg viewBox="0 0 680 420" width="100%" style="max-width:680px" role="img" aria-label="application and core layering">
<title>jsMind six-role layering</title>
<desc>The Application layer holds the JsMind facade, Commander and Coordinator; the Core layer holds Data, Layout and View. Traffic flows both ways between them.</desc>
<defs>
<marker id="ah-en-1" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
<path d="M2 1L8 5L2 9" fill="none" stroke="context-stroke" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
</marker>
</defs>
<rect x="40" y="40" width="600" height="200" rx="20" fill="var(--vp-c-brand-soft)" stroke="var(--vp-c-brand-1)" stroke-width="0.5"/>
<text x="60" y="63" font-size="14" font-weight="500" fill="var(--vp-c-brand-1)">Application</text>
<rect x="190" y="72" width="300" height="50" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-brand-1)" stroke-width="0.5"/>
<text x="340" y="91" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">JsMind · facade</text>
<text x="340" y="107" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">create() builds and holds every object</text>
<rect x="70" y="148" width="250" height="64" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-brand-1)" stroke-width="0.5"/>
<text x="195" y="171" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">Commander · commands</text>
<text x="195" y="191" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">outside requests → view, never data</text>
<rect x="360" y="148" width="250" height="64" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-brand-1)" stroke-width="0.5"/>
<text x="485" y="171" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">Coordinator · reactions</text>
<text x="485" y="191" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">data changes → update view</text>
<line x1="285" y1="122" x2="230" y2="148" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-en-1)"/>
<line x1="395" y1="122" x2="450" y2="148" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-en-1)"/>
<rect x="40" y="290" width="600" height="110" rx="20" fill="var(--vp-c-bg-soft)" stroke="var(--vp-c-divider)" stroke-width="0.5"/>
<text x="60" y="313" font-size="14" font-weight="500" fill="var(--vp-c-text-1)">Core</text>
<rect x="70" y="320" width="150" height="56" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-divider)" stroke-width="0.5"/>
<text x="145" y="340" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">Data</text>
<text x="145" y="358" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">JmMind · state</text>
<rect x="265" y="320" width="150" height="56" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-divider)" stroke-width="0.5"/>
<text x="340" y="340" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">Layout</text>
<text x="340" y="358" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">Arranger · coordinates</text>
<rect x="460" y="320" width="150" height="56" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-divider)" stroke-width="0.5"/>
<text x="535" y="340" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">View</text>
<text x="535" y="358" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">JmView · rendering</text>
<line x1="220" y1="348" x2="265" y2="348" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-en-1)"/>
<line x1="415" y1="348" x2="460" y2="348" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-en-1)"/>
<line x1="195" y1="240" x2="195" y2="290" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-en-1)"/>
<text x="205" y="268" font-size="12" fill="var(--vp-c-text-2)">commands → view</text>
<line x1="485" y1="290" x2="485" y2="240" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-en-1)"/>
<text x="495" y="268" font-size="12" fill="var(--vp-c-text-2)">events → coordinator</text>
</svg>
</div>

`JsMind` is only the facade: `create()` builds and holds every object. The work is done by the coordinator and commander, plus the data / layout / view layers.

## 2. Data flow

### Agent path (file → command line)

```
JSON file → serialization.deserialize → JmMind
    → CLI command (add-child / set-text / ...) operates on the JmMind API
    → serialization.serialize → JSON file
    → validate → roll back if validation fails
```

### Human interaction path (browser)

```
User action → JmMind API (moveNode / addChildNode / ...)
    → JmMindChangeCoordinator.onNodeMoved / onNodeAdded / ...
    → view.settle (relayout + redraw)
```

### Export path

```
JmCommander.exportImage() → JmViewHandle.capture()
    → captureShadowContent: clone the DOM → SVG foreignObject → canvas → Blob
```

## 3. Dual channels

The application layer has two channels into the view. The test is whether the operation changes the model:

```
Caller → JmCommander → JmViewHandle → JmView      (commands: export, pan/zoom)
Model change → JmMindChangeCoordinator → JmView    (reactions: node add / remove / edit)
```

Unpacked, the second channel is how one model change reaches the screen:

<div style="text-align:center">
<svg viewBox="0 0 680 360" width="100%" style="max-width:680px" role="img" aria-label="data change flow and commander side channel">
<title>Change-flow core loop</title>
<desc>Coordinator listens for mind events and drives View measuring sizes, Arranger calculating coordinates, and View settling them onto the canvas. Arranger reads data. Commander commands reach the view directly and never write data.</desc>
<defs>
<marker id="ah-en-2" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
<path d="M2 1L8 5L2 9" fill="none" stroke="context-stroke" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
</marker>
</defs>
<rect x="250" y="40" width="180" height="48" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-brand-1)" stroke-width="0.5"/>
<text x="340" y="58" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">Coordinator</text>
<text x="340" y="74" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">listens for mind events</text>
<path d="M340 88 L340 120 M270 120 L570 120" fill="none" stroke="var(--vp-c-divider)" stroke-width="0.5" stroke-dasharray="4 3"/>
<line x1="270" y1="120" x2="270" y2="150" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-en-2)"/>
<line x1="420" y1="120" x2="420" y2="150" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-en-2)"/>
<line x1="570" y1="120" x2="570" y2="150" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-en-2)"/>
<text x="60" y="124" font-size="12" fill="var(--vp-c-text-2)">drives each step</text>
<rect x="40" y="150" width="140" height="56" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-divider)" stroke-width="0.5"/>
<text x="110" y="170" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">Data</text>
<text x="110" y="188" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">JmMind · state</text>
<rect x="205" y="150" width="130" height="56" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-divider)" stroke-width="0.5"/>
<text x="270" y="170" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">① View</text>
<text x="270" y="188" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">measure sizes</text>
<rect x="355" y="150" width="130" height="56" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-divider)" stroke-width="0.5"/>
<text x="420" y="170" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">② Arranger</text>
<text x="420" y="188" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">calculate coordinates</text>
<rect x="505" y="150" width="130" height="56" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-divider)" stroke-width="0.5"/>
<text x="570" y="170" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">③ View</text>
<text x="570" y="188" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">settle onto canvas</text>
<line x1="180" y1="178" x2="205" y2="178" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-en-2)"/>
<line x1="335" y1="178" x2="355" y2="178" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-en-2)"/>
<line x1="485" y1="178" x2="505" y2="178" stroke="var(--vp-c-text-3)" stroke-width="1.5" marker-end="url(#ah-en-2)"/>
<path d="M110 206 L110 250 L420 250 L420 206" fill="none" stroke="var(--vp-c-brand-1)" stroke-width="1.5" stroke-dasharray="4 3" marker-end="url(#ah-en-2)"/>
<text x="180" y="244" font-size="12" fill="var(--vp-c-text-2)">calculate(mind) reads data</text>
<rect x="40" y="280" width="220" height="56" rx="10" fill="var(--vp-c-bg-elv)" stroke="var(--vp-c-brand-1)" stroke-width="0.5"/>
<text x="150" y="300" font-size="14" font-weight="500" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-1)">Commander</text>
<text x="150" y="318" font-size="12" text-anchor="middle" dominant-baseline="central" fill="var(--vp-c-text-2)">zoom · export · select · hit-test</text>
<path d="M260 308 L570 308 L570 206" fill="none" stroke="var(--vp-c-brand-1)" stroke-width="1.5" marker-end="url(#ah-en-2)"/>
<text x="330" y="300" font-size="12" fill="var(--vp-c-text-2)">commands reach view, never data</text>
</svg>
</div>

**Operations that change the model must use the second channel.** Folding, moving, changing text, changing style — the data is the source of truth, and the view is a projection. Putting model changes through Commander would create a second write path, and that path would diverge from the one agents take through the CLI.

**Operations that do not change the model use the first channel.** Pan, zoom, and export only change how the map is observed; they do not change any node. `JmViewHandle` is the narrow interface the view exposes to the application layer; what callers actually hold is the `JmCommander` wrapping it, and the [viewport reference](/en/reference/api/viewport) lists the commands available there.

## 4. Key decisions

| Decision | Reason |
|------|------|
| Flat table for the on-disk format | Clean diffs, O(1) incremental lookup, isomorphic with edges, no deep recursion |
| Nested tree for LLM interaction | Outlines and directory trees are a natural form in LLM training data |
| SVG + foreignObject for rendering | Lossless vector scaling, natural Bézier support, typography left to the browser |
| Shadow DOM enabled unconditionally | Style isolation is a hard requirement: a self-contained HTML document may be embedded in any page |
| CSS custom properties for style | Geometry can inherit once from the host; color can be overridden on a single node |
| Arranger has zero DOM dependency | Layout tests run in Node, with no browser required |
| Validator is independent of the serializer | The CLI can validate without loading a complete mind |
| Leave the v1 adapter until last | Wait until the schema is frozen; writing a converter against a still-moving model is wasted work |

## 5. File index

| Layer | Core files |
|---|---|
| model | `src/model/mind.ts`, `src/model/data/node.ts`, `src/model/data/edge.ts`, `src/model/data/node-content.ts`, `src/model/data/style.ts`, `src/model/manager/node-manager.ts`, `src/model/manager/style-manager.ts` |
| serialization | `src/serialization/json.ts`, `src/serialization/freemind.ts`, `src/serialization/serializer.ts`, `src/serialization/validation.ts`, `src/serialization/serializer-factory.ts` |
| arranger | `src/arranger/mindmap.ts` |
| view | `src/view/index.ts`, `src/view/node.ts`, `src/view/edge.ts`, `src/view/view-styles.ts`, `src/view/export.ts`, `src/view/handle.ts` |
| application | `src/application/jsmind.ts`, `src/application/mind-change-coordinator.ts`, `src/application/commander.ts` |
| CLI | `src/cli/index.ts`, `src/cli/io.ts`, `src/cli/browser.ts`, `src/cli/commands/*.ts` |
