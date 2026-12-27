
import { JmMind } from '../model/mind.ts';
import { mergeJsMindOptions, type JsMindOptionsInput, type JsMindOptions } from '../common/option.ts';
import { JmView } from '../view/index.ts';
import { MindmapArranger } from '../arranger/mindmap.ts';
import { JmMindChangeCoordinator } from './mind-change-coordinator.ts';
import { JmNodeSide } from '../model/data/node.ts';
import { JmNodeContent } from '../model/data/node-content.ts';

import { JmCommander } from './commander.ts';
import { JmHistoryManager } from './history-manager.ts';
import { JmMindSerializerFactory } from '../serialization/serializer-factory.ts';

/**
 * Main class for jsMind mind map operations.
 *
 * Owns the session: it creates the view, opens and closes a map on it, and
 * issues display commands through {@link JsMind.commander}. Turning the map
 * into a document or into a picture is handled elsewhere - by the factory
 * below and by those commands.
 *
 * @public
 */
class JsMind {
    /**
     * Gets the version of jsMind.
     *
     * @returns The version string.
     */
    static get Version(): string { return '2.0'; }

    /**
     * Gets the author of jsMind.
     *
     * @returns The author string.
     */
    static get Author(): string { return 'hizzgdev@163.com'; }

    /**
     * The mind map model class. Construct a map with `new jsMind.Mind()`, then
     * pass it to {@link JsMind.open}.
     */
    static Mind = JmMind;

    /**
     * Factory for serializers. `jsMind.Serializer.create('json')` is the only
     * implemented format; `'freemind'` is a placeholder whose `serialize` and
     * `deserialize` throw `JsMindError`. See the serialization reference.
     */
    static Serializer = JmMindSerializerFactory;

    /**
     * Node side values used when placing a node.
     *
     * `SideA`, `SideB`, and `Center` are the canonical, business-agnostic,
     * orientation-independent model values. Runtime access is `jsMind.NodeSide`;
     * `JmNodeSide` is the typings name for the same object.
     *
     * `Left` and `Right` are aliases for the current horizontal mind map:
     * `Left = SideB = -1`, `Right = SideA = 1`. If `Up` / `Down` are added later
     * for a vertical layout, they are also aliases, not new model values.
     */
    static NodeSide = JmNodeSide;

    /**
     * Node content class. Construct a replacement with
     * `jsMind.NodeContent.createText('...')`, then assign it to `node.content`.
     */
    static NodeContent = JmNodeContent;

    /** The options for this jsMind instance. */
    options: JsMindOptions;

    /** The currently opened mind map, or null if none is open. */
    mind: JmMind | null = null;

    /** The state coordinator instance for managing the state of the mind map. */
    private readonly coordinator: JmMindChangeCoordinator;

    /**
     * The view the map is rendered in.
     *
     * @remarks
     * Held for the one thing that is not a command: applying the instance's
     * viewport mode to the box when a map is opened. The commands reach the
     * view through {@link JsMind.commander}, which is what a caller holds.
     */
    private readonly view: JmView;

    /**
     * Issues display-affecting commands - export, zoom - without changing the
     * map.
     *
     * @remarks
     * Held on to from outside: a shell, a toolbar button or a keyboard shortcut
     * keeps this reference and calls it, instead of going through the instance
     * every time.
     */
    readonly commander: JmCommander;

    /**
     * Records document changes of the open map and undoes or redoes them.
     *
     * `Since: 2.5.0`
     *
     * @remarks
     * Sits alongside {@link JsMind.commander}: the commander changes what is
     * displayed, this changes what is stored. Recording is off by default;
     * call {@link JmHistoryManager.enable} to start recording, and the host
     * provides any keyboard shortcuts or buttons by calling
     * {@link JmHistoryManager.undo} and {@link JmHistoryManager.redo}.
     */
    readonly historyManager: JmHistoryManager;

    /**
     * Creates a new jsMind instance.
     *
     * @param options - Configuration options for the jsMind instance.
     */
    private constructor(
        options: JsMindOptions,
        view: JmView,
        mindChangeCoordinator: JmMindChangeCoordinator,
        commander: JmCommander,
        historyManager: JmHistoryManager
    ) {
        this.options = options;
        this.view = view;
        this.coordinator = mindChangeCoordinator;
        this.commander = commander;
        this.historyManager = historyManager;
    }

    /**
     * Creates a jsMind instance and attaches its view to a container.
     *
     * @param container - The container element, or the id of an element in the document.
     * @param options - Configuration for the instance. Every group and every field in it
     *                  may be omitted, and omitted ones use the library defaults - which
     *                  include taking the container's box over with the transform
     *                  viewport. `{ view: { viewportMode: 'native' } }` keeps native
     *                  scrolling instead, and is what a host without its own gestures
     *                  wants for a map larger than its box.
     * @returns A promise that resolves to the new instance. No mind map is open yet;
     *          call {@link JsMind.open} with a {@link JmMind} to display one.
     */
    static async create(container: string | HTMLElement, options?: JsMindOptionsInput): Promise<JsMind> {
        const mergedOptions = mergeJsMindOptions(options);
        const arranger = new MindmapArranger(mergedOptions.layout);
        const view = await JmView.create(container, arranger, mergedOptions.view);
        const mindChangeCoordinator = new JmMindChangeCoordinator(arranger, view);
        const commander = new JmCommander(view);
        const historyManager = new JmHistoryManager();
        return new JsMind(mergedOptions, view, mindChangeCoordinator, commander, historyManager);
    }

    /**
     * Opens a mind map.
     *
     * @remarks
     * Opening replaces whatever is displayed. A map that is already open is
     * closed first, which drops its rendered nodes and its observer: without
     * that, opening a second map on the same view stacks it on top of the
     * first, and opening the map that is already open keeps rendering the
     * previous style.
     *
     * Opened is also when the instance's viewport mode is applied: an instance
     * created without options owns the box from here on - `overflow` is already
     * the viewport's, and the map starts at the identity rather than at the
     * corner the previous one was left at. An instance created with
     * `{ view: { viewportMode: 'native' } }` keeps native scrolling, and its
     * {@link JsMind.commander} refuse to move the map.
     *
     * @param mind - The mind map instance to open.
     * @returns A promise that resolves when the mind map has been opened.
     */
    async open(mind: JmMind): Promise<void> {
        this.close();
        this.mind = mind;
        this.historyManager.onMindMapOpened(mind);
        await this.coordinator.onMindMapOpened(mind);
        this.view.takeOverViewport();
        mind.observerManager.addObserver(this.coordinator);
    }


    /**
     * Closes the current mind map, if one is open.
     *
     * After `close`, {@link JsMind.mind} is `null` until you {@link JsMind.open} another map.
     */
    close(): void {
        if(this.mind) {
            this.coordinator.onMindMapClosed(this.mind!);
            this.historyManager.onMindMapClosed(this.mind);
            this.mind = null;
        }
    }
}

export default JsMind;

// Example pages and the CLI image export look the library up as a global.
// Package consumers use the default export from the ESM bundle, or the CJS
// entry at `dist/jsmind.cjs`. A classic script tag loads `dist/jsmind.umd.js`,
// which assigns this same global without an `export`.
(globalThis as { jsMind?: typeof JsMind }).jsMind = JsMind;
