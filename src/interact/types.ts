/**
 * Public types for the optional `jsmind/interact` module.
 *
 * @packageDocumentation
 */

import type { JmViewportMode } from '../common/option.ts';
import type {
    JmDragGhostBox,
    JmDragPlacementResult,
    JmDragTargetExpander,
    JmHitPlacementDest,
    JmHitPlacementResult,
    JmHitTargetInput,
    JmHitTargetResult,
} from '../view/handle.ts';

export type {
    JmDragGhostBox,
    JmDragPlacementResult,
    JmDragTargetExpander,
    JmHitPlacementDest,
    JmHitPlacementResult,
    JmHitTargetInput,
    JmHitTargetResult,
};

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
 * `zoom`, `pan`, `fit` and `select` go through `jm.commander`. `toggleFold` and
 * `moveNode` are interact-module commands: `toggleFold` writes `node.folded`,
 * `moveNode` calls `jm.mind.moveNode`, and neither adds a method to
 * `jm.commander`.
 *
 * `select` names the one call, `jm.commander.selectNodes`, for both directions
 * of the gesture: a click that hit a node passes `[id]`, which selects that one
 * node, and a click that hit the background passes `[]`, which clears the
 * selection.
 *
 * @public
 */
export type InteractCommand = 'zoom' | 'pan' | 'fit' | 'toggleFold' | 'moveNode' | 'select';

/**
 * Named preset groups that `attach` can enable.
 *
 * `viewport` and `browse` have bindings in this release. `browse` folds a node
 * when its expander is clicked, selects a node when it is clicked, and clears
 * the selection when the background is clicked. `editing` has one binding: a
 * drag on a node moves that node. It is not in {@link DEFAULT_GROUPS}, so a
 * host opens editing by naming it.
 *
 * @public
 */
export type InteractGroupName = 'viewport' | 'browse' | 'editing';

/**
 * Groups `attach(jm)` enables when the caller does not pass `groups`.
 *
 * `browse` is included, so a default `attach(jm)` already folds a node when
 * its expander is clicked and keeps one node selected from ordinary clicks.
 *
 * @public
 */
export const DEFAULT_GROUPS: readonly InteractGroupName[] = ['viewport', 'browse'];

/**
 * The part of a node `attach` reads: what folding shows, which text a drag
 * preview copies, and enough shape to tell whether a node is the root.
 *
 * @public
 */
export interface InteractMindNode {
    readonly id: string;
    folded: boolean;
    readonly parent: { readonly id: string } | null;
    readonly content: { getText(): string };
}

/**
 * The part of the model `attach` reads. A real `JmMind` satisfies this;
 * tests can pass a stub.
 *
 * @public
 */
export interface InteractMind {
    readonly root: { readonly id: string };
    findNodeById(id: string): InteractMindNode | null;
    moveNode(nodeId: string, dest: JmHitPlacementDest): unknown;
}

/**
 * The command surface `attach` uses. A real `JsMind` instance satisfies this;
 * tests can pass a stub.
 *
 * @public
 */
export interface Interactable {
    readonly commander: InteractCommands;
    readonly mind: InteractMind | null;
}

/**
 * Viewport commands, the selection command, the host-container query `attach`
 * binds listeners on, and the two hit queries used to classify a pointer and to
 * find where a dragged node would land.
 *
 * @public
 */
export interface InteractCommands {
    getContainer(): HTMLElement;
    getViewport(): InteractViewport;
    hitTarget(input: JmHitTargetInput): JmHitTargetResult;
    hitPlacement(movingNodeId: string, input: JmHitTargetInput): JmHitPlacementResult;
    /**
     * Chooses the parent a dragged node would join from where its ghost is.
     */
    dragPlacement(movingNodeId: string, ghost: JmDragGhostBox): JmDragPlacementResult;
    /**
     * Selects a set of nodes, replacing the current selection, or clears it
     * with `[]` or `null`.
     *
     * `Since: 2.5.0`
     *
     * @remarks
     * Same call `jm.commander.selectNodes` publishes. Declared here so the
     * module's `select` command has one method to reach for in both
     * directions, and so a host stubbing the surface knows what a click does.
     * A host's own `run` can call it with several ids to select them all.
     */
    selectNodes(nodeIds: readonly string[] | null): void;
    /**
     * Reads which nodes are selected.
     *
     * `Since: 2.5.0`
     *
     * @remarks
     * Same call `jm.commander.getSelectedNodeIds` publishes. A host's own
     * `run` can read the current selection here, for example to add the
     * clicked node to it.
     *
     * @returns A copy of the selected node ids. Empty when nothing is selected.
     */
    getSelectedNodeIds(): string[];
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
/**
 * A modifier key a binding can require.
 *
 * `Since: 2.5.0`
 *
 * `ctrl` is the Control key and `meta` is the Command key (Meta).
 *
 * @public
 */
export type InteractModifier = 'ctrl' | 'meta' | 'shift' | 'alt';

/**
 * One binding: an action, an optional target, optional modifier keys, and
 * either a built-in command or a caller-supplied `run`.
 *
 * A missing `target` means the binding is unrestricted. Later bindings replace
 * earlier ones that share the same `action`, `target` and `modifiers`; a more
 * specific target wins at event time over an unrestricted rule.
 *
 * `modifiers` lists the keys that must be held, and held alone, for the
 * binding to run: a click with exactly those modifiers runs it. A binding with
 * modifiers is a separate entry from the same `action` and `target` without
 * them, so it does not replace that one. When modifiers are held but no
 * binding requires exactly those, the binding without modifiers runs. The
 * library declares no binding with modifiers of its own.
 *
 * @public
 */
export interface InteractBinding {
    action: InteractAction;
    target?: InteractTarget;
    /**
     * Modifier keys that must be held, and held alone, for the binding to run.
     *
     * `Since: 2.5.0`
     */
    modifiers?: readonly InteractModifier[];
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
    commander: InteractCommands;
    container: HTMLElement;
}
