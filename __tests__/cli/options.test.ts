/**
 * @fileoverview Unknown options: allow-lists, the stderr warning, `--strict`.
 *
 * @remarks
 * The defect this covers is a whole class of silent no-ops: an option that no
 * subcommand took was accepted by the parser, dropped by the command, and the
 * run still exited 0. A caller that only reads exit codes and stdout could not
 * tell it apart from working.
 *
 * The allow-lists themselves are asserted as a table — every subcommand, every
 * option it declares — because the failure mode is a missing entry, and a
 * missing entry is invisible unless something walks the whole table. The policy
 * around them (warning vs `--strict`, stdout left parseable) is asserted through
 * the real process, since that is where a stream can be crossed by accident.
 */

import { test } from 'node:test';
import assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
    COMMAND_OPTIONS,
    GLOBAL_OPTIONS,
    OPTION_SPEC,
    assertOptionValues,
    checkOptions,
    commandKey,
    unknownOptions,
} from '../../src/cli/options.ts';
import { packageVersion } from '../../src/cli/version.ts';
import { CliError, CliExit } from '../../src/cli/exit.ts';
import { scratch, capture } from './helpers.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '../../src/cli/index.ts');
const FIXTURE = join(HERE, '../e2e/fixtures/valid-styled.json');

/**
 * Every key the allow-list table is expected to carry.
 *
 * @remarks
 * Written out rather than derived from the table, because the thing worth
 * checking is that the table covers the commands that exist. Deriving it would
 * make the test agree with the table by construction, including when a key is
 * misspelt — `mind set-style` is assembled from two words by
 * {@link commandKey} and a typo there would silently skip the check instead of
 * failing.
 */
const EXPECTED_KEYS = [
    'create',
    'validate',
    'context',
    'export image',
    'export html',
    'help',
    'mind find',
    'mind list-edges',
    'mind add-child',
    'mind move',
    'mind remove-node',
    'mind add-edge',
    'mind remove-edge',
    'mind set-style',
    'mind expand-all',
    'mind collapse-all',
    'mind expand-to-depth',
    'mind expand-to-node',
    'node set-text',
    'node set-folded',
    'node set-side',
    'node set-style',
];

/**
 * Runs the CLI as a real child process.
 *
 * @param args - Arguments after the program name.
 * @returns Exit code and both streams.
 */
function runCli(args: string[]): { code: number; stdout: string; stderr: string } {
    const result = spawnSync(
        process.execPath,
        ['--experimental-strip-types', '--no-warnings', CLI, ...args],
        { encoding: 'utf8' }
    );
    return {
        code: result.status ?? -1,
        stdout: result.stdout ?? '',
        stderr: result.stderr ?? '',
    };
}

/**
 * Copies the fixture into a scratch directory.
 *
 * @returns The path, the directory to remove, and the original text.
 */
function fixtureCopy(): { file: string; dir: string; before: string } {
    const dir = scratch();
    const file = join(dir, 'm.json');
    copyFileSync(FIXTURE, file);
    return { file, dir, before: readFileSync(file, 'utf8') };
}

test('options - the table spells every command the CLI dispatches', () => {
    assert.deepStrictEqual(
        Object.keys(COMMAND_OPTIONS).sort(),
        [...EXPECTED_KEYS].sort(),
        'every command and subcommand needs an allow-list entry'
    );
});

test('options - each subcommand accepts its own options and nothing from the globals', () => {
    for (const [key, allowed] of Object.entries(COMMAND_OPTIONS)) {
        const positionals = key.split(' ');

        assert.deepStrictEqual(
            unknownOptions(positionals, allowed),
            [],
            `${key} must accept every option it declares`
        );
        assert.deepStrictEqual(
            unknownOptions(positionals, [...GLOBAL_OPTIONS, ...allowed]),
            [],
            `${key} must accept the global options alongside its own`
        );
        assert.deepStrictEqual(
            unknownOptions(positionals, ['sdie']),
            ['sdie'],
            `${key} must not accept a misspelt option`
        );
    }
});

test('options - the global set is legal everywhere, a sibling subcommand\'s flag is not', () => {
    // The known case from the issue: `--side` belongs to `add-child` only.
    assert.deepStrictEqual(unknownOptions(['mind', 'add-child'], ['side']), []);
    assert.deepStrictEqual(unknownOptions(['mind', 'move'], ['side']), ['side']);
    // `--tone` is a `node set-style` field, not a document-level one.
    assert.deepStrictEqual(unknownOptions(['node', 'set-style'], ['tone']), []);
    assert.deepStrictEqual(unknownOptions(['mind', 'set-style'], ['tone']), ['tone']);
    assert.deepStrictEqual(unknownOptions(['mind', 'set-style'], ['default-tone']), []);
});

test('options - `commandKey` reads only the words that select a command', () => {
    // Nothing to look up: no command, or a group with no subcommand yet.
    assert.strictEqual(commandKey([]), undefined);
    assert.strictEqual(commandKey(['mind']), undefined);
    assert.strictEqual(commandKey(['node']), undefined);
    // `export` is a group too, so its kind is the second word and the paths
    // after it are not command words.
    assert.strictEqual(commandKey(['export']), undefined);
    assert.strictEqual(commandKey(['export', 'image', 'm.json', 'out.png']), 'export image');

    // A file path sits where the next word would be, and is not one.
    assert.strictEqual(commandKey(['context', 'm.json']), 'context');
    assert.strictEqual(commandKey(['node', 'set-text', 'm.json']), 'node set-text');

    // Every group is one level deep, so the second word is the whole
    // subcommand and the file path after it is never read as a command word.
    assert.strictEqual(commandKey(['mind', 'set-style']), 'mind set-style');
    assert.strictEqual(commandKey(['mind', 'set-style', 'm.json']), 'mind set-style');
    assert.strictEqual(commandKey(['mind', 'move', 'm.json']), 'mind move');
});

test('options - an invocation with no command is judged against the global set', () => {
    // `jsmind --jdson` is a typo for a global flag even though nothing was asked
    // to run; refusing to say so is how the silent-acceptance class starts.
    assert.deepStrictEqual(unknownOptions([], ['jdson']), ['jdson']);
    assert.deepStrictEqual(unknownOptions([], ['json']), []);
});

test('options - an unknown command is left to its own usage error', () => {
    // The dispatcher will refuse it. Adding an options complaint would bury the
    // one message that names the actual mistake.
    assert.deepStrictEqual(unknownOptions(['nonsense'], ['side']), []);
    assert.deepStrictEqual(unknownOptions(['mind', 'nonsense'], ['side']), []);
});

test('options - the warning is one stderr line and the refusal is a usage error', () => {
    const warned = capture(() => {
        checkOptions(['mind', 'move'], ['side'], false);
    });
    assert.strictEqual(warned.out, '', 'the warning must not reach stdout');
    assert.strictEqual(
        warned.err,
        'jsmind: warning: unknown option for "mind move": --side ' +
            '(--strict makes this an error)\n'
    );

    const refused = capture(() => {
        assert.throws(
            () => {
                checkOptions(['mind', 'move'], ['side', 'sdie'], true);
            },
            (err: unknown) => {
                assert.ok(err instanceof CliError);
                assert.strictEqual(err.exit, CliExit.Usage);
                assert.strictEqual(err.message, 'Unknown options for "mind move": --side, --sdie');
                return true;
            }
        );
    });
    assert.strictEqual(refused.out, '');
    assert.strictEqual(refused.err, '', 'a refusal is reported by the caller, not here');
});

test('options - a legal command line stays silent', () => {
    const quiet = capture(() => {
        checkOptions(['node', 'set-style'], ['node-id', 'tone', 'json'], false);
    });
    assert.strictEqual(quiet.out, '');
    assert.strictEqual(quiet.err, '');
});

test('options - every allowed name exists in the parser spec', () => {
    // An allow-list naming a flag the parser does not know can never take
    // effect, and the option would be reported as unknown however the caller
    // spelled the allow-list. Compare the two tables instead of trusting them.
    const allowed = new Set<string>([
        ...GLOBAL_OPTIONS,
        ...Object.keys(COMMAND_OPTIONS).flatMap(key => COMMAND_OPTIONS[key]),
    ]);

    for (const name of allowed) {
        assert.ok(
            OPTION_SPEC[name] !== undefined,
            `--${name} is allowed somewhere but unknown to the parser`
        );
    }
});

test('options - a known option with no value is refused, not read as `true`', () => {
    // Lenient parsing is what lets an unknown option through, and it also turns
    // a valueless known option into `true`. These two are what that would have
    // cost: `--depth` silently falling back to its default, and `--output`
    // taking the next flag as a path.
    const missing = capture(() => {
        assert.throws(
            () => {
                assertOptionValues([{ kind: 'option', name: 'depth' }]);
            },
            (err: unknown) => {
                assert.ok(err instanceof CliError);
                assert.strictEqual(err.exit, CliExit.Usage);
                assert.strictEqual(err.message, 'Option \'--depth <value>\' argument missing');
                return true;
            }
        );
    });
    assert.strictEqual(missing.out, '');

    const ambiguous = capture(() => {
        assert.throws(
            () => {
                assertOptionValues([
                    { kind: 'option', name: 'output', value: '--json', inlineValue: false },
                ]);
            },
            (err: unknown) => {
                assert.ok(err instanceof CliError);
                assert.strictEqual(err.message, 'Option \'--output\' argument is ambiguous.');
                return true;
            }
        );
    });
    assert.strictEqual(ambiguous.out, '');

    // An unknown option with no value is unknown, not malformed: that case
    // belongs to the allow-list, and must not be turned into this error.
    assertOptionValues([{ kind: 'option', name: 'sdie' }]);
    // A value given inline is unambiguous even when it starts with a dash.
    assertOptionValues([{ kind: 'option', name: 'output', value: '--json', inlineValue: true }]);
});

test('options - every boolean option refuses a value instead of dropping the flag', () => {
    // `--dry-run=true` arrives as the string 'true', which no command's
    // `values['dry-run'] === true` matches, so the flag was dropped and the
    // write it was meant to suppress went ahead. All three value checks strict
    // mode made have to come back, not two of them.
    const booleans = Object.entries(OPTION_SPEC as Record<string, { type?: string }>)
        .filter(([, spec]) => spec.type === 'boolean')
        .map(([name]) => name);
    assert.ok(booleans.length > 0, 'the spec has boolean options to check');

    for (const name of booleans) {
        for (const value of ['1', 'true', '']) {
            assert.throws(
                () => {
                    assertOptionValues([{ kind: 'option', name, value, inlineValue: true }]);
                },
                (err: unknown) => {
                    if (!(err instanceof CliError)) {
                        return false;
                    }
                    assert.strictEqual(err.exit, CliExit.Usage);
                    assert.strictEqual(err.message, `Option '--${name}' does not take an argument`);
                    return true;
                },
                `--${name}=${value} must be a usage error`
            );
        }
        // Still legal without a value: that is the only shape it has.
        assertOptionValues([{ kind: 'option', name }]);
    }
});

test('cli - a boolean option with a value exits 2 and writes nothing', () => {
    // The regression this covers mutated the input file: `--dry-run=true` read
    // as "not dry", so the write went through. Through the real process, the
    // file is the proof.
    const { file, dir, before } = fixtureCopy();
    const target = join(dir, 'out.json');

    try {
        const runs: string[][] = [
            ['node', 'set-text', file, '--node-id', 'jm-a1', '--text', 'renamed', '--dry-run=true'],
            ['node', 'set-text', file, '--node-id', 'jm-a1', '--text', 'renamed', '--dry-run=1'],
            ['node', 'set-text', file, '--node-id', 'jm-a1', '--text', 'renamed', '--backup=1'],
            ['node', 'set-text', file, '--node-id', 'jm-a1', '--text', 'renamed', '--output', target, '--dry-run=true'],
            ['context', file, '--json=1'],
            ['mind', 'find', file, '--node-id', 'root', '--strict=1'],
            ['--version=1'],
        ];

        for (const args of runs) {
            const run = runCli(args);
            const spelled = args[args.length - 1] as string;
            const option = spelled.slice(2, spelled.indexOf('='));

            assert.strictEqual(run.code, CliExit.Usage, `jsmind ${args.join(' ')} must exit 2`);
            assert.strictEqual(run.stdout, '', 'a refused command prints no result');
            assert.strictEqual(run.stderr, `Option '--${option}' does not take an argument\n`);
            assert.strictEqual(readFileSync(file, 'utf8'), before, 'the input stays untouched');
            assert.strictEqual(existsSync(target), false, 'nothing is written to a redirect target');
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('cli - an unknown option warns, exits 0 and leaves the file alone', () => {
    const { file, dir, before } = fixtureCopy();

    try {
        const run = runCli(['mind', 'find', file, '--node-id', 'root', '--sdie']);

        assert.strictEqual(run.code, CliExit.Ok, 'a warning must not change the exit code');
        assert.strictEqual(run.stderr, 'jsmind: warning: unknown option for "mind find": --sdie ' + '(--strict makes this an error)\n');
        assert.ok(
            run.stdout.includes('"id": "root"'),
            'the command still runs and prints its result'
        );
        assert.strictEqual(readFileSync(file, 'utf8'), before, 'a read-only command must not write');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('cli - the same command line with --strict exits 2 and writes nothing', () => {
    const { file, dir, before } = fixtureCopy();
    const target = join(dir, 'out.json');

    try {
        const run = runCli([
            'node',
            'set-text',
            file,
            '--node-id',
            'jm-a1',
            '--text',
            'renamed',
            '--sdie',
            '--strict',
            '--output',
            target,
        ]);

        assert.strictEqual(run.code, CliExit.Usage);
        assert.strictEqual(run.stdout, '', 'a refused command prints no result');
        assert.strictEqual(run.stderr, 'Unknown option for "node set-text": --sdie\n');
        assert.strictEqual(readFileSync(file, 'utf8'), before, 'the input stays untouched');
        assert.strictEqual(existsSync(target), false, 'a refused command writes nothing, not even to --output');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('cli - a repeated value option arrives as a list, in order', () => {
    // `--highlight` is the first option in the parser table with
    // `multiple: true`. Without it the parser keeps only the last value, so a
    // caller asking for two labels would silently get an answer about one —
    // and the run would still exit 0.
    const { file, dir } = fixtureCopy();

    try {
        const run = runCli([
            'context',
            file,
            '--highlight',
            '清洗规则',
            '--highlight',
            'earth',
            '--json',
        ]);

        assert.strictEqual(run.code, CliExit.Ok);
        const parsed = JSON.parse(run.stdout) as {
            highlighted: Record<string, { id: string } | null>;
        };
        assert.deepStrictEqual(Object.keys(parsed.highlighted), ['清洗规则', 'earth']);
        assert.strictEqual(parsed.highlighted['清洗规则']?.id, 'jm-b1');
        assert.strictEqual(parsed.highlighted.earth, null);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('cli - a repeated value option given another flag as its value is refused', () => {
    // `--highlight --json` is a missing value, not a request to highlight the
    // string `--json`. The lenient parser would take the flag as the value.
    const { file, dir } = fixtureCopy();

    try {
        const run = runCli(['context', file, '--highlight', '--json']);

        assert.strictEqual(run.code, CliExit.Usage);
        assert.match(run.stderr, /Option '--highlight' argument is ambiguous/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('cli - --json output stays parseable when an option is unknown', () => {
    const { file, dir } = fixtureCopy();

    try {
        const run = runCli(['context', file, '--json', '--sdie']);

        assert.strictEqual(run.code, CliExit.Ok);
        assert.ok(run.stderr.includes('--sdie'), 'the warning is on stderr');
        assert.ok(!run.stdout.includes('--sdie'), 'and nowhere near stdout');
        // The whole point: a `| jq` consumer still gets one JSON document.
        const parsed = JSON.parse(run.stdout) as { nodes: { id: string }[] };
        assert.ok(Array.isArray(parsed.nodes), 'the payload is the command\'s own result');
        assert.strictEqual(parsed.nodes[0].id, 'root');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('cli - a mutating command ignores the unknown option and does its real work', () => {
    const { file, dir } = fixtureCopy();

    try {
        const run = runCli(['node', 'set-text', file, '--node-id', 'jm-a1', '--text', 'renamed', '--sdie']);

        assert.strictEqual(run.code, CliExit.Ok);
        assert.ok(run.stderr.includes('--sdie'));
        assert.ok(
            readFileSync(file, 'utf8').includes('renamed'),
            'the option that was understood still applies'
        );
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('cli - an option that belongs to this subcommand is not reported', () => {
    // The allow-list must be wide enough: `add-child` takes `--side` for a
    // direct child of the root, and a warning there would teach callers to
    // ignore warnings.
    const { file, dir } = fixtureCopy();

    try {
        const run = runCli(['mind', 'add-child', file, '--parent-id', 'root', '--text', 'leaf', '--side', 'left']);

        assert.strictEqual(run.code, CliExit.Ok);
        assert.strictEqual(run.stderr, '', 'no warning for a flag of this subcommand');
        assert.ok(run.stdout.includes('side=left'));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('cli - --version prints the manifest version and nothing else', () => {
    const version = packageVersion();
    assert.strictEqual(
        version,
        (JSON.parse(readFileSync(join(HERE, '../../package.json'), 'utf8')) as { version: string })
            .version,
        'the reported version is the manifest version'
    );

    for (const args of [['--version'], ['mind', 'find', '--version']]) {
        const run = runCli(args);

        assert.strictEqual(run.code, CliExit.Ok, `jsmind ${args.join(' ')} should succeed`);
        assert.strictEqual(run.stdout, `${version}\n`, 'the version alone, on one line');
        assert.strictEqual(run.stderr, '');
    }
});

test('cli - the root help lists the new global options', () => {
    const run = runCli(['--help']);

    assert.strictEqual(run.code, CliExit.Ok);
    assert.ok(run.stdout.includes('--strict'), 'the help explains how to refuse an unknown option');
    assert.ok(run.stdout.includes('--version'));
});

/**
 * The warning one unknown flag produces for a command.
 *
 * @param command - The command key the invocation is filed under.
 * @param flag - The option name, without its leading dashes.
 * @returns The exact stderr line.
 */
function warning(command: string, flag: string): string {
    return `jsmind: warning: unknown option for "${command}": --${flag} ` +
        '(--strict makes this an error)\n';
}

test('cli - the write flags are unknown to the commands that only read', () => {
    // The defect this closes: `--output` / `--dry-run` / `--backup` were
    // listed as global, so `validate x.json --output y.json` printed "valid",
    // exited 0, left stderr empty, and never wrote y.json. A caller reading
    // only the exit code could not tell that apart from working.
    const { file, dir, before } = fixtureCopy();
    const target = join(dir, 'redirect.json');

    try {
        for (const command of ['validate', 'context']) {
            for (const flag of ['dry-run', 'output', 'backup']) {
                const flags = flag === 'output' ? ['--output', target] : [`--${flag}`];
                const run = runCli([command, file, ...flags]);

                assert.strictEqual(run.code, CliExit.Ok, `${command} still runs and reports`);
                assert.strictEqual(run.stderr, warning(command, flag));
                assert.ok(run.stdout.length > 0, 'the command result still reaches stdout');
                assert.strictEqual(existsSync(target), false, 'nothing is written to the redirect');
                assert.strictEqual(readFileSync(file, 'utf8'), before, 'the input stays untouched');
            }
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('cli - export warns about a write flag rather than refusing it', () => {
    // `export` cannot join the loop above: a successful export needs a browser.
    // A missing input still shows the policy — the flag is reported and
    // ignored, and the run ends with the IO error the missing file earns
    // instead of the usage error `--strict` would produce. Same technique as
    // export.test.ts's `--transparent` case.
    const dir = scratch();

    try {
        const target = join(dir, 'redirect.png');
        const run = runCli(['export', 'image', 'missing.json', join(dir, 'p.png'), '--output', target]);

        assert.strictEqual(
            run.code,
            CliExit.IoError,
            'without --strict an unknown flag is not a usage error'
        );
        assert.strictEqual(
            run.stderr,
            `${warning('export image', 'output')}File not found: missing.json\n`
        );
        assert.strictEqual(run.stdout, '', 'the failed export prints no result');
        assert.strictEqual(existsSync(target), false, 'nothing is written to the redirect');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('cli - the same write flags under --strict exit 2, export included', () => {
    const { file, dir, before } = fixtureCopy();
    const target = join(dir, 'redirect.json');

    try {
        // `export` is checked here rather than in the warning test above: under
        // --strict the refusal happens before the renderer is reached, so the
        // assertion does not depend on a browser being installed. Same
        // `checkOptions` branch either way.
        const commandLines: { args: string[]; command: string; flag: string }[] = [
            { args: ['validate', file], command: 'validate', flag: 'output' },
            { args: ['context', file], command: 'context', flag: 'dry-run' },
            { args: ['context', file], command: 'context', flag: 'backup' },
            { args: ['export', 'image', file, join(dir, 'p.png')], command: 'export image', flag: 'output' },
        ];

        for (const { args, command, flag } of commandLines) {
            const flags = flag === 'output' ? ['--output', target] : [`--${flag}`];
            const run = runCli([...args, ...flags, '--strict']);

            assert.strictEqual(run.code, CliExit.Usage, `--strict must refuse ${command} --${flag}`);
            assert.strictEqual(run.stdout, '', 'a refused command prints no result');
            assert.strictEqual(run.stderr, `Unknown option for "${command}": --${flag}\n`);
            assert.strictEqual(existsSync(target), false, 'a refused command writes nothing');
            assert.strictEqual(readFileSync(file, 'utf8'), before, 'the input stays untouched');
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('cli - a writing subcommand still takes --output and writes there', () => {
    const { file, dir, before } = fixtureCopy();
    const target = join(dir, 'redirect.json');

    try {
        const run = runCli(['mind', 'move', file, '--node-id', 'jm-b1', '--parent-id', 'jm-a2', '--output', target]);

        assert.strictEqual(run.code, CliExit.Ok, run.stderr);
        assert.strictEqual(run.stderr, '', 'the flag belongs to this subcommand');
        const written = JSON.parse(readFileSync(target, 'utf8')) as {
            nodes: Record<string, { parent: string | null }>;
        };
        assert.strictEqual(written.nodes['jm-b1']?.parent, 'jm-a2', 'the write landed in --output');
        assert.strictEqual(readFileSync(file, 'utf8'), before, 'the input file is left alone');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('cli - create takes --dry-run and --backup, and rejects --output', () => {
    const dir = scratch();
    const file = join(dir, 'new.json');
    const target = join(dir, 'redirect.json');

    try {
        // --dry-run prints the document and creates nothing.
        const dry = runCli(['create', file, '--title', '试运行', '--dry-run']);
        assert.strictEqual(dry.code, CliExit.Ok, dry.stderr);
        assert.strictEqual(dry.stderr, '', '--dry-run is a flag create accepts');
        assert.strictEqual(existsSync(file), false);
        assert.ok(dry.stdout.includes('jsmind_v2'), 'the document is printed');

        // --backup is accepted too; on a fresh path it has nothing to copy.
        const backup = runCli(['create', file, '--title', '备份', '--backup']);
        assert.strictEqual(backup.code, CliExit.Ok, backup.stderr);
        assert.strictEqual(backup.stderr, '');
        assert.ok(existsSync(file));

        // --output is not: the path is already the positional argument, so the
        // flag would be a second, competing answer to "where does this go".
        const out = runCli(['create', join(dir, 'second.json'), '--title', 'x', '--output', target]);
        assert.strictEqual(out.code, CliExit.Ok);
        assert.strictEqual(out.stderr, warning('create', 'output'));
        assert.ok(existsSync(join(dir, 'second.json')), 'the positional path is the one written');
        assert.strictEqual(existsSync(target), false, 'the redirect is not obeyed');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('cli - a read-only mind subcommand rejects the write flags', () => {
    // `find` and `list-edges` touch no file, so `--output` there is the same
    // silent no-op the allow-lists exist to prevent.
    const { file, dir } = fixtureCopy();
    const target = join(dir, 'redirect.json');

    try {
        for (const subcommand of ['find', 'list-edges']) {
            const run = runCli(['mind', subcommand, file, '--node-id', 'root', '--output', target]);

            assert.strictEqual(run.code, CliExit.Ok, `${subcommand} still runs`);
            assert.strictEqual(run.stderr, warning(`mind ${subcommand}`, 'output'));
            assert.strictEqual(existsSync(target), false);
        }
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
