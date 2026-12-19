/**
 * Optional host-side gestures for jsMind, published as the `jsmind/interact`
 * subpath. The core library does not listen to browser input events.
 *
 * @packageDocumentation
 */

export { attach } from './session.ts';

export {
    DEFAULT_GROUPS,
    type InteractAction,
    type Interactable,
    type InteractBinding,
    type InteractCommand,
    type InteractCommands,
    type InteractContext,
    type InteractGroupName,
    type InteractHandle,
    type InteractMind,
    type InteractModifier,
    type InteractMindNode,
    type InteractOptions,
    type InteractTarget,
    type InteractViewport,
    type JmHitPlacementDest,
    type JmHitPlacementResult,
    type JmHitTargetInput,
    type JmHitTargetResult,
} from './types.ts';

export {
    PIXELS_PER_WHEEL_LINE,
    PRESET_GROUPS,
    TOUCH_DOUBLE_TAP_MS,
    TOUCH_DOUBLE_TAP_PX,
    TOUCH_PAN_SLOP_PX,
    ZOOM_PER_WHEEL_PIXEL,
    bindingKey,
    matchBinding,
    resolveBindings,
} from './bindings.ts';

