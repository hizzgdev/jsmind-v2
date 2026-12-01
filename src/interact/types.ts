/**
 * Public types for the optional `jsmind/interact` module.
 *
 * @packageDocumentation
 */

import type { JmViewportMode } from '../common/option.ts';
import type { JmHitTargetInput, JmHitTargetResult } from '../view/handle.ts';

export type { JmHitTargetInput, JmHitTargetResult };

/**
 * The browser gesture a binding answers.
 *
 * @public
 */
export type InteractAction = 'click' | 'dblclick' | 'drag' | 'wheel';

/**
 * What a pointer or click landed on.
 *
 * `expander` is more specific than `node`. A binding with no `target` matches
 * any of these.
 *
 * @public
 */
export type InteractTarget = 'node' | 'expander' | 'background';

/**
 * Built-in commands this module can run.
 *
 * `zoom`, `pan` and `fit` go through `jm.commands`. `toggleFold` is an
 * interact-module command: it writes `node.folded` on the model and does not
 * add a method to `jm.commands`.
 *
 * @public
 */
export type InteractCommand = 'zoom' | 'pan' | 'fit' | 'toggleFold';

/**
 * Named preset groups that `attach` can enable.
 *
 * `viewport` and `browse` have bindings in this release. `editing` is
 * registered so callers can name it, but it still ships with no bindings.
 *
 * @public
 */
export type InteractGroupName = 'viewport' | 'browse' | 'editing';

/**
 * Groups `attach(jm)` enables when the caller does not pass `groups`.
 *
 * `browse` is included, so a default `attach(jm)` already folds a node when
 * its expander is clicked.
 *
 * @public
 */
export const DEFAULT_GROUPS: readonly InteractGroupName[] = ['viewport', 'browse'];

/**
 * The command surface `attach` uses. A real `JsMind` instance satisfies this;
 * tests can pass a stub.
 *
 * @public
 */
export interface Interactable {
    readonly commands: InteractCommands;
    readonly mind: { findNodeById(id: string): { folded: boolean } | null } | null;
}

/**
 * Viewport commands, the host-container query `attach` binds listeners on,
 * and the hitTarget query used to classify a pointer.
 *
 * @public
 */
export interface InteractCommands {
    getContainer(): HTMLElement;
    getViewport(): InteractViewport;
    hitTarget(input: JmHitTargetInput): JmHitTargetResult;
    panBy(dx: number, dy: number): void;
    zoomTo(scale: number, anchor?: { x: number; y: number }): void;
    fitToView(mode?: 'shrink' | 'fit'): void;
}

/**
 * The fields `attach` reads from {@link InteractCommands.getViewport}.
 *
 * @public
 */
export interface InteractViewport {
    mode: JmViewportMode;
    canPan: boolean;
    scale: number;
    x: number;
    y: number;
}

/**
 * One binding: an action, an optional target, and either a built-in command or
 * a caller-supplied `run`.
 *
 * A missing `target` means the binding is unrestricted. Later bindings replace
 * earlier ones that share the same `action` and `target`; a more specific
 * target wins at event time over an unrestricted rule.
 *
 * @public
 */
export interface InteractBinding {
    action: InteractAction;
    target?: InteractTarget;
    command?: InteractCommand;
    run?: (context: InteractContext) => void;
}

/**
 * Options for {@link attach}.
 *
 * @public
 */
export interface InteractOptions {
    groups?: readonly InteractGroupName[];
    bindings?: readonly InteractBinding[];
}

/**
 * The handle returned by `attach`. `detach()` removes only this attachment's
 * listeners. Two maps on the same page each hold their own handle; detaching
 * one does not affect the other.
 *
 * @public
 */
export interface InteractHandle {
    detach(): void;
}

/**
 * The context handed to a binding's `run` function.
 *
 * @public
 */
export interface InteractContext {
    action: InteractAction;
    target: InteractTarget;
    hit: JmHitTargetResult;
    event: Event;
    jm: Interactable;
    commands: InteractCommands;
    container: HTMLElement;
}
