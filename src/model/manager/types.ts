import type { JmNode } from '../data/node.ts';

/**
 * Callback invoked for every field change observed through a managed proxy.
 *
 * @remarks
 * Both managers in this package report through this one shape: a write to a
 * node field arrives with the field name as `property`, and a write to a field
 * of the node's style - or of `style.incoming` - arrives as a change of the
 * `style` property itself. Callers that only care whether a node needs
 * repainting therefore do not have to know which field moved, and a sub-field
 * write produces the same event shape as a whole-object assignment.
 *
 * A style change also carries the same payload on both paths: `oldValue` and
 * `newValue` are detached copies of the whole style as it was before and after
 * the write, not the one field that moved. A listener compares styles, and the
 * copies keep their values after the model moves on.
 *
 * A callback rather than a reference to {@link JmMind} keeps these modules free
 * of `model/mind.ts` - `mind.ts` imports them, so importing back would be a
 * cycle.
 *
 * @internal
 */
export type NodeChangeHandler = (
    node: JmNode,
    property: string,
    oldValue: unknown,
    newValue: unknown
) => void;
