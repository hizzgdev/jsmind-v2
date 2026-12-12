/**
 * @fileoverview Tests for style and theme data structures
 */

import { test } from 'node:test';
import assert from 'node:assert';
import {
    JmTone,
    JmLinePattern,
    JSMIND_THEME_DEFAULT,
    JSMIND_THEME_PRESETS,
    mergeJmTheme,
    resolveJmStyle,
    type JmStyle,
} from '../../../src/model/data/style.ts';

test('style - JmTone has the six semantic tones plus accent', () => {
    // Five semantic roles read as a statement about the content: this one
    // succeeded, this one is in danger. `default` is the absence of a statement.
    // `accent` is deliberately not semantic — it means "make this stand out"
    // without claiming anything — so it is listed apart rather than folded into
    // the same group.
    const semantic = ['danger', 'default', 'info', 'primary', 'success', 'warning'];
    const all = [...semantic, 'accent'];
    assert.deepStrictEqual(
        Object.values(JmTone).sort(),
        [...all].sort(),
        'tones should be the six semantic colors plus accent'
    );
});

test('style - default theme defines a complete palette for every tone', () => {
    const tones = JSMIND_THEME_DEFAULT.tones;
    assert.ok(tones, 'default theme must define tones');

    for (const tone of Object.values(JmTone)) {
        const palette = tones[tone];
        assert.ok(palette, `tone ${tone} must have a palette`);
        for (const key of ['fillColor', 'textColor', 'borderColor', 'lineColor'] as const) {
            assert.strictEqual(
                typeof palette[key],
                'string',
                `tone ${tone} must define ${key}`
            );
            assert.ok(palette[key], `tone ${tone}.${key} must not be empty`);
        }
    }
});

test('style - default theme has geometry for node, line and expander', () => {
    assert.ok(JSMIND_THEME_DEFAULT.node);
    assert.ok(JSMIND_THEME_DEFAULT.line);
    assert.ok(JSMIND_THEME_DEFAULT.expander);

    assert.strictEqual(typeof JSMIND_THEME_DEFAULT.node.radius, 'number');
    assert.strictEqual(typeof JSMIND_THEME_DEFAULT.node.padding, 'number');
    assert.strictEqual(typeof JSMIND_THEME_DEFAULT.node.fontSize, 'number');
    assert.strictEqual(typeof JSMIND_THEME_DEFAULT.node.fontFamily, 'string');
    assert.strictEqual(typeof JSMIND_THEME_DEFAULT.line.width, 'number');
    assert.strictEqual(typeof JSMIND_THEME_DEFAULT.expander.size, 'number');
});

test('style - default theme carries no theme name of its own', () => {
    // JmTheme is the resolved result, not a declaration. A `name` here is what
    // made `{ name, ...overrides }` ambiguous to begin with.
    assert.strictEqual(
        Object.prototype.hasOwnProperty.call(JSMIND_THEME_DEFAULT, 'name'),
        false,
        'a resolved theme has no name field'
    );
});

test('style - only the default preset is built in', () => {
    assert.deepStrictEqual(
        Object.keys(JSMIND_THEME_PRESETS),
        ['default'],
        'first version ships exactly one preset'
    );
});

test('style - default theme states a hover and selected fill for every tone', () => {
    // Selection is a state a tone can colour, so the built-in theme has to say
    // something for each one: a tone that stated nothing would make a selected
    // node look exactly like an unselected one - which is the bug the state
    // fields exist to fix.
    const tones = JSMIND_THEME_DEFAULT.tones;
    assert.ok(tones, 'default theme must define tones');

    for (const tone of Object.values(JmTone)) {
        const state = tones[tone]?.state;
        const hover = state?.hover ?? {};
        const selected = state?.selected ?? {};
        assert.strictEqual(typeof hover.fillColor, 'string', `tone ${tone} must give hover a fill`);
        assert.strictEqual(typeof selected.fillColor, 'string', `tone ${tone} must give selection a fill`);
        // The text is deliberately left to the tone's own colour in both
        // states; stating it would be a second source for the same value.
        assert.strictEqual(hover.textColor, undefined, `tone ${tone} must not restate hover text`);
        assert.strictEqual(selected.textColor, undefined, `tone ${tone} must not restate selected text`);
    }
});

test('style - mergeJmTheme keeps the other state when an override restyles one', () => {
    // `state` is the one field of a palette that nests further than one level,
    // so a field-by-field merge has to reach into it. Without that, overriding
    // `selected` alone replaces the whole block and the tone silently loses its
    // hover colours.
    const basePrimary = JSMIND_THEME_DEFAULT.tones![JmTone.Primary]!;

    const merged = mergeJmTheme(JSMIND_THEME_DEFAULT, {
        tones: { [JmTone.Primary]: { state: { selected: { fillColor: '#010203' } } } },
    });
    const mergedPrimary = merged.tones![JmTone.Primary]!;

    assert.strictEqual(mergedPrimary.state?.selected?.fillColor, '#010203', 'selection takes the override');
    assert.strictEqual(
        mergedPrimary.state?.hover?.fillColor,
        basePrimary.state?.hover?.fillColor,
        'hover must survive an override that only names selection'
    );
    assert.strictEqual(mergedPrimary.fillColor, basePrimary.fillColor, 'the resting fill is untouched');
    assert.strictEqual(
        JSMIND_THEME_DEFAULT.tones![JmTone.Primary]!.state?.selected?.fillColor,
        basePrimary.state!.selected!.fillColor,
        'the default theme must not be mutated'
    );
});

test('style - a tone may state a state colour without the other of the pair', () => {
    // The omission is the contract: nothing fills a missing text colour in from
    // the palette, because the stylesheet's var() fallback keeps the node's own
    // colour. A resolved value here would be a second source for it.
    const merged = mergeJmTheme(JSMIND_THEME_DEFAULT, {
        tones: { [JmTone.Primary]: { state: { selected: { fillColor: '#010203' } } } },
    });

    assert.strictEqual(merged.tones![JmTone.Primary]!.state?.selected?.textColor, undefined,
        'a text colour the theme did not state must stay absent');
});

test('style - mergeJmTheme deep merges tone palettes', () => {
    // Regression guard for the shallow-merge trap: overriding only fillColor
    // must keep textColor/borderColor/lineColor. A shallow merge would drop
    // them and the node would render black-on-black.
    const basePrimary = JSMIND_THEME_DEFAULT.tones![JmTone.Primary]!;

    const merged = mergeJmTheme(JSMIND_THEME_DEFAULT, {
        tones: { [JmTone.Primary]: { fillColor: '#ff0000' } },
    });

    const mergedPrimary = merged.tones![JmTone.Primary]!;
    assert.strictEqual(mergedPrimary.fillColor, '#ff0000', 'fillColor should be overridden');
    assert.strictEqual(mergedPrimary.textColor, basePrimary.textColor, 'textColor must survive');
    assert.strictEqual(mergedPrimary.borderColor, basePrimary.borderColor, 'borderColor must survive');
    assert.strictEqual(mergedPrimary.lineColor, basePrimary.lineColor, 'lineColor must survive');
});

test('style - mergeJmTheme does not mutate its inputs', () => {
    const baseSnapshot = JSON.parse(JSON.stringify(JSMIND_THEME_DEFAULT));

    const override: JmStyle = { tones: { [JmTone.Primary]: { fillColor: '#123456' } } };
    const overrideSnapshot = JSON.parse(JSON.stringify(override));

    mergeJmTheme(JSMIND_THEME_DEFAULT, override);

    assert.deepStrictEqual(JSMIND_THEME_DEFAULT, baseSnapshot, 'base must be untouched');
    assert.deepStrictEqual(override, overrideSnapshot, 'override must be untouched');
});

test('style - mergeJmTheme merges geometry sections one level deep', () => {
    const merged = mergeJmTheme(JSMIND_THEME_DEFAULT, { node: { radius: 20 } });

    assert.strictEqual(merged.node!.radius, 20, 'radius should be overridden');
    assert.strictEqual(
        merged.node!.padding,
        JSMIND_THEME_DEFAULT.node!.padding,
        'padding must survive'
    );
    assert.strictEqual(
        merged.node!.fontSize,
        JSMIND_THEME_DEFAULT.node!.fontSize,
        'fontSize must survive'
    );
});

test('style - mergeJmTheme ignores the theme field', () => {
    // `theme` names the preset to inherit from and is consumed by
    // resolveJmStyle. It must not leak into the resolved theme.
    const merged = mergeJmTheme(JSMIND_THEME_DEFAULT, { theme: 'default', background: '#222' });

    assert.strictEqual(merged.background, '#222', 'background applies');
    assert.strictEqual(
        Object.prototype.hasOwnProperty.call(merged, 'theme'),
        false,
        'theme must not appear in the resolved result'
    );
});

test('style - resolveJmStyle with no argument returns the default theme', () => {
    assert.deepStrictEqual(resolveJmStyle(), JSMIND_THEME_DEFAULT);
});

test('style - resolveJmStyle inherits default when theme is not named', () => {
    // The point of the flat declaration: inheriting is the default, so a file
    // that only overrides a colour does not have to name the preset.
    const resolved = resolveJmStyle({ background: '#101010' });

    assert.strictEqual(resolved.background, '#101010', 'override applies');
    assert.deepStrictEqual(
        resolved.tones,
        JSMIND_THEME_DEFAULT.tones,
        'tones inherited from default'
    );
    assert.deepStrictEqual(
        resolved.node,
        JSMIND_THEME_DEFAULT.node,
        'geometry inherited from default'
    );
});

test('style - resolveJmStyle honours an explicit theme name', () => {
    const resolved = resolveJmStyle({ theme: 'default', background: '#333333' });

    assert.strictEqual(resolved.background, '#333333');
    assert.deepStrictEqual(resolved.tones, JSMIND_THEME_DEFAULT.tones);
});

test('style - resolveJmStyle deep merges overrides onto the inherited preset', () => {
    const resolved = resolveJmStyle({
        theme: 'default',
        tones: { [JmTone.Danger]: { fillColor: '#000000' } },
    });

    assert.strictEqual(resolved.tones![JmTone.Danger]!.fillColor, '#000000', 'override applied');
    assert.strictEqual(
        resolved.tones![JmTone.Danger]!.textColor,
        JSMIND_THEME_DEFAULT.tones![JmTone.Danger]!.textColor,
        'unmentioned palette fields come from the preset'
    );
    assert.strictEqual(
        resolved.tones![JmTone.Primary]!.fillColor,
        JSMIND_THEME_DEFAULT.tones![JmTone.Primary]!.fillColor,
        'other tones are untouched'
    );
});

test('style - resolveJmStyle throws on an unknown theme name', () => {
    assert.throws(() => resolveJmStyle({ theme: 'nope' }), /unknown theme: nope/);
});

test('style - resolveJmStyle throws on a non-string theme name', () => {
    assert.throws(
        () => resolveJmStyle({ theme: 42 } as unknown as JmStyle),
        /invalid theme name/
    );
});

test('style - resolveJmStyle throws on a non-object declaration', () => {
    assert.throws(
        () => resolveJmStyle('default' as unknown as JmStyle),
        /invalid style declaration/
    );
});

test('style - JmLinePattern exposes the three line patterns', () => {
    assert.deepStrictEqual(
        Object.values(JmLinePattern).sort(),
        ['dashed', 'dotted', 'solid']
    );
});

test('style - default theme carries the v1 geometry values', () => {
    // These are the numbers the stylesheet used, ported rather than retuned.
    // Changing one is a visual change to every map, so the test pins them.
    const node = JSMIND_THEME_DEFAULT.node;
    assert.ok(node);
    assert.strictEqual(node.padding, 10);
    assert.strictEqual(node.radius, 5);
    assert.strictEqual(node.fontSize, 16);
    assert.strictEqual(node.rootFontSize, 24);
    assert.strictEqual(node.lineHeight, 1.125);
    assert.strictEqual(node.maxWidth, 400);
    assert.match(node.fontFamily, /Verdana/);
    // Zero: v1 drew no node border and got its depth from the shadow.
    assert.strictEqual(node.borderWidth, 0);
});

test('style - default theme defines a shadow for every state', () => {
    const shadow = JSMIND_THEME_DEFAULT.node?.shadow;
    assert.ok(shadow, 'default theme must define node shadows');

    for (const state of ['normal', 'hover', 'selected'] as const) {
        const layer = shadow[state];
        assert.ok(layer, `${state} shadow must exist`);
        for (const key of ['offsetX', 'offsetY', 'blur'] as const) {
            assert.strictEqual(typeof layer[key], 'number', `${state}.${key} must be a number`);
        }
        assert.strictEqual(typeof layer.color, 'string', `${state}.color must be a string`);
    }
});

test('style - expander carries the v1 geometry', () => {
    const expander = JSMIND_THEME_DEFAULT.expander;
    assert.ok(expander);
    assert.strictEqual(expander.size, 13);
    assert.strictEqual(expander.radius, 6.5, 'half of size, i.e. the circle the stylesheet drew');
    assert.strictEqual(expander.fontSize, 8);
    assert.strictEqual(expander.lineHeight, 11);
    assert.strictEqual(expander.borderWidth, 1);
});

test('style - mergeJmTheme deep merges one shadow state without losing the others', () => {
    const merged = mergeJmTheme(JSMIND_THEME_DEFAULT, {
        node: { shadow: { hover: { blur: 16 } } },
    });
    const shadow = merged.node?.shadow;
    assert.ok(shadow);

    assert.strictEqual(shadow.hover.blur, 16, 'the overridden field');
    assert.strictEqual(shadow.hover.offsetX, 2, 'siblings inside the same layer survive');
    assert.strictEqual(shadow.normal.blur, 1, 'states the override did not mention survive');
    assert.strictEqual(shadow.selected.blur, 8);
});

test('style - mergeJmTheme leaves the shadow untouched when the override omits it', () => {
    const merged = mergeJmTheme(JSMIND_THEME_DEFAULT, { node: { padding: 20 } });
    assert.strictEqual(merged.node?.padding, 20);
    assert.deepStrictEqual(merged.node?.shadow, JSMIND_THEME_DEFAULT.node?.shadow);
});

test('style - mergeJmTheme composes shadow over an inherited preset', () => {
    const merged = resolveJmStyle({ node: { shadow: { normal: { color: '#ff0000' } } } });
    assert.strictEqual(merged.node?.shadow.normal.color, '#ff0000');
    assert.strictEqual(merged.node?.shadow.normal.offsetX, 1, 'rest of the layer kept');
    assert.strictEqual(merged.node?.shadow.hover.blur, 8, 'other states kept');
});

// ---------------------------------------------------------------------------
// defaultTone — the document-level fallback
// ---------------------------------------------------------------------------

test('style - the default theme names the tone it falls back to', () => {
    // Resolved themes always carry this field, which is what lets the render
    // layer read one fallback instead of inventing a second.
    assert.strictEqual(JSMIND_THEME_DEFAULT.defaultTone, JmTone.Default);
    assert.strictEqual(resolveJmStyle().defaultTone, JmTone.Default);
});

test('style - mergeJmTheme carries a declared defaultTone onto the preset', () => {
    const merged = mergeJmTheme(JSMIND_THEME_DEFAULT, { defaultTone: JmTone.Primary });

    assert.strictEqual(merged.defaultTone, JmTone.Primary);
    assert.strictEqual(merged.background, JSMIND_THEME_DEFAULT.background, 'other fields survive');
});

test('style - mergeJmTheme keeps the preset defaultTone when the override is silent', () => {
    // A document that overrides only a color must not lose the fallback: the
    // field is resolved, not declared, so "absent" has to mean "inherit".
    const merged = mergeJmTheme(JSMIND_THEME_DEFAULT, { background: '#101010' });

    assert.strictEqual(merged.defaultTone, JmTone.Default);
});

test('style - resolveJmStyle resolves defaultTone and leaves tones overrides on top', () => {
    // The reason this field stores a name rather than a palette: the palette is
    // looked up afterwards, so an override written next to defaultTone still
    // reaches the nodes that rely on it.
    const resolved = resolveJmStyle({
        defaultTone: JmTone.Warning,
        tones: { [JmTone.Warning]: { fillColor: '#fff000' } },
    });

    assert.strictEqual(resolved.defaultTone, JmTone.Warning);
    const warning = resolved.tones?.[JmTone.Warning];
    assert.strictEqual(warning?.fillColor, '#fff000', 'the override applies');
    assert.strictEqual(
        warning?.textColor,
        JSMIND_THEME_DEFAULT.tones?.[JmTone.Warning]?.textColor,
        'the rest of the palette survives, so the name still resolves to a full one'
    );
});

test('style - resolveJmStyle does not inject defaultTone into a declaration', () => {
    const declaration: JmStyle = { background: '#000000' };

    resolveJmStyle(declaration);

    assert.deepStrictEqual(declaration, { background: '#000000' }, 'the input is untouched');
});
