/**
 * @fileoverview Minimal headless-browser harness for UI tests.
 *
 * @remarks
 * The renderer measures text with `getBoundingClientRect()`, which jsdom
 * returns as zeros — it has no layout engine. So anything that asserts on
 * geometry needs a real browser, and this is the smallest thing that provides
 * one: launch Chromium, talk DevTools over Node's built-in WebSocket, evaluate
 * expressions, shut it down.
 *
 * No Playwright, no Puppeteer. The capability needed is three calls wide.
 */

import { spawn, spawnSync } from 'node:child_process';
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    readdirSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { join, dirname, extname, relative, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { test, type TestContext } from 'node:test';

const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');

/** Where the library bundle has to live for a browser to load it. */
const BUNDLE = join(REPO_ROOT, 'dist/jsmind.js');

/**
 * Where a failed case leaves its last picture.
 *
 * @remarks
 * Gitignored, and uploaded to the run's Actions artifacts by
 * `.github/workflows/ci.yml`. Nothing here leaves the runner.
 */
const SCREENSHOT_DIR = join(REPO_ROOT, 'test-results');

/** How long a slug may get, so a long case name cannot overflow the path limit. */
const SLUG_LIMIT = 80;

/** Launch attempts before giving up, each on a fresh port. */
const LAUNCH_ATTEMPTS = 3;

/** DevTools poll attempts, 200ms apart, so about 30 seconds. */
const WAIT_ATTEMPTS = 150;

/**
 * How long a DevTools command may go unanswered before the case fails.
 *
 * @remarks
 * Normal commands answer in milliseconds. A runner under load can leave one
 * unanswered for a long time, and a 30-second ceiling let a single stall cost
 * a whole minute once the failure screenshot waited on the same browser.
 */
const DEVTOOLS_TIMEOUT = 12_000;

/** Ceiling for a diagnostic screenshot — never worth as long as a test. */
const SCREENSHOT_TIMEOUT = 5_000;

/** Marks a case whose browser stopped answering, so the screenshot is skipped. */
class DevToolsTimeoutError extends Error {}

/**
 * Rejects when a promise takes too long.
 *
 * @remarks
 * Every wait in this file needs a ceiling. Chromium on a CI runner sometimes
 * neither opens a port nor exits, and an unbounded `await` there does not fail —
 * it hangs until the job's own timeout kills it ten minutes later, which reads
 * as "the suite is broken" rather than "one browser start stalled".
 *
 * @param promise - Work to bound.
 * @param ms - Budget in milliseconds.
 * @param label - What was being attempted, for the error message.
 * @param error - Optional error constructor, so callers can tell a DevTools
 * timeout from the case's own failure.
 * @returns The promise's value.
 */
async function withTimeout<T>(
    promise: Promise<T>,
    ms: number,
    label: string,
    error: new (message: string) => Error = Error
): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([
            promise,
            new Promise<never>((_, reject) => {
                timer = setTimeout(
                    () => reject(new error(`${label} timed out after ${ms}ms`)),
                    ms
                );
            }),
        ]);
    } finally {
        if (timer) {
            clearTimeout(timer);
        }
    }
}

/**
 * Locates a Chromium binary.
 *
 * @returns Path to the binary, or null when none exists.
 */
function findBrowser(): string | null {
    const candidates = [
        process.env.CHROME_PATH,
        '/usr/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/google-chrome',
        '/usr/bin/google-chrome-stable',
    ];
    for (const candidate of candidates) {
        if (candidate && existsSync(candidate)) {
            return candidate;
        }
    }
    for (const name of ['chromium', 'chromium-browser', 'google-chrome']) {
        const which = spawnSync('which', [name], { encoding: 'utf8' });
        const found = which.stdout?.trim();
        if (which.status === 0 && found) {
            return found;
        }
    }
    return null;
}

/**
 * Returns the newest modification time under a directory.
 *
 * @param dir - Directory to walk.
 * @returns Milliseconds since epoch, or 0 for an empty tree.
 */
function newestMtime(dir: string): number {
    let newest = 0;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        const stamp = entry.isDirectory() ? newestMtime(full) : statSync(full).mtimeMs;
        newest = Math.max(newest, stamp);
    }
    return newest;
}

/**
 * The refusal a host without consent gets, verbatim.
 *
 * @remarks
 * The way out is part of the message: the reader who has just been refused is
 * the one who needs it, and it has to be a command they can paste. Pinned by
 * `__tests__/build/ui-launch-gate.test.ts`.
 */
const REFUSAL = `UI tests do not run on this host.

They need a real browser, and this machine is not the one that decides - a
green here can be a green on a stale bundle. CI runs them.

To reproduce a flake locally anyway:
    ALLOW_LOCAL_UI_TESTS=1 npm run build && ALLOW_LOCAL_UI_TESTS=1 npm run test:ui`;

/**
 * Whether this host may start a browser for the UI suite.
 *
 * @remarks
 * CI answers yes by existing: `GITHUB_ACTIONS` is set for every process a job
 * starts. A developer machine has to say `ALLOW_LOCAL_UI_TESTS=1` by name, so
 * an accidental local run cannot quietly stand in for the runner.
 *
 * The comparison is on the exact string `'1'`, not on truthiness: a variable
 * exported empty (`ALLOW_LOCAL_UI_TESTS=`) is what a half-finished setup looks
 * like, and it must not read as consent.
 *
 * @param env - Environment to read.
 * @returns True when CI is running or the caller asked for it.
 */
export function hostMayRunUiTests(env: NodeJS.ProcessEnv = process.env): boolean {
    return Boolean(env.GITHUB_ACTIONS) || env.ALLOW_LOCAL_UI_TESTS === '1';
}

/**
 * Requires the host to have consented before anything is spawned.
 *
 * @throws When this machine is neither CI nor explicitly allowed.
 */
function requireAConsentingHost(): void {
    if (!hostMayRunUiTests()) {
        throw new Error(REFUSAL);
    }
}

/**
 * Requires the browser bundle to exist and to be newer than the sources.
 *
 * @remarks
 * This deliberately does not build. Building from inside a test means a suite
 * that stalls on a build failure, blocks its worker, and hides the real error
 * behind a timeout — which is exactly what happened on CI when this ran in a
 * coverage-instrumented parallel worker.
 *
 * On CI it refuses to build (see below). Locally it does, so `npm run ci` keeps
 * working unchanged. Either way a stale bundle is never tolerated — it would let
 * these tests pass against code that no longer exists.
 */
function ensureBundle(): void {
    const stale = () => {
        if (!existsSync(BUNDLE)) {
            return 'missing';
        }
        return newestMtime(join(REPO_ROOT, 'src')) > statSync(BUNDLE).mtimeMs ? 'stale' : null;
    };

    const problem = stale();
    if (!problem) {
        return;
    }

    // On CI the bundle must already exist: ci.yml builds before running tests,
    // because a build spawned from inside a coverage-instrumented parallel
    // worker blocks that worker and turns a build failure into an opaque
    // timeout. Locally, building here keeps `npm run ci` working as-is — its
    // order is format, type-check, test, build, and that script is not ours to
    // reorder.
    if (process.env.CI) {
        throw new Error(
            `${BUNDLE} is ${problem} — ci.yml must run \`npm run build\` before the tests. ` +
                'UI tests exercise the built bundle a browser loads, not the sources.'
        );
    }

    const result = spawnSync('npm', ['run', 'build'], {
        cwd: REPO_ROOT,
        encoding: 'utf8',
        stdio: 'pipe',
        timeout: 180_000,
    });
    if (result.status !== 0 || stale()) {
        throw new Error(
            `could not build the bundle (status ${result.status}):\n` +
                `${result.stdout ?? ''}\n${result.stderr ?? ''}`
        );
    }
}

/**
 * The most recently launched live harness in this process.
 *
 * @remarks
 * `node:test` gives a case no way to reach the browser another module started,
 * and a failure wrapper only has the case name to work with. A file has one
 * live harness at a time (`node --test` runs each file in its own process and a
 * file's cases one after another), so recording it at launch is enough for the
 * wrapper to photograph the page the failing case was looking at. `close()`
 * clears it: a harness whose browser is gone has no picture to give.
 */
let lastHarness: BrowserHarness | undefined;

/** File names already taken this run, so two cases cannot overwrite one picture. */
const takenShotNames = new Set<string>();

/**
 * Turns a case name into a safe file name.
 *
 * @remarks
 * Case names are English today, but nothing stops one from being written in
 * Chinese or from carrying punctuation and spaces. Letters and digits survive
 * (any script, so Chinese stays readable), every other run of characters
 * collapses to a single dash, and `NFKC` first means a full-width or decomposed
 * character is not mistaken for punctuation.
 *
 * @param name - Case name.
 * @returns File name without extension.
 */
function slug(name: string): string {
    const flattened = name
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '');
    return flattened.slice(0, SLUG_LIMIT) || 'case';
}

/**
 * Makes one slug unique within this run.
 *
 * @param base - Slug derived from the case name.
 * @returns A slug no earlier call returned.
 */
function uniqueShotName(base: string): string {
    let candidate = base;
    for (let suffix = 2; takenShotNames.has(candidate); suffix += 1) {
        candidate = `${base}-${suffix}`;
    }
    takenShotNames.add(candidate);
    return candidate;
}

/** One evaluated value result from the page. */
type Evaluation<T> = T;

/**
 * A live headless browser speaking DevTools.
 */
export class BrowserHarness {
    // Declared as fields rather than constructor parameter properties: Node's
    // type stripping cannot erase parameter properties, which is exactly what
    // tsconfig's erasableSyntaxOnly forbids.
    private readonly chrome: ReturnType<typeof spawn>;

    private readonly socket: WebSocket;

    private readonly profileDir: string;

    private sessionId: string;

    private nextId = 0;

    private readonly pending = new Map<number, (value: unknown) => void>();

    private constructor(
        chrome: ReturnType<typeof spawn>,
        socket: WebSocket,
        profileDir: string
    ) {
        this.chrome = chrome;
        this.socket = socket;
        this.profileDir = profileDir;
        this.sessionId = '';
    }

    /**
     * Starts Chromium and opens a blank page.
     *
     * @remarks
     * Refuses first, before the bundle check and before any process exists: a
     * host that may not run this suite must not spend a build on it, and a
     * refusal that arrives after Chromium is already up is a race with `ps`.
     *
     * Retries with a fresh port and profile each attempt. One CI run sat for ten
     * minutes because a browser start neither opened its port nor exited, and
     * nothing here imposed a deadline — the job timeout was the first thing to
     * notice.
     *
     * @returns A ready harness.
     * @throws When this host is neither CI nor explicitly allowed to run the
     * suite, with the message that says how to allow it.
     */
    static async launch(): Promise<BrowserHarness> {
        requireAConsentingHost();
        ensureBundle();

        const binary = findBrowser();
        if (!binary) {
            throw new Error(
                'no Chromium found. UI tests need a real browser: none of ' +
                    '/usr/bin/chromium, /usr/bin/chromium-browser, /usr/bin/google-chrome exist. ' +
                    'Set CHROME_PATH to point at one.'
            );
        }

        let lastError: Error | null = null;
        for (let attempt = 1; attempt <= LAUNCH_ATTEMPTS; attempt++) {
            try {
                const started = await BrowserHarness.launchOnce(binary);
                lastHarness = started;
                return started;
            } catch (error) {
                lastError = error as Error;
                console.error(`ui harness launch ${attempt}/${LAUNCH_ATTEMPTS}: ${lastError.message}`);
            }
        }
        throw lastError ?? new Error('could not start a browser');
    }

    /**
     * One launch attempt.
     *
     * @param binary - Chromium path.
     * @returns A ready harness.
     */
    private static async launchOnce(binary: string): Promise<BrowserHarness> {
        const port = 9400 + Math.floor(Math.random() * 400);
        const profileDir = mkdtempSync(join(tmpdir(), 'jsmind-ui-'));
        const chrome = spawn(
            binary,
            [
                '--headless=new',
                `--remote-debugging-port=${port}`,
                `--user-data-dir=${profileDir}`,
                '--no-sandbox',
                '--disable-gpu',
                '--disable-dev-shm-usage',
                '--hide-scrollbars',
                '--force-device-scale-factor=1',
                'about:blank',
            ],
            { stdio: 'ignore' }
        );

        let exitCode: number | null = null;
        chrome.on('exit', (code: number | null) => {
            exitCode = code;
        });

        let socket: WebSocket | null = null;
        try {
            const version = await waitForDevTools(port, () => exitCode);
            socket = new WebSocket(version.webSocketDebuggerUrl);
            const live = socket;
            await withTimeout(
                new Promise<void>((resolve, reject) => {
                    live.onopen = () => resolve();
                    live.onerror = () => reject(new Error('could not open the DevTools socket'));
                }),
                10_000,
                'DevTools socket open'
            );

            // The session id only exists after attaching, so the harness is built
            // without it and filled in before any session-scoped call is made.
            const harness = new BrowserHarness(chrome, live, profileDir);
            live.onmessage = (event: MessageEvent) => {
                const message = JSON.parse(String(event.data)) as { id?: number };
                if (message.id !== undefined && harness.pending.has(message.id)) {
                    const resolve = harness.pending.get(message.id)!;
                    harness.pending.delete(message.id);
                    resolve(message);
                }
            };

            const created = await harness.send('Target.createTarget', { url: 'about:blank' });
            const attached = await harness.send('Target.attachToTarget', {
                targetId: created.result.targetId as string,
                flatten: true,
            });
            harness.sessionId = attached.result.sessionId as string;

            await harness.send('Page.enable');
            await harness.send('Runtime.enable');
            return harness;
        } catch (error) {
            try {
                socket?.close();
            } catch {
                // Ignore.
            }
            chrome.kill('SIGKILL');
            await new Promise(resolve => setTimeout(resolve, 200));
            rmSync(profileDir, { recursive: true, force: true });
            throw error;
        }
    }

    /**
     * Sends a DevTools command.
     *
     * @param method - DevTools method name.
     * @param params - Method parameters.
     * @returns The raw response.
     */
    async send(
        method: string,
        params: Record<string, unknown> = {},
        timeout: number = DEVTOOLS_TIMEOUT
    ): Promise<{
        result: Record<string, unknown>;
    }> {
        const id = ++this.nextId;
        // Bounded for the same reason the launch is: a DevTools command that is
        // never answered must fail as a test error, not hang the worker. An
        // unanswered command leaves its resolver in `pending`; a late reply for
        // a timed-out id is harmless because nobody resolves on it any more.
        const response = await withTimeout(
            new Promise<{ result: Record<string, unknown> }>(resolve => {
                this.pending.set(id, resolve as (value: unknown) => void);
                this.socket.send(
                    JSON.stringify({
                        id,
                        method,
                        params,
                        ...(this.sessionId ? { sessionId: this.sessionId } : {}),
                    })
                );
            }),
            timeout,
            `DevTools ${method}`,
            DevToolsTimeoutError
        );
        return response;
    }

    /**
     * Writes a PNG of the page as it stands.
     *
     * @remarks
     * Diagnostic material, not an assertion. A red case is otherwise one
     * `AssertionError` line, and one geometry assertion has three failures that
     * print identically: nothing repainted, repainted somewhere else, or
     * repainted with the parent hidden as well.
     *
     * `Page.enable` is already on from the launch, so the only call needed is
     * the capture itself.
     *
     * @param name - Case name, turned into the file name.
     * @returns Absolute path of the file written.
     */
    async captureScreenshot(name: string): Promise<string> {
        const response = await this.send(
            'Page.captureScreenshot',
            { format: 'png' },
            SCREENSHOT_TIMEOUT
        );
        const file = join(SCREENSHOT_DIR, `${uniqueShotName(slug(name))}.png`);
        mkdirSync(SCREENSHOT_DIR, { recursive: true });
        writeFileSync(file, Buffer.from(response.result.data as string, 'base64'));
        return file;
    }

    /**
     * Loads an HTML document and waits a frame for layout to settle.
     *
     * @param html - Full document body markup.
     */
    async setContent(html: string): Promise<void> {
        const tree = await this.send('Page.getFrameTree');
        const frameTree = tree.result.frameTree as { frame: { id: string } };
        await this.send('Page.setDocumentContent', {
            frameId: frameTree.frame.id,
            html: `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0">${html}</body></html>`,
        });
        await this.settle();
    }

    /**
     * Waits for two animation frames so measurements are stable.
     */
    async settle(): Promise<void> {
        await this.evaluate(
            `new Promise(resolve =>
                requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`,
            true
        );
    }

    /**
     * Evaluates an expression in the page.
     *
     * @param expression - JavaScript to run.
     * @param awaitPromise - Whether to await a returned promise.
     * @returns The value, deserialised.
     */
    async evaluate<T = unknown>(expression: string, awaitPromise = false): Promise<Evaluation<T>> {
        const response = await this.send('Runtime.evaluate', {
            expression,
            returnByValue: true,
            awaitPromise,
        });
        const payload = response.result as {
            result?: { value?: unknown };
            exceptionDetails?: { text?: string; exception?: { description?: string } };
        };
        if (payload.exceptionDetails) {
            throw new Error(
                `page exception: ${
                    payload.exceptionDetails.exception?.description ??
                    payload.exceptionDetails.text
                }`
            );
        }
        return payload.result?.value as T;
    }

    /**
     * Installs the built library on the page.
     *
     * The bundle is an ES module, so it cannot be evaluated as a classic
     * script. Importing it from a blob URL runs it, and the module assigns
     * `globalThis.jsMind` for the expressions that follow.
     */
    async loadBundle(): Promise<void> {
        const source = readFileSync(BUNDLE, 'utf8');
        await this.evaluate(
            `(async () => {
                const url = URL.createObjectURL(new Blob([${JSON.stringify(source)}], { type: 'text/javascript' }));
                try {
                    await import(url);
                } finally {
                    URL.revokeObjectURL(url);
                }
            })()`,
            true
        );
    }

    /**
     * Sets the viewport size used for layout and click coordinates.
     *
     * @param width - CSS pixel width.
     * @param height - CSS pixel height.
     */
    async setViewport(width: number, height: number): Promise<void> {
        await this.send('Emulation.setDeviceMetricsOverride', {
            width,
            height,
            deviceScaleFactor: 1,
            mobile: false,
        });
    }

    /**
     * Navigates the page to a URL and waits for it to finish loading.
     *
     * @param url - Absolute URL to open.
     */
    async navigate(url: string): Promise<void> {
        await this.send('Page.navigate', { url });
        const deadline = Date.now() + 15_000;
        while (Date.now() < deadline) {
            const href = await this.evaluate<string>('location.href');
            const ready = await this.evaluate<string>('document.readyState');
            if ((href === url || href.startsWith(url)) && ready === 'complete') {
                await this.settle();
                return;
            }
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        throw new Error(`page did not load ${url}`);
    }

    /**
     * Finds a viewport point inside a host where a press reaches the map's
     * background.
     *
     * @remarks
     * A double-click fits the whole map only when its series starts and ends on
     * the background. Once the map is fitted it is centred under the middle of
     * the container, so a case that needs to double-click the background has to
     * find one rather than assume the centre is blank.
     *
     * The probe asks the question the interaction asks: the topmost document
     * element at the point must be the host (content inside its shadow root
     * reports the host), and inside the shadow root neither the element nor an
     * ancestor may be a node or an expander. A point just inside the edges is
     * skipped, and a four-pixel cushion is required, so neither the map's
     * border nor rounding decides the hit.
     *
     * @param hostId - Id of the element holding the map.
     * @returns A viewport point in CSS pixels.
     */
    async backgroundPoint(hostId: string): Promise<{ x: number; y: number }> {
        const point = await this.evaluate<{ x: number; y: number } | null>(`(() => {
            const host = document.getElementById(${JSON.stringify(hostId)});
            const root = host && host.shadowRoot;
            if (!root) {
                return null;
            }
            const area = host.getBoundingClientRect();
            const inset = 8;
            const step = 12;
            const isBlank = (x, y) => {
                if (document.elementFromPoint(x, y) !== host) {
                    return false;
                }
                const hit = root.elementFromPoint(x, y);
                return Boolean(hit) && !hit.closest('.jsmind-node, .jsmind-node-expander');
            };
            for (let y = area.top + inset; y < area.bottom - inset; y += step) {
                for (let x = area.left + inset; x < area.right - inset; x += step) {
                    if (
                        isBlank(x, y)
                        && isBlank(x - 4, y)
                        && isBlank(x + 4, y)
                        && isBlank(x, y - 4)
                        && isBlank(x, y + 4)
                    ) {
                        return { x, y };
                    }
                }
            }
            return null;
        })()`);
        if (!point) {
            throw new Error(`no background point inside #${hostId}`);
        }
        return point;
    }

    /**
     * Dispatches a real left click at a viewport point.
     *
     * @param x - CSS pixel X, as `getBoundingClientRect()` reports it.
     * @param y - CSS pixel Y, as `getBoundingClientRect()` reports it.
     */
    async clickAt(x: number, y: number): Promise<void> {
        const params = {
            x,
            y,
            button: 'left',
            clickCount: 1,
        };
        await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...params });
        await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...params });
    }

    /**
     * Dispatches a real double click at a viewport point.
     *
     * @remarks
     * Two press/release pairs with a rising `clickCount`, which is what a
     * browser sees when a reader double-clicks: the second release carries
     * `clickCount: 2` and the `dblclick` follows it. A synthesised
     * `MouseEvent('dblclick')` would skip the two presses - and those presses
     * are exactly what a drag handler could swallow, so it would prove the
     * listener is wired without proving the gesture survives the drag.
     *
     * @param x - CSS pixel X, as `getBoundingClientRect()` reports it.
     * @param y - CSS pixel Y, as `getBoundingClientRect()` reports it.
     */
    async doubleClickAt(x: number, y: number): Promise<void> {
        for (const clickCount of [1, 2]) {
            const params = { x, y, button: 'left', clickCount };
            await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...params });
            await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...params });
        }
        await this.settle();
    }

    /**
     * Dispatches a real wheel event at a viewport point.
     *
     * @remarks
     * A real event rather than a synthesised one, because the shell's handler
     * reads `clientX`/`clientY` and calls `preventDefault`: a dispatched
     * `WheelEvent` would prove the arithmetic and say nothing about whether the
     * listener is reachable from where the reader actually scrolls.
     *
     * @param x - CSS pixel X, as `getBoundingClientRect()` reports it.
     * @param y - CSS pixel Y, as `getBoundingClientRect()` reports it.
     * @param deltaY - Scroll amount; negative zooms in.
     */
    async wheelAt(x: number, y: number, deltaY: number): Promise<void> {
        await this.send('Input.dispatchMouseEvent', {
            type: 'mouseWheel',
            x,
            y,
            deltaX: 0,
            deltaY,
        });
    }

    /**
     * Drags with a real left-button pointer.
     *
     * @remarks
     * A real mouse rather than dispatched `PointerEvent`s: the gesture handlers
     * capture the pointer and turn moves into a pan, and a synthesised event
     * would prove the listener's arithmetic while saying nothing about whether
     * Chrome delivers the moves at all. Chrome derives pointer events from
     * mouse input, so this is the same path a hand takes.
     *
     * The travel is split into moves because a gesture is a stream, not a jump:
     * one move would still pass an assertion on the total, but not the one about
     * a drag that leaves the element mid-way.
     *
     * @param from - Press point, in CSS pixels.
     * @param dx - Total horizontal travel.
     * @param dy - Total vertical travel.
     * @param steps - How many `pointermove`s to split the travel into.
     */
    async dragBy(from: { x: number; y: number }, dx: number, dy: number, steps = 6): Promise<void> {
        await this.send('Input.dispatchMouseEvent', {
            type: 'mousePressed',
            x: from.x,
            y: from.y,
            button: 'left',
            clickCount: 1,
        });
        for (let step = 1; step <= steps; step += 1) {
            await this.send('Input.dispatchMouseEvent', {
                type: 'mouseMoved',
                x: from.x + (dx * step) / steps,
                y: from.y + (dy * step) / steps,
                button: 'left',
                buttons: 1,
            });
        }
        await this.send('Input.dispatchMouseEvent', {
            type: 'mouseReleased',
            x: from.x + dx,
            y: from.y + dy,
            button: 'left',
            clickCount: 1,
        });
        await this.settle();
    }

    /**
     * Shuts the browser down and removes its temporary profile.
     */
    async close(): Promise<void> {
        if (lastHarness === this) {
            lastHarness = undefined;
        }
        try {
            this.socket.close();
        } catch {
            // Already gone.
        }
        this.chrome.kill('SIGKILL');
        await new Promise(resolve => setTimeout(resolve, 150));
        rmSync(this.profileDir, { recursive: true, force: true });
    }
}

/**
 * Photographs the page and logs where it went.
 *
 * @remarks
 * Never throws: the case's own error is the reason the run is red, and a
 * DevTools call that fails here (browser already gone, no harness in this file,
 * a page that will not paint) must not replace it with a screenshot error.
 *
 * A case that failed because DevTools stopped answering is not photographed:
 * that browser just proved it cannot service a command, so asking for a
 * screenshot would add another stalled call before the runner finally reports
 * the real error. The original timeout is the useful diagnostic here.
 *
 * @param harness - Browser to photograph, when one is still open.
 * @param name - Case name.
 * @param cause - Why the case failed, for deciding whether a picture can help.
 */
async function captureFailure(
    harness: BrowserHarness | undefined,
    name: string,
    cause?: unknown
): Promise<void> {
    if (!harness || cause instanceof DevToolsTimeoutError) {
        return;
    }
    try {
        const file = await harness.captureScreenshot(name);
        console.error(`[ui] failure screenshot: ${file}`);
    } catch (error) {
        console.error(`[ui] no failure screenshot for "${name}": ${(error as Error).message}`);
    }
}

/** Name of the case the wrapper is running, for a helper nested inside it. */
let runningCase = '';

/**
 * Declares a case that leaves a picture behind when it fails.
 *
 * @remarks
 * `node:test` has no failure hook, so the wrapper is the hook. Use this instead
 * of `test` in any file that has a live harness; files that only drive the CLI
 * keep plain `test`, because the browser those spawn is a child process there
 * is nothing to photograph through.
 *
 * The picture is diagnostic material for a red run that cannot be reproduced,
 * not an assertion. Its path goes to stderr so a CI log names it.
 *
 * @param name - Case name, also the picture's file name.
 * @param body - What the case does.
 */
export function testWithShot(
    name: string,
    body: (t: TestContext) => Promise<void>
): void {
    test(name, async (t: TestContext) => {
        runningCase = name;
        try {
            await body(t);
        } catch (error) {
            await captureFailure(lastHarness, name, error);
            throw error;
        }
    });
}

/**
 * Runs a case body against a browser and closes it afterwards.
 *
 * @remarks
 * For files that need a fresh page per case: the harness is closed in a
 * `finally`, which runs before the failure wrapper sees the error, so a wrapper
 * there would find a dead browser. Photographing in the `catch` is the last
 * moment the failing page is still on screen. The case name comes from the
 * enclosing {@link testWithShot}.
 *
 * @param body - What to do with the browser.
 */
export async function withHarness(body: (harness: BrowserHarness) => Promise<void>): Promise<void> {
    const harness = await BrowserHarness.launch();
    try {
        await body(harness);
    } catch (error) {
        await captureFailure(harness, runningCase, error);
        throw error;
    } finally {
        await harness.close();
    }
}

/**
 * Polls the DevTools endpoint until it answers.
 *
 * @param port - Debugging port.
 * @returns The `/json/version` payload.
 */
async function waitForDevTools(
    port: number,
    exited: () => number | null
): Promise<Record<string, string>> {
    for (let attempt = 0; attempt < WAIT_ATTEMPTS; attempt++) {
        const code = exited();
        if (code !== null) {
            throw new Error(`browser exited with code ${code} before opening DevTools`);
        }
        try {
            const response = await fetch(`http://127.0.0.1:${port}/json/version`);
            if (response.ok) {
                return (await response.json()) as Record<string, string>;
            }
        } catch {
            // Not listening yet.
        }
        await new Promise(resolve => setTimeout(resolve, 200));
    }
    throw new Error(`browser never exposed DevTools on port ${port}`);
}


const MIME_TYPES: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.map': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
};

/**
 * A tiny static file server so the browser can load real pages and ES modules.
 *
 * @remarks
 * `Page.setDocumentContent` has no origin, so `<script type="module">` cannot
 * fetch `../dist/jsmind.js`. Serving the repo over localhost gives the
 * playground the same layout a person would open.
 */
export class StaticServer {
    private readonly server: Server;

    readonly origin: string;

    private constructor(server: Server, origin: string) {
        this.server = server;
        this.origin = origin;
    }

    /**
     * Serves `root` on an ephemeral port.
     *
     * @param root - Directory to expose. Defaults to the repository root.
     * @returns A listening server.
     */
    static start(root: string = REPO_ROOT): Promise<StaticServer> {
        const directory = resolve(root);
        const httpServer = createServer((request, response) => {
            void serveFile(directory, request, response);
        });
        return new Promise((resolveStart, reject) => {
            httpServer.once('error', reject);
            httpServer.listen(0, '127.0.0.1', () => {
                const address = httpServer.address();
                if (!address || typeof address === 'string') {
                    reject(new Error('static server did not bind a TCP port'));
                    return;
                }
                resolveStart(new StaticServer(httpServer, `http://127.0.0.1:${address.port}`));
            });
        });
    }

    /**
     * Stops the server.
     */
    close(): Promise<void> {
        return new Promise((resolveClose, reject) => {
            this.server.close(error => {
                if (error) {
                    reject(error);
                    return;
                }
                resolveClose();
            });
        });
    }
}

/**
 * Writes one file from `root` as an HTTP response, or 404 / 403.
 *
 * @param root - Directory the server is allowed to read.
 * @param request - Incoming request.
 * @param response - Response to fill.
 */
async function serveFile(
    root: string,
    request: IncomingMessage,
    response: ServerResponse
): Promise<void> {
    const rawPath = request.url ?? '/';
    const relativePath = decodeURIComponent(new URL(rawPath, 'http://127.0.0.1').pathname);
    const resolved = resolve(root, `.${relativePath}`);
    const rel = relative(root, resolved);
    if (rel.startsWith('..') || resolve(root, rel) !== resolved) {
        response.writeHead(403);
        response.end();
        return;
    }

    try {
        const body = await readFile(resolved);
        const type = MIME_TYPES[extname(resolved)] ?? 'application/octet-stream';
        response.writeHead(200, { 'content-type': type });
        response.end(body);
    } catch {
        response.writeHead(404);
        response.end();
    }
}
