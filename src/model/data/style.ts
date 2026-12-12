/**
 * Style and theme data structures for JsMind mind maps.
 *
 * @remarks
 * This module only defines data. Nothing here draws anything — the rendering
 * layer consumes these values but never appears in this file.
 *
 * @packageDocumentation
 */

import { copyPlain, mergeObjects } from '../../common/object.ts';

/**
 * Semantic tone. Expresses color only, never geometry.
 *
 * @remarks
 * Semantic roles are about color; geometry is orthogonal (a node can be
 * warning-colored, thick-bordered and large-font at once). Keeping them apart
 * gives the agent fewer side effects per change, which makes generated output
 * more controllable.
 *
 * @public
 */
export const JmTone = {
    /** Default tone, resolved from the theme's neutral palette. */
    Default: 'default',
    /** Primary or emphasis tone. */
    Primary: 'primary',
    /** Success or positive tone. */
    Success: 'success',
    /** Warning or caution tone. */
    Warning: 'warning',
    /** Danger or negative tone. */
    Danger: 'danger',
    /** Informational or neutral-accent tone. */
    Info: 'info',
    /**
     * Accent tone for an element that stands out without carrying a judgement.
     *
     * @remarks
     * `primary` already means "this is the important one", which is a claim
     * about the content. `accent` is the option for "make this one visually
     * distinct" with no claim attached — the purple that v1 exposed as
     * `theme-wisteria` and that none of the semantic tones could absorb.
     */
    Accent: 'accent',
} as const;

export type JmTone = typeof JmTone[keyof typeof JmTone];

/**
 * Font weight.
 *
 * @remarks
 * An enum rather than an inline union so the CLI can enumerate the accepted
 * values instead of repeating them. `JmLinePattern` and `JmLineCurve` had this
 * shape already; `fontWeight` was the odd one out.
 *
 * @public
 */
export const JmFontWeight = {
    /** Regular weight. */
    Normal: 'normal',
    /** Emphasised weight. */
    Bold: 'bold',
} as const;

export type JmFontWeight = typeof JmFontWeight[keyof typeof JmFontWeight];

/**
 * Line dash style.
 *
 * @public
 */
export const JmLinePattern = {
    /** Continuous line. */
    Solid: 'solid',
    /** Dashed line. */
    Dashed: 'dashed',
    /** Dotted line. */
    Dotted: 'dotted',
} as const;

export type JmLinePattern = typeof JmLinePattern[keyof typeof JmLinePattern];

/**
 * How a line travels between its two endpoints.
 *
 * @remarks
 * A different axis from {@link JmLinePattern}: `pattern` says whether the
 * stroke is dashed, `curve` says what shape it traces. They are separable on
 * purpose - a straight dashed line and a curved dashed line both need to exist,
 * and a single `style` string (as in v1's `line_style`) could only ever express
 * one of the two.
 *
 * @public
 */
export const JmLineCurve = {
    /** Straight segment from one endpoint to the other. */
    Straight: 'straight',
    /**
     * Cubic bezier leaving each endpoint horizontally.
     *
     * @remarks
     * The default, and what v1 drew. Edges leaving a node always read better
     * when they depart along the horizontal axis: siblings sit in a column, so a
     * straight segment between two of them cuts diagonally across the layout.
     */
    Bezier: 'bezier',
} as const;

export type JmLineCurve = typeof JmLineCurve[keyof typeof JmLineCurve];

/**
 * Visual style of a single line.
 *
 * @remarks
 * Shared by two places: `JmNodeStyle.incoming` (the line connecting a node to
 * its parent) and `JmEdge.style` (lines for additional, non-hierarchical
 * relationships). One shape avoids two vocabularies for the same thing.
 *
 * @public
 */
export interface JmLineStyle {
    /** Line color, e.g. `#4a9eff`. */
    color?: string;
    /** Line width in pixels. */
    width?: number;
    /**
     * Line pattern.
     *
     * @remarks
     * Named `pattern` rather than `style` because this type is itself reached
     * through `node.style.incoming`, and `.style.style` reads badly. `pattern`
     * also covers `solid` honestly — `solid` is not a dash.
     */
    pattern?: JmLinePattern;
    /** How the line travels between its endpoints. Defaults to `bezier`. */
    curve?: JmLineCurve;
}

/**
 * Visual overrides for a single node.
 *
 * @remarks
 * Every field other than `incoming` is optional and unset fields fall back to
 * the theme. The node carries only what differs from the theme, so a theme
 * change still reaches every node that did not explicitly override anything.
 *
 * `incoming` lives on the child node: a line connects exactly one child, which
 * makes the child the natural owner. The name mirrors the layout layer
 * (`calculateNodeIncomingPoint` / `calculateNodeOutgoingPoint`).
 *
 * `incoming` itself is required even when it overrides nothing: a node always
 * has a parent line, so `node.style.incoming.color = ...` is a write that
 * needs no existence check. An empty `incoming` means "inherit the theme",
 * exactly like an absent one did before.
 *
 * @public
 */
export interface JmNodeStyle {
    /** Semantic tone for this node. Overrides background/border/color from the theme. */
    tone?: JmTone;
    /** Background color, e.g. `#ffffff`. */
    background?: string;
    /** Text color. */
    color?: string;
    /** Border color. */
    borderColor?: string;
    /** Border width in pixels. */
    borderWidth?: number;
    /** Border dash style. */
    borderStyle?: JmLinePattern;
    /** Font size in pixels. */
    fontSize?: number;
    /** Font weight. */
    fontWeight?: JmFontWeight;
    /**
     * Style of the line connecting this node to its parent.
     *
     * @remarks
     * Always present on a node - an empty object means "the theme decides".
     * Required so a caller can write `node.style.incoming.color` without
     * asking whether the line block exists.
     */
    incoming: JmLineStyle;
}

/**
 * A style that carries no overrides.
 *
 * @remarks
 * A value, not a store: a node's style is mutable (each field write is
 * reported), so no node ever holds this object. Nodes start from
 * {@link createEmptyNodeStyle} and `node.style = EMPTY_NODE_STYLE` gives the
 * node its own empty style, which is why the object is frozen - aliasing it
 * would make one node's write show up on every other node.
 *
 * @public
 */
export const EMPTY_NODE_STYLE: JmNodeStyle = Object.freeze({ incoming: Object.freeze({}) });

/**
 * Creates a style that carries no overrides, owned by one node.
 *
 * @remarks
 * The node's style and its `incoming` block are both written through, so a
 * fresh object per node is what keeps those writes local. Sharing one empty
 * object would turn `nodeA.style.tone = ...` into a change every node sees.
 *
 * @returns A new empty node style.
 *
 * @public
 */
export function createEmptyNodeStyle(): JmNodeStyle {
    return { incoming: {} };
}

/**
 * Returns the style a node stores for an assigned one.
 *
 * @remarks
 * This is the single place that decides what a node holds, so two promises are
 * kept here rather than by each caller:
 *
 * - `incoming` always exists. `node.style.incoming.color = ...` must not need
 *   an existence check, and a style object that omits the block - the shape
 *   callers wrote while the field was optional, and the shape a hand-built
 *   object still has - would otherwise store a node state that breaks it. The
 *   same goes for a block that is frozen, which can be written to no more than
 *   a missing one can: `{ ...EMPTY_NODE_STYLE, tone }` copies the frozen empty
 *   block itself.
 * - An empty style becomes the node's own copy rather than the object it was
 *   handed: {@link EMPTY_NODE_STYLE} is shared by definition, and one node's
 *   field write must not reach another.
 *
 * A style that already carries overrides and a writable block is stored as
 * given. Assigning `null` to `node.style.incoming` afterwards is rejected, not
 * normalised - that removes a required field from a live node (see
 * `JmNodeStyleManager`).
 *
 * @param style - The style being assigned.
 * @returns The style the node should hold.
 *
 * @public
 */
export function ownNodeStyle(style: JmNodeStyle): JmNodeStyle {
    if (isNodeStyleEmpty(style)) {
        return createEmptyNodeStyle();
    }
    // Required in the type, but still missing from objects built by hand or by
    // a caller written before the field became required - so the check is on
    // the value, not on the type.
    const incoming = style.incoming as JmLineStyle | null | undefined;
    if (incoming === undefined || incoming === null) {
        return { ...style, incoming: {} };
    }
    if (Object.isFrozen(incoming)) {
        return { ...style, incoming: { ...incoming } };
    }
    return style;
}

/**
 * Checks whether a node style carries no overrides.
 *
 * @remarks
 * An empty style is not the same object as {@link EMPTY_NODE_STYLE} - each
 * node holds its own - and a style built by clearing every field is a plain
 * `{ incoming: {} }` as well. All of them mean the same thing: the theme
 * decides. Callers use this to keep a style that says nothing out of the
 * output they write, so a file never grows a `"style": {}` or
 * `"style": {"incoming": {}}` block.
 *
 * @param style - The style to inspect.
 * @returns True when the style overrides nothing.
 *
 * @public
 */
export function isNodeStyleEmpty(style: JmNodeStyle): boolean {
    const keys = Object.keys(style);
    if (keys.length === 0) return true;
    if (keys.length === 1 && keys[0] === 'incoming') {
        const incoming = style.incoming;
        if (incoming !== undefined && Object.keys(incoming).length === 0) return true;
    }
    return false;
}

/**
 * A node style as it crosses a boundary where `incoming` may be absent.
 *
 * @remarks
 * An empty `incoming` and an absent one mean the same thing, and the data file
 * says it by leaving the key out: a style that only overrides `tone` stays
 * `{"tone": "primary"}` when it is read and written back.
 *
 * @public
 */
export type JmNodeStyleOutput = Omit<JmNodeStyle, 'incoming'> & { incoming?: JmLineStyle };

/**
 * Copies a node style, leaving an empty `incoming` out.
 *
 * @remarks
 * The counterpart of {@link isNodeStyleEmpty} for callers that hand a style to
 * something outside the model (a JSON document, a CLI reply): the model always
 * carries `incoming`, the output only carries it when it says something. The
 * copy is what keeps the output detached from the live model.
 *
 * @param style - The style to copy.
 * @returns A detached copy without an empty `incoming`.
 *
 * @public
 */
export function compactNodeStyle(style: JmNodeStyle): JmNodeStyleOutput {
    const copy = copyPlain(style) as JmNodeStyleOutput;
    if (copy.incoming !== undefined && Object.keys(copy.incoming).length === 0) {
        delete copy.incoming;
    }
    return copy;
}

/**
 * Colors a tone wears while a node is in one interaction state.
 *
 * @remarks
 * Both fields are optional, and an omitted one is not filled in from the
 * palette: the stylesheet's `var()` fallback keeps whatever the node already
 * shows. Writing the field is the only way to change it, which is why a theme
 * that wants the text to change in this state has to say so.
 *
 * @public
 */
export interface JmToneStateLayer {
    /** Background color in this state. Optional — omit to keep the node's current fill. */
    fillColor?: string;
    /** Text color in this state. Optional — omit to keep the node's current text color. */
    textColor?: string;
}

/**
 * The interaction states a tone can restyle.
 *
 * @remarks
 * Hover and selection are the same kind of thing — a state the pointer or a
 * click puts the node in — so a tone states both the same way. There is no
 * "normal" layer here: the resting look is the palette's own fill and text.
 *
 * @public
 */
export interface JmToneState {
    /** Colors while the pointer is over the node. Optional — omit to keep the tone unchanged. */
    hover?: JmToneStateLayer;
    /** Colors while the node is selected. Optional — omit to keep the tone unchanged. */
    selected?: JmToneStateLayer;
}

/**
 * Colors a tone resolves to.
 *
 * @remarks
 * `line` is the color of the connecting line, which usually differs from
 * `border` so that a subtree reads as one visual grouping.
 *
 * @public
 */
export interface JmTonePalette {
    /**
     * Node background color.
     *
     * @remarks
     * Every field here carries a `Color` suffix. The palette sits alongside
     * `JmNodeStyle`, which already uses `borderColor`, so `borderColor` means
     * the same thing in both places and an agent reading the JSON never has to
     * guess whether `fill` or `border` is a color or a length.
     */
    fillColor: string;
    /** Node text color. */
    textColor: string;
    /** Node border color. */
    borderColor: string;
    /** Connecting line color. */
    lineColor: string;
    /**
     * Colors for the hover and selected states.
     *
     * @remarks
     * Optional, and each state is optional inside it: a tone that says nothing
     * keeps its own fill and text when a node is hovered or selected. There is
     * no resolved counterpart — an omitted field is left to the stylesheet's
     * `var()` fallback rather than copied from the palette.
     */
    state?: JmToneState;
}

/**
 * One drop shadow, in CSS terms.
 *
 * @remarks
 * Spelled out as four numbers and a color rather than kept as a CSS string
 * like `"1px 1px 1px #666"` so it can be merged field by field — an override
 * that changes only the blur should not have to restate the offsets — and so
 * an agent writing the JSON never has to get CSS shorthand syntax right.
 *
 * @public
 */
export interface JmThemeShadowLayer {
    /** Horizontal offset in pixels. */
    offsetX: number;
    /** Vertical offset in pixels. */
    offsetY: number;
    /** Blur radius in pixels. */
    blur: number;
    /** Shadow color, e.g. `#666666`. */
    color: string;
}

/**
 * Drop shadows for the three visual states a node can be in.
 *
 * @remarks
 * States live in the theme rather than in CSS because they change the node's
 * appearance, and "how does this node look" belongs with the rest of the
 * appearance. `normal` is the resting state; `hover` and `selected` are what
 * the pointer and the selection do to it.
 *
 * @public
 */
export interface JmThemeShadow {
    /** Shadow when the node is idle. */
    normal: JmThemeShadowLayer;
    /** Shadow while the pointer is over the node. */
    hover: JmThemeShadowLayer;
    /** Shadow when the node is selected. */
    selected: JmThemeShadowLayer;
}

/**
 * A partial replacement for {@link JmThemeShadow}.
 *
 * @remarks
 * Every level is optional so a style can restyle one state, or one field of one
 * state (`hover.blur`), without restating the rest. The merged result is always
 * complete.
 *
 * @public
 */
export interface JmThemeShadowOverride {
    /** Override for the idle shadow. */
    normal?: Partial<JmThemeShadowLayer>;
    /** Override for the hover shadow. */
    hover?: Partial<JmThemeShadowLayer>;
    /** Override for the selected shadow. */
    selected?: Partial<JmThemeShadowLayer>;
}

/**
 * Partial overrides for {@link JmThemeNode}.
 *
 * @remarks
 * Identical to `Partial<JmThemeNode>` except for `shadow`, which allows
 * overriding a single state rather than all three.
 *
 * @public
 */
export type JmThemeNodeOverride = Omit<Partial<JmThemeNode>, 'shadow'> & {
    /** Override for the node shadows. */
    shadow?: JmThemeShadowOverride;
};

/**
 * Geometry and typography shared by every node.
 *
 * @public
 */
export interface JmThemeNode {
    /** Corner radius in pixels. */
    radius: number;
    /** Inner padding in pixels. */
    padding: number;
    /** Base font size in pixels. */
    fontSize: number;
    /**
     * Root node font size in pixels.
     *
     * @remarks
     * Separate from `fontSize` because the root is the one node that reads as a
     * title: v1 rendered it at 24px against a 16px body. Folding it into
     * `fontSize` would have forced every theme to pick one and lose the
     * hierarchy.
     */
    rootFontSize: number;
    /** Font family. */
    fontFamily: string;
    /**
     * Line height as a multiple of the font size.
     *
     * @remarks
     * Unitless multiplier, matching the CSS `line-height: 1.125` form, so it
     * scales with `fontSize` instead of needing a matching pixel value per size.
     */
    lineHeight: number;
    /** Default border width in pixels. */
    borderWidth: number;
    /**
     * Maximum node width in pixels before text wraps.
     *
     * @remarks
     * Wrapping is a layout input, not a detail: it decides how tall a node is,
     * which decides where its children go.
     */
    maxWidth: number;
    /** Drop shadows for the idle, hover and selected states. */
    shadow: JmThemeShadow;
}

/**
 * Geometry shared by every line of a mind map.
 *
 * @public
 */
export interface JmThemeLine {
    /** Default line width in pixels. */
    width: number;
    /** Default line pattern. Named `pattern` to match `JmLineStyle.pattern`. */
    pattern: JmLinePattern;
    /** Default curve shape. Named `curve` to match `JmLineStyle.curve`. */
    curve: JmLineCurve;
}

/**
 * Geometry of the collapse/expand control.
 *
 * @public
 */
export interface JmThemeExpander {
    /** Expander width and height in pixels. */
    size: number;
    /**
     * Corner radius in pixels.
     *
     * @remarks
     * `size / 2` gives a circle, which is what the stylesheet did with
     * `border-radius: 50%`. A number keeps it in the same units as every other
     * length here; percentage radii only make sense when the box can grow.
     */
    radius: number;
    /** Font size of the character or count drawn inside, in pixels. */
    fontSize: number;
    /** Line height of that content, in pixels. */
    lineHeight: number;
    /** Border width in pixels. */
    borderWidth: number;
}

/**
 * Complete visual theme.
 *
 * @remarks
 * Every section except `name` is optional and merged deeply over the built-in
 * preset it names, so a theme can override one tone color without restating
 * every other color.
 *
 * @public
 */
export interface JmTheme {
    /**
     * Tone used by nodes that state none of their own.
     *
     * @remarks
     * Always present after resolution: an absent `style.defaultTone` resolves
     * to `"default"`, so the render layer never needs a second fallback of its
     * own. It is a tone *name*, and the palette is looked up from `tones` at
     * render time — that is what lets a `tones` override keep reaching it.
     */
    defaultTone: string;
    /** Canvas background color. */
    background?: string;
    /** Per-tone color palettes. */
    tones?: Partial<Record<JmTone, Partial<JmTonePalette>>>;
    /** Node geometry. */
    node?: Partial<JmThemeNode>;
    /** Line geometry. */
    line?: Partial<JmThemeLine>;
    /** Expander geometry. */
    expander?: Partial<JmThemeExpander>;
}

/**
 * Style declaration for a whole mind map, as stored in the data file.
 *
 * @remarks
 * Named in the singular, like the per-node and per-edge style fields: one
 * `style` concept, with the scope decided by where it sits. `mind.style` covers
 * the whole map; `node.style` covers one node; `edge.style` covers one edge.
 * Carrying both `styles` and `style` in one document only differed by an `s`,
 * which is a trap for an agent generating the JSON.
 *
 * Read this as: "this mind map looks like this — it inherits from `theme`, then
 * overrides the fields listed below."
 *
 * Splitting inheritance from overrides into one flat declaration avoids the
 * ambiguity of a nested `{ name, ...overrides }` form, where `name` could be
 * read either as "what this theme is called" or as "which theme to inherit".
 * Here `theme` can only mean the latter.
 *
 * - `theme` names a built-in preset to inherit from. Omitted means `"default"`,
 *   so a file that only overrides a few colors does not have to name it.
 * - `defaultTone` names the tone every node without one of its own wears. It is
 *   a name rather than a palette so this declaration stays an inheritance
 *   decision: restyle the tone once in `tones` and the whole map follows.
 * - Every other field is an override applied on top of that preset, merged
 *   deeply.
 *
 * @public
 */
export interface JmStyle {
    /** Name of the built-in theme to inherit from. Defaults to `"default"`. */
    theme?: string;
    /**
     * Tone used by nodes that state none of their own.
     *
     * `Since: 2.1.0`
     *
     * @remarks
     * A tone *name*, not a palette snapshot. Storing resolved colors here would
     * freeze them: a later `tones` override, or a different preset, would no
     * longer reach the nodes that rely on this field. A name is resolved
     * through the same palette lookup a node-level tone uses, so
     * `style.tones` keeps working on top of it.
     */
    defaultTone?: string;
    /** Canvas background color. */
    background?: string;
    /** Per-tone color overrides. */
    tones?: Partial<Record<JmTone, Partial<JmTonePalette>>>;
    /** Node geometry overrides. */
    node?: JmThemeNodeOverride;
    /** Line geometry overrides. */
    line?: Partial<JmThemeLine>;
    /** Expander geometry overrides. */
    expander?: Partial<JmThemeExpander>;
}

/**
 * The only theme built into this version.
 *
 * @remarks
 * Dark mode is a separate theme, not a light/dark variant pair of the same
 * theme, because a dark palette is not a mechanical inversion of a light one.
 *
 * @public
 */
export const JSMIND_THEME_DEFAULT: JmTheme = {
    // The absence of a statement, which is what a node without a tone means.
    defaultTone: JmTone.Default,
    background: '#ffffff',
    // Filled solids with white text, taken from v1 — a node carrying a tone
    // that only tints its background barely reads as "this one is different"
    // from across the canvas. The v1 palette names that map onto these tones
    // (belizehole, nephrite, pumpkin, pomegranate) are the same hue a few
    // degrees away, so they fold in rather than getting their own entry.
    //
    // Hover and selection share a fill on purpose: the selected state is the
    // pointer's state made to stay, so a node that is both does not flicker
    // between two colours. The fills are written out rather than derived from
    // `borderColor` — a theme is a statement of colours, and a reader of this
    // file should see the exact value a state paints. Only `fillColor` is
    // stated; the text keeps the tone's own colour in both states, which the
    // stylesheet's `var()` fallback provides.
    tones: {
        default: { fillColor: '#ffffff', textColor: '#333333', borderColor: '#cccccc', lineColor: '#b0b0b0',
            state: { hover: { fillColor: '#e6e6e6' }, selected: { fillColor: '#e6e6e6' } } },
        primary: { fillColor: '#428bca', textColor: '#ffffff', borderColor: '#357ebd', lineColor: '#689ece',
            state: { hover: { fillColor: '#357ebd' }, selected: { fillColor: '#357ebd' } } },
        success: { fillColor: '#5cb85c', textColor: '#ffffff', borderColor: '#4cae4c', lineColor: '#79c279',
            state: { hover: { fillColor: '#4cae4c' }, selected: { fillColor: '#4cae4c' } } },
        warning: { fillColor: '#f0ad4e', textColor: '#ffffff', borderColor: '#eea236', lineColor: '#f2b968',
            state: { hover: { fillColor: '#eea236' }, selected: { fillColor: '#eea236' } } },
        danger:  { fillColor: '#d9534f', textColor: '#ffffff', borderColor: '#d43f3a', lineColor: '#df6f6b',
            state: { hover: { fillColor: '#d43f3a' }, selected: { fillColor: '#d43f3a' } } },
        info:    { fillColor: '#5dc0de', textColor: '#ffffff', borderColor: '#46b8da', lineColor: '#74cae3',
            state: { hover: { fillColor: '#46b8da' }, selected: { fillColor: '#46b8da' } } },
        accent:  { fillColor: '#9b59b6', textColor: '#ffffff', borderColor: '#8e44ad', lineColor: '#aa73c2',
            state: { hover: { fillColor: '#8e44ad' }, selected: { fillColor: '#8e44ad' } } },
    },
    node: {
        radius: 5,
        padding: 10,
        fontSize: 16,
        rootFontSize: 24,
        fontFamily: 'Verdana, Arial, Helvetica, sans-serif',
        lineHeight: 1.125,
        // Zero, because the stylesheet drew no border: the depth came from the
        // shadow below. Tone palettes still carry a borderColor for themes that
        // do want one.
        borderWidth: 0,
        maxWidth: 400,
        shadow: {
            normal:   { offsetX: 1, offsetY: 1, blur: 1, color: '#666666' },
            hover:    { offsetX: 2, offsetY: 2, blur: 8, color: '#000000' },
            selected: { offsetX: 2, offsetY: 2, blur: 8, color: '#000000' },
        },
    },
    line: {
        width: 2,
        pattern: JmLinePattern.Solid,
        curve: JmLineCurve.Bezier,
    },
    expander: {
        size: 13,
        radius: 6.5,
        fontSize: 8,
        lineHeight: 11,
        borderWidth: 1,
    },
};

/**
 * Built-in theme presets, keyed by name.
 *
 * @public
 */
export const JSMIND_THEME_PRESETS: Record<string, JmTheme> = {
    default: JSMIND_THEME_DEFAULT,
};

/**
 * Checks whether a value is a plain object that can be merged.
 *
 * @param value - The value to check.
 * @returns True for plain objects, false for arrays, null and primitives.
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Deeply merges theme overrides onto a base theme.
 *
 * @remarks
 * A shallow merge is not enough. `tones: { primary: { fill: "#f00" } }` merged
 * shallowly would replace the whole `primary` entry, dropping `text`, `border`
 * and `line`, and the node would render black-on-black. Deep merge keeps the
 * fields the override did not mention.
 *
 * @param base - The theme to merge onto.
 * @param override - The partial theme to apply.
 * @returns A new merged theme; neither input is mutated.
 *
 * @public
 */
export function mergeJmTheme(base: JmTheme, override: JmStyle): JmTheme {
    const result: JmTheme = { ...base };

    // `theme` names the preset to inherit from and is consumed by
    // resolveJmStyle before this runs, so there is nothing to carry over here.
    if (override.background !== undefined) {
        result.background = override.background;
    }

    // Only the fallback for nodes without a tone of their own: a node-level
    // tone still wins at render time. The name is stored as given - the palette
    // it points at is resolved then, after every `tones` override is merged.
    if (override.defaultTone !== undefined) {
        result.defaultTone = override.defaultTone;
    }

    // node/line/expander each hold scalars, so they merge one level deep with
    // the same flat merge the options layer uses. Spread the base first:
    // mergeObjects replaces a missing default wholesale, which would drop
    // every field the override did not mention.
    if (override.node) {
        // `shadow` is decomposed first: it nests further than the rest
        // (state -> layer), and `mergeObjects` cannot express that in one call.
        const { shadow: shadowOverride, ...nodeRest } = override.node;
        const merged = mergeObjects(
            { ...base.node } as Partial<JmThemeNode>,
            nodeRest as Partial<JmThemeNode>
        );
        // A shallow merge would let an override that only restyles `hover`
        // replace the whole shadow block, dropping `normal` and `selected` and
        // leaving the node with no resting shadow at all.
        const baseShadow = base.node?.shadow;
        if (baseShadow && shadowOverride) {
            merged.shadow = mergeShadow(baseShadow, shadowOverride);
        }
        result.node = merged;
    }
    if (override.line) {
        result.line = mergeObjects({ ...base.line }, override.line);
    }
    if (override.expander) {
        result.expander = mergeObjects({ ...base.expander }, override.expander);
    }

    // `tones` is the one section nested two levels deep: tone -> palette. Each
    // palette must be merged field by field, or an override that names only
    // `fillColor` would drop textColor/borderColor/lineColor and the node
    // would render black on black.
    if (override.tones) {
        result.tones = mergeTonePalettes(base.tones, override.tones);
    }

    return result;
}

/**
 * Merges shadow overrides into a complete shadow.
 *
 * @remarks
 * Two levels deep: state, then layer. Each state the override does not mention
 * is passed through, and each layer is merged field by field so `hover.blur`
 * alone is a legal override.
 *
 * @param base - The complete shadow to merge onto.
 * @param override - The partial shadow to apply.
 * @returns A new complete shadow; neither input is mutated.
 *
 * @private
 */
function mergeShadow(base: JmThemeShadow, override: JmThemeShadowOverride): JmThemeShadow {
    const result: JmThemeShadow = { ...base };

    for (const state of ['normal', 'hover', 'selected'] as const) {
        const layer = override[state];
        if (layer) {
            result[state] = mergeObjects({ ...base[state] }, layer);
        }
    }

    return result;
}

/**
 * Merges tone palette overrides into a set of palettes.
 *
 * @remarks
 * Per tone, the palette is merged field by field. Tones the override does not
 * mention are passed through untouched.
 *
 * @param base - The palettes to merge onto, possibly absent.
 * @param override - The per-tone overrides to apply.
 * @returns New palettes; neither input is mutated.
 *
 * @private
 */
function mergeTonePalettes(
    base: Partial<Record<JmTone, Partial<JmTonePalette>>> | undefined,
    override: Partial<Record<JmTone, Partial<JmTonePalette>>>
): Partial<Record<JmTone, Partial<JmTonePalette>>> {
    const tones: Partial<Record<JmTone, Partial<JmTonePalette>>> = { ...base };

    for (const key of Object.keys(override) as JmTone[]) {
        const overridePalette = override[key];
        if (!overridePalette) {
            continue;
        }
        tones[key] = mergeTonePalette(tones[key], overridePalette);
    }

    return tones;
}

/**
 * Merges one tone palette's overrides onto another.
 *
 * @remarks
 * `mergeObjects` stops one level short here: `state` is the one field of a
 * palette that nests further still (state -> layer), so an override that
 * restyles only `selected` would replace the whole `state` block and leave the
 * tone with no hover colours at all. The layers are merged one at a time, the
 * way `mergeShadow` does for the same shape.
 *
 * @param base - The palette to merge onto, possibly absent.
 * @param override - The fields to apply.
 * @returns A new palette; neither input is mutated.
 *
 * @private
 */
function mergeTonePalette(
    base: Partial<JmTonePalette> | undefined,
    override: Partial<JmTonePalette>
): Partial<JmTonePalette> {
    const merged = mergeObjects<Partial<JmTonePalette>>(base ?? {}, override);
    const baseState = base?.state;
    if (baseState && override.state) {
        merged.state = mergeToneStates(baseState, override.state);
    }
    return merged;
}

/**
 * Merges tone state overrides into the states a palette already defines.
 *
 * @remarks
 * Each state the override does not mention is passed through, and each layer
 * is merged field by field so `selected.fillColor` alone is a legal override.
 *
 * @param base - The states to merge onto.
 * @param override - The states to apply.
 * @returns New states; neither input is mutated.
 *
 * @private
 */
function mergeToneStates(base: JmToneState, override: JmToneState): JmToneState {
    const result: JmToneState = { ...base };

    for (const state of ['hover', 'selected'] as const) {
        const layer = override[state];
        if (layer) {
            result[state] = mergeObjects({ ...base[state] }, layer);
        }
    }

    return result;
}

/**
 * Checks whether a style declaration says nothing beyond the built-in default.
 *
 * @remarks
 * `mind.style` is always present now, so "the file declared nothing" is no
 * longer `undefined`: it is a declaration that only names the default preset,
 * or names nothing at all. Callers that write the declaration out - the JSON
 * serializer and the CLI's discovery summary - use this to keep a block that
 * says nothing out of the output, the way a node whose style overrides nothing
 * is kept out of the document.
 *
 * Naming `"default"` explicitly and omitting `theme` mean the same thing
 * (`resolveJmStyle` reads both as the built-in preset), so both count here.
 *
 * @param style - The declaration to inspect.
 * @returns True when the declaration declares nothing.
 *
 * @internal
 */
export function isMindStyleDefault(style: JmStyle): boolean {
    const keys = Object.keys(style);
    if (keys.length === 0) {
        return true;
    }
    return keys.length === 1 && keys[0] === 'theme' && (style.theme === undefined || style.theme === 'default');
}

/**
 * Resolves a style declaration into a complete theme.
 *
 * @remarks
 * `style.theme` picks the preset to inherit from (default `"default"`), then
 * every other field in `style` is merged on top of it, deeply.
 *
 * @param style - The style declaration, if the data carried one.
 * @returns A fully populated theme; never partial.
 * @throws {@link Error} If the named preset does not exist.
 *
 * @public
 */
export function resolveJmStyle(style?: JmStyle): JmTheme {
    if (style === undefined || style === null) {
        return { ...JSMIND_THEME_DEFAULT };
    }

    if (!isPlainObject(style)) {
        throw new Error('invalid style declaration');
    }

    const themeName = style.theme ?? 'default';
    if (typeof themeName !== 'string') {
        throw new Error('invalid theme name');
    }

    const preset = JSMIND_THEME_PRESETS[themeName];
    if (!preset) {
        throw new Error(`unknown theme: ${themeName}`);
    }

    return mergeJmTheme(preset, style);
}
