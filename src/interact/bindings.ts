/**
 * Preset groups and the merge rule for `attach` bindings.
 *
 * @packageDocumentation
 */

import {
    DEFAULT_GROUPS,
    type InteractAction,
    type InteractBinding,
    type InteractGroupName,
    type InteractModifier,
    type InteractOptions,
    type InteractTarget,
} from './types.ts';

/**
 * Wheel zoom: keep the map point under the pointer still. The constant is the
 * same one `artifact/shell.js` and the playground used before this module.
 */
export const ZOOM_PER_WHEEL_PIXEL = 0.0015;

/** `deltaMode === 1` reports lines; browsers treat a line as 16 CSS pixels. */
export const PIXELS_PER_WHEEL_LINE = 16;

/**
 * Touch and pen pointers must move this far, in CSS pixels, before a
 * one-finger pan starts. Mouse and unmarked pointers keep the existing
 * any-nonzero-movement rule and do not use this slop.
 */
export const TOUCH_PAN_SLOP_PX = 10;

/**
 * Maximum interval, in milliseconds, between two touch or pen lifts that
 * count as a double-tap and fire the existing `dblclick` binding.
 */
export const TOUCH_DOUBLE_TAP_MS = 300;

/**
 * Maximum distance, in CSS pixels, between two touch or pen lifts that
 * count as a double-tap.
 */
export const TOUCH_DOUBLE_TAP_PX = 24;

/** Bindings for the `viewport` group. */
const VIEWPORT_BINDINGS: readonly InteractBinding[] = [
    { action: 'wheel', command: 'zoom' },
    { action: 'drag', target: 'background', command: 'pan' },
    { action: 'drag', target: 'node', command: 'pan' },
    { action: 'dblclick', target: 'background', command: 'fit' },
];

/**
 * Bindings for the `browse` group.
 *
 * The two selection rules share one command: a click on a node selects it, a
 * click on the background clears the selection. `select` is not bound on the
 * expander - that target has its own binding, and a more specific target wins,
 * so clicking the control still only folds.
 */
const BROWSE_BINDINGS: readonly InteractBinding[] = [
    { action: 'click', target: 'expander', command: 'toggleFold' },
    { action: 'click', target: 'node', command: 'select' },
    { action: 'click', target: 'background', command: 'select' },
];

/** Bindings for the `editing` group. */
const EDITING_BINDINGS: readonly InteractBinding[] = [
    { action: 'drag', target: 'node', command: 'moveNode' },
];

/**
 * Preset bindings by group name. `editing` holds one binding: a drag on a node
 * moves that node. It is deliberately absent from {@link DEFAULT_GROUPS}.
 */
export const PRESET_GROUPS: Record<InteractGroupName, readonly InteractBinding[]> = {
    viewport: VIEWPORT_BINDINGS,
    browse: BROWSE_BINDINGS,
    editing: EDITING_BINDINGS,
};

/** Order the modifier names are written in, so a list means the same key in any order. */
const MODIFIER_ORDER: readonly InteractModifier[] = ['ctrl', 'meta', 'shift', 'alt'];

/**
 * The modifier keys held on an event, in a fixed order.
 *
 * @param event - The event that happened.
 * @returns The held modifiers. Empty when none is held or the event has no
 * modifier state.
 */
export function eventModifiers(event: Event): InteractModifier[] {
    const mouse = event as Partial<MouseEvent>;
    const held: InteractModifier[] = [];
    if (mouse.ctrlKey === true) {
        held.push('ctrl');
    }
    if (mouse.metaKey === true) {
        held.push('meta');
    }
    if (mouse.shiftKey === true) {
        held.push('shift');
    }
    if (mouse.altKey === true) {
        held.push('alt');
    }
    return held;
}

/**
 * Normalizes a modifier list: duplicates dropped, fixed order. An empty list
 * means the same as no modifiers.
 *
 * @param modifiers - The list a binding declares, or the keys held.
 * @returns A stable string, empty when no modifier is named.
 */
function modifierKey(modifiers?: readonly InteractModifier[]): string {
    if (!modifiers || modifiers.length === 0) {
        return '';
    }
    return MODIFIER_ORDER.filter((name) => modifiers.includes(name)).join('+');
}

/**
 * A map key for one `action` + `target` pair and its modifiers. Unrestricted
 * bindings use `*`. The modifiers are part of the key, so a binding with
 * modifiers does not replace the same `action` and `target` without them.
 *
 * @param action - The gesture.
 * @param target - The hit target, or omitted for an unrestricted rule.
 * @param modifiers - The modifier keys the binding requires, if any.
 * @returns A stable key used while merging.
 */
export function bindingKey(
    action: InteractAction,
    target?: InteractTarget,
    modifiers?: readonly InteractModifier[]
): string {
    const key = `${action}:${target ?? '*'}`;
    const mods = modifierKey(modifiers);
    return mods === '' ? key : `${key}:${mods}`;
}

/**
 * Merges preset groups and caller bindings.
 *
 * Groups are applied in the order they are listed; later groups replace an
 * earlier binding with the same `action`, `target` and `modifiers`. The caller's `bindings`
 * are applied last and win the same way.
 *
 * @param options - The `groups` and `bindings` passed to `attach`.
 * @returns The resolved list, in merge order, with earlier same-key entries dropped.
 */
export function resolveBindings(options?: InteractOptions): InteractBinding[] {
    const groups = options?.groups ?? DEFAULT_GROUPS;
    const merged = new Map<string, InteractBinding>();
    for (const name of groups) {
        const preset = PRESET_GROUPS[name];
        if (!preset) {
            throw new Error(`unknown interact group: ${String(name)}`);
        }
        for (const binding of preset) {
            merged.set(bindingKey(binding.action, binding.target, binding.modifiers), binding);
        }
    }
    if (options?.bindings) {
        for (const binding of options.bindings) {
            merged.set(bindingKey(binding.action, binding.target, binding.modifiers), binding);
        }
    }
    return [...merged.values()];
}

/**
 * Picks the binding that should run for a hit.
 *
 * A rule whose target matches the hit wins over an unrestricted rule for the
 * same action. No match means the event is ignored.
 *
 * Modifiers are matched exactly. When `modifiers` names held keys, a binding
 * that requires exactly those keys is preferred. When there is none, or no
 * modifier is held, a binding that requires no modifiers is chosen - so a
 * modifier the host did not bind for behaves like the plain gesture.
 *
 * @param bindings - The resolved list from {@link resolveBindings}.
 * @param action - The gesture that just happened.
 * @param target - What the event landed on.
 * @param modifiers - The modifier keys held, if any.
 * @returns The chosen binding, or `undefined`.
 */
export function matchBinding(
    bindings: readonly InteractBinding[],
    action: InteractAction,
    target: InteractTarget,
    modifiers?: readonly InteractModifier[]
): InteractBinding | undefined {
    const held = modifierKey(modifiers);
    if (held !== '') {
        const exact = pickByTarget(bindings, action, target, held);
        if (exact) {
            return exact;
        }
    }
    return pickByTarget(bindings, action, target, '');
}

/**
 * Picks the binding for an action and target among bindings whose modifiers
 * equal `mods`.
 *
 * @param bindings - The resolved list.
 * @param action - The gesture.
 * @param target - What the event landed on.
 * @param mods - The normalized modifier key the binding must have.
 * @returns The chosen binding, or `undefined`.
 */
function pickByTarget(
    bindings: readonly InteractBinding[],
    action: InteractAction,
    target: InteractTarget,
    mods: string
): InteractBinding | undefined {
    let unrestricted: InteractBinding | undefined;
    for (const binding of bindings) {
        if (binding.action !== action || modifierKey(binding.modifiers) !== mods) {
            continue;
        }
        if (binding.target === target) {
            return binding;
        }
        if (binding.target === undefined) {
            unrestricted = binding;
        }
    }
    return unrestricted;
}
