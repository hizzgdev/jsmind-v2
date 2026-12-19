/**
 * @fileoverview attach / detach behaviour for the viewport and browse groups.
 */

import assert from 'node:assert/strict';
import { afterEach, before, beforeEach, describe, it } from 'node:test';

import {
    PIXELS_PER_WHEEL_LINE,
    ZOOM_PER_WHEEL_PIXEL,
    attach,
} from '../../src/interact/index.ts';
import type {
    Interactable,
    InteractCommands,
    InteractHandle,
    InteractMind,
    InteractMindNode,
    InteractViewport,
    JmDragGhostBox,
    JmDragPlacementResult,
    JmHitPlacementDest,
    JmHitPlacementResult,
    JmHitTargetInput,
    JmHitTargetResult,
} from '../../src/interact/index.ts';
import { initDom } from '../setup/jsdom.ts';

interface ZoomCall {
    scale: number;
    anchor?: { x: number; y: number };
}

interface PlacementCall {
    nodeId: string;
    input: JmHitTargetInput;
}

interface DragPlacementCall {
    nodeId: string;
    ghost: JmDragGhostBox;
}

interface CommandLog {
    zoomTo: ZoomCall[];
    panBy: Array<{ dx: number; dy: number }>;
    fitToView: Array<string | undefined>;
    hitPlacement: PlacementCall[];
    dragPlacement: DragPlacementCall[];
    /** Node id lists the `select` command was called with, `[]` for a clear. */
    selectNodes: Array<readonly string[] | null>;
}

interface MoveCall {
    nodeId: string;
    dest: JmHitPlacementDest;
}

function polyfillPointerCapture(element: HTMLElement): { captures: number[] } {
    const captures: number[] = [];
    if (typeof element.setPointerCapture !== 'function') {
        element.setPointerCapture = (pointerId: number): void => {
            captures.push(pointerId);
        };
        element.releasePointerCapture = (): void => {};
        element.hasPointerCapture = (): boolean => false;
        return { captures };
    }
    const original = element.setPointerCapture.bind(element);
    element.setPointerCapture = (pointerId: number): void => {
        captures.push(pointerId);
        original(pointerId);
    };
    return { captures };
}

function classifyStub(input: JmHitTargetInput, container: HTMLElement): JmHitTargetResult {
    if (typeof input === 'object' && input !== null && (input as Node).nodeType === 1) {
        let current: Node | null = input as Element;
        while (current && current !== container) {
            if (current.nodeType === 1) {
                const element = current as Element;
                if (element.classList.contains('jsmind-node-expander')) {
                    return { target: 'expander', nodeId: element.getAttribute('data-jm-node-id') ?? 'node' };
                }
                if (element.classList.contains('jsmind-node')) {
                    return { target: 'node', nodeId: element.getAttribute('data-jm-node-id') ?? 'node' };
                }
            }
            current = current.parentNode;
        }
        return { target: 'background' };
    }
    return { target: 'background' };
}

/**
 * A node the session stub can hand back, holding `folded` so a test can watch
 * it change.
 *
 * @param id - The node id.
 * @param options - Folded state and the text a ghost would copy.
 * @returns The node.
 */
function stubNode(id: string, options: { folded?: boolean; text?: string } = {}): InteractMindNode {
    return {
        id,
        folded: options.folded ?? false,
        parent: { id: 'root' },
        content: { getText: () => options.text ?? id },
    };
}

/**
 * A mind stub: a root id, the nodes a test registered, and the moves the
 * module made.
 *
 * @param options - Registered nodes, root id, and an optional move recorder.
 * @returns The mind.
 */
function stubMind(options: {
    nodes?: Record<string, InteractMindNode>;
    rootId?: string;
    onFind?: (id: string) => void;
    onMove?: (nodeId: string, dest: JmHitPlacementDest) => void;
} = {}): InteractMind {
    const nodes = options.nodes ?? {};
    const rootId = options.rootId ?? 'root';
    return {
        root: { id: rootId },
        findNodeById: (id: string) => {
            options.onFind?.(id);
            return nodes[id] ?? null;
        },
        moveNode: (nodeId: string, dest: JmHitPlacementDest) => {
            options.onMove?.(nodeId, dest);
        },
    };
}

function stubJm(
    container: HTMLElement,
    viewport: Partial<InteractViewport> = {},
    mind: Interactable['mind'] = null,
    placement: (nodeId: string, input: JmHitTargetInput) => JmHitPlacementResult =
        () => ({ allowed: false, reason: 'empty' })
): { jm: Interactable; log: CommandLog; setViewport: (next: Partial<InteractViewport>) => void } {
    let current: InteractViewport = {
        mode: 'viewport',
        canPan: true,
        scale: 1,
        x: 0,
        y: 0,
        ...viewport,
    };
    const log: CommandLog = { zoomTo: [], panBy: [], fitToView: [], hitPlacement: [], dragPlacement: [], selectNodes: [] };
    const commander: InteractCommands = {
        getContainer: () => container,
        getViewport: () => current,
        hitTarget: (input) => classifyStub(input, container),
        hitPlacement: (nodeId, input) => {
            log.hitPlacement.push({ nodeId, input });
            return placement(nodeId, input);
        },
        dragPlacement: (nodeId, ghost): JmDragPlacementResult => {
            log.dragPlacement.push({ nodeId, ghost });
            const answer = placement(nodeId, { x: ghost.left, y: ghost.top });
            if (!answer.allowed) {
                return { allowed: false, reason: 'missing-node' };
            }
            return {
                allowed: true,
                dest: answer.dest,
                line: {
                    from: { x: ghost.left, y: ghost.top + ghost.height / 2 },
                    to: { x: ghost.left + 100, y: ghost.top + ghost.height / 2 },
                },
            };
        },
        zoomTo: (scale, anchor) => {
            log.zoomTo.push({ scale, anchor });
        },
        panBy: (dx, dy) => {
            log.panBy.push({ dx, dy });
        },
        fitToView: (mode) => {
            log.fitToView.push(mode);
        },
        selectNodes: (nodeIds) => {
            log.selectNodes.push(nodeIds);
        },
        getSelectedNodeIds: () => [],
    };
    return {
        jm: { commander, mind },
        log,
        setViewport: (next) => {
            current = { ...current, ...next };
        },
    };
}

function dispatch<T extends Event>(target: EventTarget, event: T): T {
    target.dispatchEvent(event);
    return event;
}

function pointerEvent(
    type: string,
    init: {
        clientX?: number;
        clientY?: number;
        button?: number;
        pointerId?: number;
        pointerType?: string;
        timeStamp?: number;
    } = {}
): PointerEvent {
    const values = {
        bubbles: true,
        cancelable: true,
        button: init.button ?? 0,
        pointerId: init.pointerId ?? 1,
        pointerType: init.pointerType,
        clientX: init.clientX ?? 0,
        clientY: init.clientY ?? 0,
        view: window,
    };
    let event: PointerEvent;
    if (typeof PointerEvent === 'function') {
        event = new PointerEvent(type, values);
    }
    else {
        event = new MouseEvent(type, values) as PointerEvent;
        Object.defineProperty(event, 'pointerId', { value: values.pointerId });
    }
    if (init.pointerType !== undefined && event.pointerType !== init.pointerType) {
        Object.defineProperty(event, 'pointerType', { value: init.pointerType });
    }
    if (init.timeStamp !== undefined) {
        Object.defineProperty(event, 'timeStamp', { value: init.timeStamp });
    }
    return event;
}

function stubBox(element: HTMLElement, left = 10, top = 20, size = 200): void {
    element.getBoundingClientRect = (): DOMRect => ({
        x: left,
        y: top,
        left,
        top,
        right: left + size,
        bottom: top + size,
        width: size,
        height: size,
        toJSON: () => ({}),
    }) as DOMRect;
}

describe('interact session', () => {
    let container: HTMLElement;
    const attached: InteractHandle[] = [];

    function bind(jm: Interactable, options?: Parameters<typeof attach>[1]): InteractHandle {
        const ui = attach(jm, options);
        attached.push(ui);
        return ui;
    }

    function detachAll(): void {
        for (const ui of attached) {
            ui.detach();
        }
        attached.length = 0;
    }

    before(() => {
        initDom();
        const view = window as Window & typeof globalThis;
        for (const name of [
            'Event',
            'MouseEvent',
            'WheelEvent',
            'PointerEvent',
            'Element',
            'HTMLElement',
            'DOMRect',
        ] as const) {
            const value = view[name];
            if (value) {
                (globalThis as unknown as Record<string, unknown>)[name] = value;
            }
        }
    });

    beforeEach(() => {
        detachAll();
        document.body.innerHTML = '';
        container = document.createElement('div');
        container.id = 'jsmind';
        document.body.append(container);
    });

    afterEach(() => {
        detachAll();
    });

    it('does not capture or preventDefault on a click without movement', () => {
        const { jm, log } = stubJm(container);
        const { captures } = polyfillPointerCapture(container);
        let clicked = false;
        container.addEventListener('click', () => {
            clicked = true;
        });

        bind(jm);
        const down = dispatch(container, pointerEvent('pointerdown', { clientX: 40, clientY: 40 }));
        const up = dispatch(container, pointerEvent('pointerup', { clientX: 40, clientY: 40 }));
        dispatch(container, new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }));

        assert.strictEqual(down.defaultPrevented, false);
        assert.strictEqual(up.defaultPrevented, false);
        assert.deepStrictEqual(captures, []);
        assert.deepStrictEqual(log.panBy, []);
        assert.strictEqual(clicked, true);
    });

    it('captures and pans only after the pointer actually moves, including on a node', () => {
        const node = document.createElement('div');
        node.className = 'jsmind-node';
        container.append(node);
        const { jm, log } = stubJm(container);
        const { captures } = polyfillPointerCapture(container);

        bind(jm);
        dispatch(node, pointerEvent('pointerdown', { clientX: 10, clientY: 10 }));
        assert.deepStrictEqual(captures, []);
        assert.deepStrictEqual(log.panBy, []);

        dispatch(node, pointerEvent('pointermove', { clientX: 16, clientY: 22 }));
        assert.deepStrictEqual(captures, [1]);
        assert.deepStrictEqual(log.panBy, [{ dx: 6, dy: 12 }]);
    });

    it('does not pan when canPan is false', () => {
        const { jm, log } = stubJm(container, { canPan: false });
        const { captures } = polyfillPointerCapture(container);

        bind(jm);
        dispatch(container, pointerEvent('pointerdown', { clientX: 10, clientY: 10 }));
        dispatch(container, pointerEvent('pointermove', { clientX: 40, clientY: 40 }));

        assert.deepStrictEqual(captures, []);
        assert.deepStrictEqual(log.panBy, []);
        assert.strictEqual(container.style.touchAction, 'none');
    });

    it('zooms about the pointer with the existing formula', () => {
        const { jm, log } = stubJm(container, { scale: 1 });
        container.getBoundingClientRect = (): DOMRect => ({
            x: 10,
            y: 20,
            left: 10,
            top: 20,
            right: 210,
            bottom: 220,
            width: 200,
            height: 200,
            toJSON: () => ({}),
        }) as DOMRect;

        bind(jm);
        const event = new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            deltaY: 100,
            deltaMode: 0,
            clientX: 40,
            clientY: 50,
        });
        dispatch(container, event);

        assert.strictEqual(event.defaultPrevented, true);
        assert.strictEqual(log.zoomTo.length, 1);
        assert.strictEqual(log.zoomTo[0]?.scale, Math.exp(-100 * ZOOM_PER_WHEEL_PIXEL));
        assert.deepStrictEqual(log.zoomTo[0]?.anchor, { x: 30, y: 30 });
    });

    it('converts a line-mode wheel delta before zooming', () => {
        const { jm, log } = stubJm(container, { scale: 2 });
        container.getBoundingClientRect = (): DOMRect => ({
            x: 0,
            y: 0,
            left: 0,
            top: 0,
            right: 100,
            bottom: 100,
            width: 100,
            height: 100,
            toJSON: () => ({}),
        }) as DOMRect;

        bind(jm);
        dispatch(container, new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            deltaY: 2,
            deltaMode: 1,
            clientX: 8,
            clientY: 12,
        }));

        const delta = 2 * PIXELS_PER_WHEEL_LINE;
        assert.strictEqual(log.zoomTo[0]?.scale, 2 * Math.exp(-delta * ZOOM_PER_WHEEL_PIXEL));
        assert.deepStrictEqual(log.zoomTo[0]?.anchor, { x: 8, y: 12 });
    });

    it('fits to view on double-click and keeps touch-action none after zoom and fit', () => {
        const { jm, log, setViewport } = stubJm(container, { canPan: false });
        bind(jm);
        assert.strictEqual(container.style.touchAction, 'none');

        setViewport({ canPan: true });
        dispatch(container, new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            deltaY: 16,
            clientX: 0,
            clientY: 0,
        }));
        assert.strictEqual(container.style.touchAction, 'none');

        setViewport({ canPan: false });
        dispatch(container, new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
        assert.deepStrictEqual(log.fitToView, ['shrink']);
        assert.strictEqual(container.style.touchAction, 'none');
    });

    it('does not throw viewport commands onto the page in native mode', () => {
        const { jm, log } = stubJm(container, { mode: 'native', canPan: true });
        const { captures } = polyfillPointerCapture(container);
        bind(jm);

        dispatch(container, new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            deltaY: 80,
            clientX: 10,
            clientY: 10,
        }));
        dispatch(container, pointerEvent('pointerdown', { clientX: 10, clientY: 10 }));
        dispatch(container, pointerEvent('pointermove', { clientX: 30, clientY: 30 }));
        dispatch(container, new MouseEvent('dblclick', { bubbles: true, cancelable: true }));

        assert.deepStrictEqual(log.zoomTo, []);
        assert.deepStrictEqual(log.panBy, []);
        assert.deepStrictEqual(log.fitToView, []);
        assert.deepStrictEqual(captures, []);
    });

    it('lets a custom run replace a viewport binding, even in native mode', () => {
        const { jm, log } = stubJm(container, { mode: 'native' });
        let ran = 0;
        bind(jm, {
            bindings: [{
                action: 'wheel',
                run: () => {
                    ran += 1;
                },
            }],
        });
        dispatch(container, new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            deltaY: 20,
            clientX: 0,
            clientY: 0,
        }));
        assert.strictEqual(ran, 1);
        assert.deepStrictEqual(log.zoomTo, []);
    });

    it('stops calling commands after detach', () => {
        const { jm, log } = stubJm(container);
        const ui = bind(jm);
        ui.detach();
        dispatch(container, new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            deltaY: 40,
            clientX: 0,
            clientY: 0,
        }));
        dispatch(container, pointerEvent('pointerdown', { clientX: 1, clientY: 1 }));
        dispatch(container, pointerEvent('pointermove', { clientX: 20, clientY: 20 }));
        dispatch(container, new MouseEvent('dblclick', { bubbles: true }));
        assert.deepStrictEqual(log.zoomTo, []);
        assert.deepStrictEqual(log.panBy, []);
        assert.deepStrictEqual(log.fitToView, []);
    });

    it('keeps one instance\'s gestures after the other is detached', () => {
        const other = document.createElement('div');
        document.body.append(other);
        polyfillPointerCapture(container);
        polyfillPointerCapture(other);
        const first = stubJm(container);
        const second = stubJm(other);
        const uiFirst = bind(first.jm);
        bind(second.jm);

        uiFirst.detach();

        dispatch(container, new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            deltaY: 40,
            clientX: 0,
            clientY: 0,
        }));
        dispatch(other, new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            deltaY: 40,
            clientX: 0,
            clientY: 0,
        }));
        dispatch(container, pointerEvent('pointerdown', { clientX: 1, clientY: 1 }));
        dispatch(container, pointerEvent('pointermove', { clientX: 20, clientY: 20 }));
        dispatch(other, pointerEvent('pointerdown', { clientX: 1, clientY: 1 }));
        dispatch(other, pointerEvent('pointermove', { clientX: 20, clientY: 20 }));

        assert.deepStrictEqual(first.log.zoomTo, []);
        assert.deepStrictEqual(first.log.panBy, []);
        assert.strictEqual(second.log.zoomTo.length, 1);
        assert.deepStrictEqual(second.log.panBy, [{ dx: 19, dy: 19 }]);
    });

    it('replaces a previous attachment on the same container without evicting another', () => {
        const other = document.createElement('div');
        document.body.append(other);
        const first = stubJm(container);
        const replacement = stubJm(container);
        const neighbour = stubJm(other);
        bind(first.jm);
        bind(neighbour.jm);
        bind(replacement.jm);

        dispatch(container, new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            deltaY: 40,
            clientX: 0,
            clientY: 0,
        }));
        dispatch(other, new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            deltaY: 40,
            clientX: 0,
            clientY: 0,
        }));

        assert.deepStrictEqual(first.log.zoomTo, []);
        assert.strictEqual(replacement.log.zoomTo.length, 1);
        assert.strictEqual(neighbour.log.zoomTo.length, 1);
    });


    it('toggles folded when a default attach clicks an expander', () => {
        const expander = document.createElement('div');
        expander.className = 'jsmind-node-expander';
        expander.setAttribute('data-jm-node-id', 'n1');
        container.append(expander);
        const node = stubNode('n1');
        const { jm } = stubJm(container, {}, stubMind({ nodes: { n1: node } }));
        bind(jm);
        dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        assert.strictEqual(node.folded, true);
        dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        assert.strictEqual(node.folded, false);
    });

    it('does not toggle folded when a click lands on a node', () => {
        const nodeEl = document.createElement('div');
        nodeEl.className = 'jsmind-node';
        nodeEl.setAttribute('data-jm-node-id', 'n1');
        container.append(nodeEl);
        const node = stubNode('n1');
        const { jm } = stubJm(container, {}, stubMind({ nodes: { n1: node } }));
        bind(jm);
        dispatch(nodeEl, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        assert.strictEqual(node.folded, false);
    });

    it('does not throw when mind is null or the node is missing', () => {
        const expander = document.createElement('div');
        expander.className = 'jsmind-node-expander';
        expander.setAttribute('data-jm-node-id', 'missing');
        container.append(expander);
        const missing = stubJm(container);
        bind(missing.jm);
        assert.doesNotThrow(() => {
            dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        });

        const empty = stubJm(container, {}, null);
        bind(empty.jm);
        assert.doesNotThrow(() => {
            dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        });
    });

    it('still toggles folded in native mode and does not call open', () => {
        const expander = document.createElement('div');
        expander.className = 'jsmind-node-expander';
        expander.setAttribute('data-jm-node-id', 'n1');
        container.append(expander);
        const node = stubNode('n1');
        let openCalls = 0;
        const { jm, log } = stubJm(container, { mode: 'native', canPan: true }, stubMind({ nodes: { n1: node } }));
        (jm as Interactable & { open?: () => void }).open = () => {
            openCalls += 1;
        };
        bind(jm);
        dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        assert.strictEqual(node.folded, true);
        assert.strictEqual(openCalls, 0);
        assert.deepStrictEqual(log.zoomTo, []);
        assert.deepStrictEqual(log.panBy, []);
        assert.deepStrictEqual(log.fitToView, []);
    });

    it('selects the clicked node and clears the selection on a background click', () => {
        const nodeEl = document.createElement('div');
        nodeEl.className = 'jsmind-node';
        nodeEl.setAttribute('data-jm-node-id', 'n1');
        container.append(nodeEl);
        const { jm, log } = stubJm(container, {}, stubMind({ nodes: { n1: stubNode('n1') } }));
        bind(jm);

        dispatch(nodeEl, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        assert.deepStrictEqual(log.selectNodes, [['n1']], 'a click on a node selects it');

        dispatch(container, new MouseEvent('click', { bubbles: true, cancelable: true }));
        assert.deepStrictEqual(
            log.selectNodes,
            [['n1'], []],
            'a click on the empty background clears the selection'
        );
    });

    it('leaves the selection alone when the click lands on an expander', () => {
        const expander = document.createElement('div');
        expander.className = 'jsmind-node-expander';
        expander.setAttribute('data-jm-node-id', 'n1');
        container.append(expander);
        const node = stubNode('n1');
        const { jm, log } = stubJm(container, {}, stubMind({ nodes: { n1: node } }));
        bind(jm);

        dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));

        assert.strictEqual(node.folded, true, 'the expander click is the fold gesture');
        assert.deepStrictEqual(log.selectNodes, [], 'folding must not select');
    });

    it('selects in native mode, where the viewport commands are refused', () => {
        // Selection is display state that does not need the transform, so it
        // runs in both modes. The native guard is about zoom/pan/fit only.
        const nodeEl = document.createElement('div');
        nodeEl.className = 'jsmind-node';
        nodeEl.setAttribute('data-jm-node-id', 'n1');
        container.append(nodeEl);
        const { jm, log } = stubJm(container, { mode: 'native', canPan: true }, stubMind({ nodes: { n1: stubNode('n1') } }));
        bind(jm);

        dispatch(nodeEl, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));

        assert.deepStrictEqual(log.selectNodes, [['n1']]);
        assert.deepStrictEqual(log.zoomTo, []);
        assert.deepStrictEqual(log.panBy, []);
        assert.deepStrictEqual(log.fitToView, []);
    });

    it('still selects only the clicked node when Ctrl or Meta is held and no modifier binding exists', () => {
        const nodeEl = document.createElement('div');
        nodeEl.className = 'jsmind-node';
        nodeEl.setAttribute('data-jm-node-id', 'n1');
        container.append(nodeEl);
        const { jm, log } = stubJm(container, {}, stubMind({ nodes: { n1: stubNode('n1') } }));
        bind(jm);

        dispatch(nodeEl, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, ctrlKey: true }));
        dispatch(nodeEl, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, metaKey: true }));

        assert.deepStrictEqual(log.selectNodes, [['n1'], ['n1']],
            'a modifier click with no binding for it runs the plain node click');
    });

    it('runs a host binding with modifiers on a click with exactly those modifiers', () => {
        const nodeEl = document.createElement('div');
        nodeEl.className = 'jsmind-node';
        nodeEl.setAttribute('data-jm-node-id', 'n1');
        container.append(nodeEl);
        const { jm, log } = stubJm(container, {}, stubMind({ nodes: { n1: stubNode('n1') } }));
        const runs: string[] = [];
        bind(jm, {
            bindings: [{
                action: 'click',
                target: 'node',
                modifiers: ['ctrl'],
                run: (context) => {
                    runs.push(context.hit.target === 'node' ? context.hit.nodeId : 'none');
                },
            }],
        });

        dispatch(nodeEl, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true, ctrlKey: true }));
        assert.deepStrictEqual(runs, ['n1'], 'Ctrl+click runs the modifier binding');
        assert.deepStrictEqual(log.selectNodes, [], 'Ctrl+click does not run the plain select');

        dispatch(nodeEl, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        assert.deepStrictEqual(runs, ['n1'], 'a plain click does not run the modifier binding');
        assert.deepStrictEqual(log.selectNodes, [['n1']], 'a plain click is still the single select');

        // Ctrl+Shift is not exactly Ctrl, so it falls back to the plain binding.
        dispatch(nodeEl, new MouseEvent('click', {
            bubbles: true, cancelable: true, composed: true, ctrlKey: true, shiftKey: true,
        }));
        assert.deepStrictEqual(runs, ['n1']);
        assert.deepStrictEqual(log.selectNodes, [['n1'], ['n1']]);
    });

    it('pans a touch pointer only after it moves 10px', () => {
        const { jm, log } = stubJm(container);
        const { captures } = polyfillPointerCapture(container);

        bind(jm);
        dispatch(container, pointerEvent('pointerdown', {
            pointerType: 'touch',
            clientX: 10,
            clientY: 10,
        }));
        dispatch(container, pointerEvent('pointermove', {
            pointerType: 'touch',
            clientX: 16,
            clientY: 10,
        }));
        assert.deepStrictEqual(captures, []);
        assert.deepStrictEqual(log.panBy, []);

        dispatch(container, pointerEvent('pointermove', {
            pointerType: 'touch',
            clientX: 20,
            clientY: 10,
        }));
        assert.deepStrictEqual(captures, [1]);
        assert.deepStrictEqual(log.panBy, [{ dx: 10, dy: 0 }]);
    });

    it('does not pan a 9px touch jitter, and a following click can still fold', () => {
        const expander = document.createElement('div');
        expander.className = 'jsmind-node-expander';
        expander.setAttribute('data-jm-node-id', 'n1');
        container.append(expander);
        const node = stubNode('n1');
        const { jm, log } = stubJm(container, {}, stubMind({ nodes: { n1: node } }));
        const { captures } = polyfillPointerCapture(container);

        bind(jm);
        const down = dispatch(expander, pointerEvent('pointerdown', {
            pointerType: 'touch',
            clientX: 40,
            clientY: 40,
        }));
        const move = dispatch(expander, pointerEvent('pointermove', {
            pointerType: 'touch',
            clientX: 49,
            clientY: 40,
        }));
        const up = dispatch(expander, pointerEvent('pointerup', {
            pointerType: 'touch',
            clientX: 49,
            clientY: 40,
        }));
        dispatch(expander, new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            composed: true,
            clientX: 49,
            clientY: 40,
        }));

        assert.strictEqual(down.defaultPrevented, false);
        assert.strictEqual(move.defaultPrevented, false);
        assert.strictEqual(up.defaultPrevented, false);
        assert.deepStrictEqual(captures, []);
        assert.deepStrictEqual(log.panBy, []);
        assert.strictEqual(node.folded, true);
    });

    it('still pans a mouse pointer on any non-zero movement', () => {
        const { jm, log } = stubJm(container);
        const { captures } = polyfillPointerCapture(container);

        bind(jm);
        dispatch(container, pointerEvent('pointerdown', {
            pointerType: 'mouse',
            clientX: 10,
            clientY: 10,
        }));
        dispatch(container, pointerEvent('pointermove', {
            pointerType: 'mouse',
            clientX: 11,
            clientY: 10,
        }));
        assert.deepStrictEqual(captures, [1]);
        assert.deepStrictEqual(log.panBy, [{ dx: 1, dy: 0 }]);
    });

    it('pinches around the midpoint using the scale at the start of the gesture', () => {
        const { jm, log } = stubJm(container, { scale: 2 });
        polyfillPointerCapture(container);
        stubBox(container, 10, 20, 200);

        bind(jm);
        dispatch(container, pointerEvent('pointerdown', {
            pointerType: 'touch',
            pointerId: 1,
            clientX: 10,
            clientY: 40,
        }));
        dispatch(container, pointerEvent('pointerdown', {
            pointerType: 'touch',
            pointerId: 2,
            clientX: 110,
            clientY: 40,
        }));
        assert.deepStrictEqual(log.zoomTo, []);
        assert.deepStrictEqual(log.panBy, []);

        dispatch(container, pointerEvent('pointermove', {
            pointerType: 'touch',
            pointerId: 2,
            clientX: 210,
            clientY: 40,
        }));
        assert.strictEqual(log.zoomTo.length, 1);
        assert.strictEqual(log.zoomTo[0]?.scale, 4);
        assert.deepStrictEqual(log.zoomTo[0]?.anchor, { x: 100, y: 20 });
        assert.deepStrictEqual(log.panBy, []);
    });

    it('still pinches when canPan is false, and does not pinch in native mode', () => {
        polyfillPointerCapture(container);
        stubBox(container, 0, 0, 200);

        const blocked = stubJm(container, { canPan: false, scale: 1 });
        bind(blocked.jm);
        dispatch(container, pointerEvent('pointerdown', {
            pointerType: 'touch',
            pointerId: 1,
            clientX: 0,
            clientY: 0,
        }));
        dispatch(container, pointerEvent('pointerdown', {
            pointerType: 'touch',
            pointerId: 2,
            clientX: 40,
            clientY: 0,
        }));
        dispatch(container, pointerEvent('pointermove', {
            pointerType: 'touch',
            pointerId: 2,
            clientX: 80,
            clientY: 0,
        }));
        assert.strictEqual(blocked.log.zoomTo.length, 1);
        assert.strictEqual(blocked.log.zoomTo[0]?.scale, 2);
        assert.deepStrictEqual(blocked.log.zoomTo[0]?.anchor, { x: 40, y: 0 });
        assert.deepStrictEqual(blocked.log.panBy, []);

        detachAll();
        const native = stubJm(container, { mode: 'native', canPan: true, scale: 1 });
        bind(native.jm);
        dispatch(container, pointerEvent('pointerdown', {
            pointerType: 'touch',
            pointerId: 1,
            clientX: 0,
            clientY: 0,
        }));
        dispatch(container, pointerEvent('pointerdown', {
            pointerType: 'touch',
            pointerId: 2,
            clientX: 40,
            clientY: 0,
        }));
        dispatch(container, pointerEvent('pointermove', {
            pointerType: 'touch',
            pointerId: 2,
            clientX: 80,
            clientY: 0,
        }));
        assert.deepStrictEqual(native.log.zoomTo, []);
        assert.deepStrictEqual(native.log.panBy, []);
    });

    it('fits on a touch double-tap but not on a single touch click', () => {
        const { jm, log } = stubJm(container);
        polyfillPointerCapture(container);
        bind(jm);

        dispatch(container, pointerEvent('pointerdown', {
            pointerType: 'touch',
            clientX: 30,
            clientY: 30,
            timeStamp: 1000,
        }));
        dispatch(container, pointerEvent('pointerup', {
            pointerType: 'touch',
            clientX: 30,
            clientY: 30,
            timeStamp: 1080,
        }));
        dispatch(container, new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            clientX: 30,
            clientY: 30,
        }));
        assert.deepStrictEqual(log.fitToView, []);

        dispatch(container, pointerEvent('pointerdown', {
            pointerType: 'touch',
            clientX: 34,
            clientY: 32,
            timeStamp: 1200,
        }));
        dispatch(container, pointerEvent('pointerup', {
            pointerType: 'touch',
            clientX: 34,
            clientY: 32,
            timeStamp: 1260,
        }));
        assert.deepStrictEqual(log.fitToView, ['shrink']);
    });

    it('does not synthesize a second fit for a real mouse dblclick', () => {
        const { jm, log } = stubJm(container);
        polyfillPointerCapture(container);
        bind(jm);

        dispatch(container, pointerEvent('pointerdown', {
            pointerType: 'mouse',
            clientX: 20,
            clientY: 20,
            timeStamp: 1000,
        }));
        dispatch(container, pointerEvent('pointerup', {
            pointerType: 'mouse',
            clientX: 20,
            clientY: 20,
            timeStamp: 1040,
        }));
        dispatch(container, pointerEvent('pointerdown', {
            pointerType: 'mouse',
            clientX: 21,
            clientY: 20,
            timeStamp: 1120,
        }));
        dispatch(container, pointerEvent('pointerup', {
            pointerType: 'mouse',
            clientX: 21,
            clientY: 20,
            timeStamp: 1160,
        }));
        dispatch(container, new MouseEvent('dblclick', {
            bubbles: true,
            cancelable: true,
            clientX: 21,
            clientY: 20,
        }));
        assert.deepStrictEqual(log.fitToView, ['shrink']);
    });

    // A `dblclick` fits only when its series started on the background. The
    // event itself cannot say where the series started - its target is whatever
    // is under the pointer when it fires, and a fold relayouts the map between
    // the two clicks - so the clicks before it are the only evidence.

    it('does not fit when both clicks of a double-click land on an expander', () => {
        const expander = document.createElement('div');
        expander.className = 'jsmind-node-expander';
        expander.setAttribute('data-jm-node-id', 'n1');
        container.append(expander);
        const node = stubNode('n1');
        const { jm, log } = stubJm(container, {}, stubMind({ nodes: { n1: node } }));
        bind(jm);

        dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        dispatch(expander, new MouseEvent('dblclick', { bubbles: true, cancelable: true, composed: true }));

        assert.deepStrictEqual(log.fitToView, []);
    });

    it('does not fit when the double-click lands on the background but its series began on an expander', () => {
        // The measured sequence: folding moves the expander out from under the
        // pointer, so the second click and the `dblclick` both report the
        // background. Fitting here throws away the zoom the reader had set.
        const expander = document.createElement('div');
        expander.className = 'jsmind-node-expander';
        expander.setAttribute('data-jm-node-id', 'n1');
        container.append(expander);
        const node = stubNode('n1');
        const { jm, log } = stubJm(container, {}, stubMind({ nodes: { n1: node } }));
        bind(jm);

        dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        dispatch(container, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        dispatch(container, new MouseEvent('dblclick', { bubbles: true, cancelable: true, composed: true }));

        assert.strictEqual(node.folded, true);
        assert.deepStrictEqual(log.fitToView, []);
    });

    it('does not fit when a viewport-only attachment sees the same series', () => {
        // `groups: ['viewport']` binds no click at all, so nothing claims the
        // expander click; the history still has to say where the series
        // started, or this series escalates into a viewport gesture.
        const expander = document.createElement('div');
        expander.className = 'jsmind-node-expander';
        expander.setAttribute('data-jm-node-id', 'n1');
        container.append(expander);
        const node = stubNode('n1');
        const { jm, log } = stubJm(container, {}, stubMind({ nodes: { n1: node } }));
        bind(jm, { groups: ['viewport'] });

        dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        dispatch(container, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        dispatch(container, new MouseEvent('dblclick', { bubbles: true, cancelable: true, composed: true }));

        assert.strictEqual(node.folded, false);
        assert.deepStrictEqual(log.fitToView, []);
    });

    it('fits on a double-click that starts and ends on the background', () => {
        const { jm, log } = stubJm(container);
        bind(jm);

        dispatch(container, new MouseEvent('click', { bubbles: true, cancelable: true }));
        dispatch(container, new MouseEvent('click', { bubbles: true, cancelable: true }));
        dispatch(container, new MouseEvent('dblclick', { bubbles: true, cancelable: true }));

        assert.deepStrictEqual(log.fitToView, ['shrink']);
    });

    it('does not fit on a double-click on a node', () => {
        const nodeEl = document.createElement('div');
        nodeEl.className = 'jsmind-node';
        nodeEl.setAttribute('data-jm-node-id', 'n1');
        container.append(nodeEl);
        const { jm, log } = stubJm(container);
        bind(jm);

        dispatch(nodeEl, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        dispatch(nodeEl, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        dispatch(nodeEl, new MouseEvent('dblclick', { bubbles: true, cancelable: true, composed: true }));

        assert.deepStrictEqual(log.fitToView, []);
    });

    it('still runs a caller\'s dblclick binding on a node', () => {
        // The rule holds back only the default background binding. A caller
        // that binds `dblclick` on a node keeps firing, exactly as it does
        // without the rule - the editing group will need this shape.
        const nodeEl = document.createElement('div');
        nodeEl.className = 'jsmind-node';
        nodeEl.setAttribute('data-jm-node-id', 'n1');
        container.append(nodeEl);
        const { jm } = stubJm(container);
        let runs = 0;
        bind(jm, {
            bindings: [{
                action: 'dblclick',
                target: 'node',
                run: () => {
                    runs += 1;
                },
            }],
        });

        dispatch(nodeEl, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        dispatch(nodeEl, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        dispatch(nodeEl, new MouseEvent('dblclick', { bubbles: true, cancelable: true, composed: true }));

        assert.strictEqual(runs, 1);
    });

    it('still runs an unrestricted dblclick binding on an expander', () => {
        // An unrestricted binding also loses to the rule if the rule runs
        // before `matchBinding`, and such a binding is legal per the contract
        // in types.ts: a missing target means "any hit".
        const expander = document.createElement('div');
        expander.className = 'jsmind-node-expander';
        expander.setAttribute('data-jm-node-id', 'n1');
        container.append(expander);
        const { jm } = stubJm(container);
        let runs = 0;
        bind(jm, {
            bindings: [{
                action: 'dblclick',
                run: () => {
                    runs += 1;
                },
            }],
        });

        dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        dispatch(expander, new MouseEvent('dblclick', { bubbles: true, cancelable: true, composed: true }));

        assert.strictEqual(runs, 1);
    });

    it('does not fit on a touch double-tap on an expander', () => {
        const expander = document.createElement('div');
        expander.className = 'jsmind-node-expander';
        expander.setAttribute('data-jm-node-id', 'n1');
        container.append(expander);
        const node = stubNode('n1');
        const { jm, log } = stubJm(container, {}, stubMind({ nodes: { n1: node } }));
        polyfillPointerCapture(container);
        bind(jm);

        // Two taps inside `TOUCH_DOUBLE_TAP_MS`. The synthesized `dblclick` is
        // dispatched on the container, whose hit is always the background, so
        // the lifted finger's own hit has to travel with it.
        dispatch(expander, pointerEvent('pointerdown', {
            pointerType: 'touch',
            clientX: 40,
            clientY: 40,
            timeStamp: 1000,
        }));
        dispatch(expander, pointerEvent('pointerup', {
            pointerType: 'touch',
            clientX: 40,
            clientY: 40,
            timeStamp: 1080,
        }));
        dispatch(expander, pointerEvent('pointerdown', {
            pointerType: 'touch',
            clientX: 41,
            clientY: 40,
            timeStamp: 1200,
        }));
        dispatch(expander, pointerEvent('pointerup', {
            pointerType: 'touch',
            clientX: 41,
            clientY: 40,
            timeStamp: 1250,
        }));

        assert.deepStrictEqual(log.fitToView, []);
    });

    it('does not fit when a touch double-tap starts on an expander that then moves away', () => {
        // The touch version of the measured mouse sequence: the first tap
        // folds the expander and the layout moves it out from under the
        // finger, so the second tap lifts on the background. The synthesized
        // `dblclick` fires inside that `pointerup`, before the browser emits
        // the second tap's click - the first tap's click is still `lastClick`.
        const expander = document.createElement('div');
        expander.className = 'jsmind-node-expander';
        expander.setAttribute('data-jm-node-id', 'n1');
        container.append(expander);
        const node = stubNode('n1');
        const { jm, log } = stubJm(container, {}, stubMind({ nodes: { n1: node } }));
        polyfillPointerCapture(container);
        bind(jm);

        dispatch(expander, pointerEvent('pointerdown', {
            pointerType: 'touch',
            clientX: 40,
            clientY: 40,
            timeStamp: 1000,
        }));
        dispatch(expander, pointerEvent('pointerup', {
            pointerType: 'touch',
            clientX: 40,
            clientY: 40,
            timeStamp: 1080,
        }));
        dispatch(expander, new MouseEvent('click', {
            bubbles: true,
            cancelable: true,
            composed: true,
            clientX: 40,
            clientY: 40,
        }));
        assert.strictEqual(node.folded, true);

        dispatch(container, pointerEvent('pointerdown', {
            pointerType: 'touch',
            clientX: 41,
            clientY: 40,
            timeStamp: 1200,
        }));
        dispatch(container, pointerEvent('pointerup', {
            pointerType: 'touch',
            clientX: 41,
            clientY: 40,
            timeStamp: 1260,
        }));

        assert.deepStrictEqual(log.fitToView, []);
    });

    it('still fits when a touch double-tap on the background follows a claimed click', () => {
        // The two taps are the pair; the expander click before them is a
        // separate series that has slid out of the history. Reading the
        // second-to-last entry on the touch path would let that stale click
        // suppress a fit the pair is entitled to.
        const expander = document.createElement('div');
        expander.className = 'jsmind-node-expander';
        expander.setAttribute('data-jm-node-id', 'n1');
        container.append(expander);
        const node = stubNode('n1');
        const { jm, log } = stubJm(container, {}, stubMind({ nodes: { n1: node } }));
        polyfillPointerCapture(container);
        bind(jm);

        dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));

        dispatch(container, pointerEvent('pointerdown', {
            pointerType: 'touch',
            clientX: 60,
            clientY: 60,
            timeStamp: 2000,
        }));
        dispatch(container, pointerEvent('pointerup', {
            pointerType: 'touch',
            clientX: 60,
            clientY: 60,
            timeStamp: 2050,
        }));
        dispatch(container, new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 60, clientY: 60 }));
        dispatch(container, pointerEvent('pointerdown', {
            pointerType: 'touch',
            clientX: 61,
            clientY: 60,
            timeStamp: 2200,
        }));
        dispatch(container, pointerEvent('pointerup', {
            pointerType: 'touch',
            clientX: 61,
            clientY: 60,
            timeStamp: 2260,
        }));

        assert.deepStrictEqual(log.fitToView, ['shrink']);
    });

    it('still folds on a single click on an expander', () => {
        const expander = document.createElement('div');
        expander.className = 'jsmind-node-expander';
        expander.setAttribute('data-jm-node-id', 'n1');
        container.append(expander);
        const node = stubNode('n1');
        let lookups = 0;
        const { jm } = stubJm(container, {}, stubMind({
            nodes: { n1: node },
            onFind: () => {
                lookups += 1;
            },
        }));
        bind(jm);

        dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));

        assert.strictEqual(lookups, 1);
        assert.strictEqual(node.folded, true);
    });

    it('still folds on both clicks of a double-click on an expander', () => {
        // The rule suppresses the upgrade to a viewport gesture, not the click
        // itself: swallowing the second click would make a double-click on a
        // control do nothing, which is a different decision.
        const expander = document.createElement('div');
        expander.className = 'jsmind-node-expander';
        expander.setAttribute('data-jm-node-id', 'n1');
        container.append(expander);
        const node = stubNode('n1');
        let lookups = 0;
        const { jm } = stubJm(container, {}, stubMind({
            nodes: { n1: node },
            onFind: () => {
                lookups += 1;
            },
        }));
        bind(jm);

        dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));

        assert.strictEqual(lookups, 2);
        assert.strictEqual(node.folded, false);
    });

    it('still fits when a claimed click has slid out of the two-click history', () => {
        // The pair belongs to one double-click; the expander click before it is
        // a separate series the browser never paired, so it must not suppress
        // this fit. Only the last two clicks are remembered.
        const expander = document.createElement('div');
        expander.className = 'jsmind-node-expander';
        expander.setAttribute('data-jm-node-id', 'n1');
        container.append(expander);
        const { jm, log } = stubJm(container);
        bind(jm);

        dispatch(expander, new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }));
        dispatch(container, new MouseEvent('click', { bubbles: true, cancelable: true }));
        dispatch(container, new MouseEvent('click', { bubbles: true, cancelable: true }));
        dispatch(container, new MouseEvent('dblclick', { bubbles: true, cancelable: true }));

        assert.deepStrictEqual(log.fitToView, ['shrink']);
    });

    it('sets touch-action to none whenever pan, zoom or a node move will be handled, and restores it on detach', () => {
        container.style.touchAction = 'pan-y';
        const locked = stubJm(container, { canPan: false });
        const ui = bind(locked.jm);
        assert.strictEqual(container.style.touchAction, 'none');
        ui.detach();
        assert.strictEqual(container.style.touchAction, 'pan-y');

        const browseOnly = stubJm(container, { canPan: false });
        const browse = bind(browseOnly.jm, { groups: ['browse'] });
        assert.strictEqual(container.style.touchAction, 'pan-y');
        browse.detach();
        assert.strictEqual(container.style.touchAction, 'pan-y');

        // A node drag would otherwise become the page's scroll on a touch
        // screen, so the lock follows the move binding too.
        const editingOnly = stubJm(container, { canPan: false });
        const editing = bind(editingOnly.jm, { groups: ['editing'] });
        assert.strictEqual(container.style.touchAction, 'none');
        editing.detach();
        assert.strictEqual(container.style.touchAction, 'pan-y');

        const native = stubJm(container, { mode: 'native', canPan: true });
        const nativeUi = bind(native.jm);
        assert.strictEqual(container.style.touchAction, 'pan-y');
        nativeUi.detach();
        assert.strictEqual(container.style.touchAction, 'pan-y');
    });

    /**
     * Appends a node element the session stub can classify.
     *
     * @param nodeId - The id written into `data-jm-node-id`.
     * @returns The element.
     */
    function addNodeElement(nodeId: string): HTMLElement {
        const element = document.createElement('div');
        element.className = 'jsmind-node';
        element.setAttribute('data-jm-node-id', nodeId);
        container.append(element);
        return element;
    }

    /**
     * Paints node boxes inside the container's shadow root, where the preview
     * looks for the candidate parent, and gives them fixed horizontal spans.
     *
     * @param boxes - Node id to horizontal span, in CSS pixels.
     */
    function paintShadowNodes(boxes: Record<string, { left: number; right: number }>): void {
        const shadow = container.shadowRoot ?? container.attachShadow({ mode: 'open' });
        for (const [nodeId, span] of Object.entries(boxes)) {
            const element = document.createElement('div');
            element.className = 'jsmind-node';
            element.setAttribute('data-jm-node-id', nodeId);
            element.getBoundingClientRect = (): DOMRect => ({
                x: span.left,
                y: 0,
                left: span.left,
                top: 0,
                right: span.right,
                bottom: 20,
                width: span.right - span.left,
                height: 20,
                toJSON: () => ({}),
            }) as DOMRect;
            shadow.append(element);
        }
    }

    /**
     * Drags a pointer from one point to another, one event per step.
     *
     * @param target - The element the events are dispatched on.
     * @param from - Press point.
     * @param to - Release point, or omitted to stop before the lift.
     */
    function dragPointer(
        target: Element,
        from: { x: number; y: number },
        to?: { x: number; y: number }
    ): void {
        dispatch(target, pointerEvent('pointerdown', { clientX: from.x, clientY: from.y }));
        if (!to) {
            return;
        }
        dispatch(target, pointerEvent('pointermove', { clientX: to.x, clientY: to.y }));
        dispatch(target, pointerEvent('pointerup', { clientX: to.x, clientY: to.y }));
    }

    it('moves a non-root node with the editing group and writes only on the lift', () => {
        const nodeEl = addNodeElement('n1');
        // The dragged node is 20px wide and grabbed at its left edge, and the
        // candidate parent `n2` grows children to its right and ends at x=0:
        // at x=30 the ghost spans 20..40, wholly on `n2`'s outgoing side.
        paintShadowNodes({ n1: { left: 0, right: 20 }, n2: { left: -50, right: 0 } });
        const moves: MoveCall[] = [];
        const mind = stubMind({
            nodes: { n1: stubNode('n1', { text: 'Node one' }) },
            onMove: (nodeId, dest) => moves.push({ nodeId, dest }),
        });
        const dest: JmHitPlacementDest = { parentId: 'n2', position: 0 };
        const { jm, log } = stubJm(container, {}, mind, () => ({
            allowed: true,
            dest,
        }));
        const { captures } = polyfillPointerCapture(container);

        bind(jm, { groups: ['viewport', 'editing'] });
        dispatch(nodeEl, pointerEvent('pointerdown', { clientX: 10, clientY: 10 }));
        assert.strictEqual(
            document.querySelector('.jsmind-interact-preview'),
            null,
            'a press without movement must not create a preview'
        );

        dispatch(nodeEl, pointerEvent('pointermove', { clientX: 30, clientY: 40 }));

        assert.deepStrictEqual(captures, [1]);
        assert.deepStrictEqual(moves, [], 'the tree stays unchanged while dragging');
        assert.deepStrictEqual(log.panBy, [], 'a node drag must not pan');
        assert.deepStrictEqual(log.hitPlacement, [], 'the pointer position is not what picks the parent');
        assert.deepStrictEqual(
            log.dragPlacement.map((call) => call.ghost),
            [{ left: 20, top: 30, width: 20, height: 20 }],
            'the query takes the ghost box: grabbed at the left edge, so it starts at the pointer'
        );
        assert.ok(
            document.querySelector('.jsmind-interact-preview'),
            'a ghost follows the pointer before the lift'
        );

        dispatch(nodeEl, pointerEvent('pointerup', { clientX: 30, clientY: 40 }));

        assert.deepStrictEqual(
            moves,
            [{ nodeId: 'n1', dest }],
            'the destination comes from dragPlacement, and is written once'
        );
        assert.strictEqual(
            document.querySelector('.jsmind-interact-preview'),
            null,
            'the preview is torn down on the lift'
        );
    });

    it('draws the hint line and attaches on the lift exactly when dragPlacement allows it', () => {
        // Where the ghost is relative to the parent no longer gates anything:
        // the gesture draws the line the query returns and commits the query's
        // destination on the lift. Only a refused query hides the line.
        const cases: Array<{
            name: string;
            parentId: string;
            grabX: number;
            pointerX: number;
            allowed: boolean;
        }> = [
            { name: 'right branch, ghost wholly right of the parent', parentId: 'n2', grabX: 0, pointerX: 410, allowed: true },
            { name: 'right branch, ghost overlaps the parent', parentId: 'n2', grabX: 0, pointerX: 320, allowed: true },
            { name: 'left branch, ghost wholly left of the parent', parentId: 'l2', grabX: 100, pointerX: 280, allowed: true },
            { name: 'left branch, ghost on the incoming side', parentId: 'l2', grabX: 100, pointerX: 550, allowed: true },
            { name: 'root as the chosen parent', parentId: 'root', grabX: 0, pointerX: 410, allowed: true },
            { name: 'query refused', parentId: 'n2', grabX: 0, pointerX: 320, allowed: false },
        ];
        for (const c of cases) {
            detachAll();
            document.body.innerHTML = '';
            container = document.createElement('div');
            document.body.append(container);
            const nodeEl = addNodeElement('n1');
            const moves: MoveCall[] = [];
            const mind = stubMind({
                nodes: { n1: stubNode('n1') },
                onMove: (nodeId, dest) => moves.push({ nodeId, dest }),
            });
            const dest: JmHitPlacementDest = { parentId: c.parentId, position: 0 };
            const { jm } = stubJm(container, {}, mind, () => (c.allowed
                ? { allowed: true, dest }
                : { allowed: false, reason: 'empty' }));
            polyfillPointerCapture(container);
            bind(jm, { groups: ['editing'] });

            dispatch(nodeEl, pointerEvent('pointerdown', { clientX: c.grabX, clientY: 10 }));
            dispatch(nodeEl, pointerEvent('pointermove', { clientX: c.pointerX, clientY: 10 }));

            const line = document.querySelector('.jsmind-interact-line line');
            assert.ok(line, `${c.name}: the preview holds a line element`);
            assert.strictEqual(
                line.getAttribute('visibility'),
                c.allowed ? 'visible' : 'hidden',
                `${c.name}: hint line`
            );

            dispatch(nodeEl, pointerEvent('pointerup', { clientX: c.pointerX, clientY: 10 }));

            assert.deepStrictEqual(
                moves,
                c.allowed ? [{ nodeId: 'n1', dest }] : [],
                `${c.name}: lift`
            );
        }
    });

    it('draws the hint line between the two ends dragPlacement returns', () => {
        const nodeEl = addNodeElement('n1');
        const mind = stubMind({ nodes: { n1: stubNode('n1') } });
        const { jm } = stubJm(container, {}, mind, () => ({
            allowed: true,
            dest: { parentId: 'n2', position: 0 },
        }));
        polyfillPointerCapture(container);
        bind(jm, { groups: ['editing'] });

        dispatch(nodeEl, pointerEvent('pointerdown', { clientX: 10, clientY: 10 }));
        dispatch(nodeEl, pointerEvent('pointermove', { clientX: 30, clientY: 40 }));

        const ghost = document.querySelector('.jsmind-interact-ghost') as HTMLElement;
        const line = document.querySelector('.jsmind-interact-line line');
        assert.ok(line);
        // The stub's line runs from the ghost's top-left corner 100px to the right.
        assert.strictEqual(Number(line.getAttribute('x1')), Number.parseFloat(ghost.style.left));
        assert.strictEqual(Number(line.getAttribute('x2')), Number.parseFloat(ghost.style.left) + 100);
    });

    it('does not move a node whose placement was refused, and does not throw', () => {
        const nodeEl = addNodeElement('n1');
        for (const reason of ['self', 'descendant'] as const) {
            const moves: MoveCall[] = [];
            const mind = stubMind({
                nodes: { n1: stubNode('n1') },
                onMove: (nodeId, dest) => moves.push({ nodeId, dest }),
            });
            const { jm } = stubJm(container, {}, mind, () => ({
                allowed: false,
                reason,
                dest: { parentId: 'n9', position: 0 },
            }));
            bind(jm, { groups: ['editing'] });

            assert.doesNotThrow(() => {
                dragPointer(nodeEl, { x: 10, y: 10 }, { x: 30, y: 40 });
            });
            assert.deepStrictEqual(moves, [], `${reason} must not reach moveNode`);
            assert.strictEqual(
                document.querySelector('.jsmind-interact-preview'),
                null,
                `${reason} must still tear the preview down`
            );
        }
    });

    it('still moves a node in native mode and when the map cannot pan', () => {
        const nodeEl = addNodeElement('n1');
        // Same geometry as above: the ghost ends up wholly right of `n2`.
        paintShadowNodes({ n1: { left: 0, right: 20 }, n2: { left: -50, right: 0 } });
        const dest: JmHitPlacementDest = { parentId: 'n2', position: 1 };
        const viewports: Array<Partial<InteractViewport>> = [
            { mode: 'native', canPan: true },
            { canPan: false },
        ];
        for (const viewport of viewports) {
            const moves: MoveCall[] = [];
            const mind = stubMind({
                nodes: { n1: stubNode('n1') },
                onMove: (nodeId, destination) => moves.push({ nodeId, dest: destination }),
            });
            const { jm } = stubJm(container, viewport, mind, () => ({ allowed: true, dest }));
            polyfillPointerCapture(container);
            bind(jm, { groups: ['editing'] });

            dragPointer(nodeEl, { x: 10, y: 10 }, { x: 30, y: 40 });

            assert.deepStrictEqual(
                moves,
                [{ nodeId: 'n1', dest }],
                `${viewport.mode ?? 'viewport'}/canPan=${viewport.canPan} must still move the node`
            );
        }
    });

    it('pans from the root instead of moving it when viewport is also open', () => {
        const rootEl = addNodeElement('root');
        const moves: MoveCall[] = [];
        const mind = stubMind({
            nodes: { root: stubNode('root') },
            rootId: 'root',
            onMove: (nodeId, dest) => moves.push({ nodeId, dest }),
        });
        const { jm, log } = stubJm(container, {}, mind);
        polyfillPointerCapture(container);
        bind(jm, { groups: ['viewport', 'editing'] });

        dragPointer(rootEl, { x: 10, y: 10 }, { x: 30, y: 40 });

        assert.deepStrictEqual(log.panBy, [{ dx: 20, dy: 30 }]);
        assert.deepStrictEqual(moves, []);
        assert.deepStrictEqual(log.hitPlacement, [], 'a root drag is not a placement query');
        assert.strictEqual(document.querySelector('.jsmind-interact-preview'), null);
    });

    it('ignores a root drag when only editing is enabled', () => {
        const rootEl = addNodeElement('root');
        const moves: MoveCall[] = [];
        const mind = stubMind({
            nodes: { root: stubNode('root') },
            rootId: 'root',
            onMove: (nodeId, dest) => moves.push({ nodeId, dest }),
        });
        const { jm, log } = stubJm(container, {}, mind);
        const { captures } = polyfillPointerCapture(container);
        bind(jm, { groups: ['editing'] });

        dragPointer(rootEl, { x: 10, y: 10 }, { x: 30, y: 40 });

        assert.deepStrictEqual(log.panBy, []);
        assert.deepStrictEqual(moves, []);
        assert.deepStrictEqual(captures, []);
        assert.strictEqual(document.querySelector('.jsmind-interact-preview'), null);
    });

    it('keeps panning a node under the default attach', () => {
        const nodeEl = addNodeElement('n1');
        const moves: MoveCall[] = [];
        const mind = stubMind({
            nodes: { n1: stubNode('n1') },
            onMove: (nodeId, dest) => moves.push({ nodeId, dest }),
        });
        const { jm, log } = stubJm(container, {}, mind, () => ({
            allowed: true,
            dest: { parentId: 'n2', position: 0 },
        }));
        polyfillPointerCapture(container);
        bind(jm);

        dragPointer(nodeEl, { x: 10, y: 10 }, { x: 30, y: 40 });

        assert.deepStrictEqual(log.panBy, [{ dx: 20, dy: 30 }]);
        assert.deepStrictEqual(moves, []);
        assert.deepStrictEqual(log.hitPlacement, []);
        assert.strictEqual(document.querySelector('.jsmind-interact-preview'), null);
    });

    it('removes the preview and skips the write when detached mid-drag', () => {
        const nodeEl = addNodeElement('n1');
        const moves: MoveCall[] = [];
        const mind = stubMind({
            nodes: { n1: stubNode('n1') },
            onMove: (nodeId, dest) => moves.push({ nodeId, dest }),
        });
        const { jm } = stubJm(container, {}, mind, () => ({
            allowed: true,
            dest: { parentId: 'n2', position: 0 },
        }));
        const ui = bind(jm, { groups: ['editing'] });
        polyfillPointerCapture(container);

        dispatch(nodeEl, pointerEvent('pointerdown', { clientX: 10, clientY: 10 }));
        dispatch(nodeEl, pointerEvent('pointermove', { clientX: 30, clientY: 40 }));
        assert.ok(document.querySelector('.jsmind-interact-preview'));

        ui.detach();

        assert.strictEqual(document.querySelector('.jsmind-interact-preview'), null);
        dispatch(nodeEl, pointerEvent('pointerup', { clientX: 30, clientY: 40 }));
        assert.deepStrictEqual(moves, []);
    });

});
