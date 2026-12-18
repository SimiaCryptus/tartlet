# Tartlet CLI Reference

The `tartlet` CLI (`@tartlet/cli`, entry point `packages/cli/src/main.ts`) validates Tartlet music programs, emits compiled IR and discrete musical events, runs audio/timing sanity checks, classifies LLM generation corpora, prints the registry-generated system prompt, and manages sample collections.

## Synopsis

```text
tartlet <check|ir|events|sanity|corpus|prompt|samples> [file] [...]
```

## Subcommands

### `tartlet check <file> [--min-seconds <n>] [--all] [--json]`

Parse, type-check, and diagnose a Tartlet source file.

- `--min-seconds <n>`: Require the piece duration to be at least `<n>` seconds (surfaces `W-SONG-SHORT` diagnostics when shorter).
- `--all`: Include benign/informational diagnostics in the human-readable repair payload.
- `--json`: Print the diagnostics array as formatted JSON to `stdout` instead of the repair payload and piece duration summary.
- **Exit code**: `0` if there are no `error`-severity diagnostics; `1` if any error diagnostic is present; `2` if `<file>` is missing.

### `tartlet ir <file>`

Compile `<file>` and print its encoded canonical intermediate representation (`encodeProgram`) to `stdout`.

### `tartlet events <file> [begin] [end]`

Compile `<file>` and query all musical events in the rational cycle interval `[begin, end)` (defaults: `begin = 0`, `end = 1`). Prints one JSON object per event (`{ whole, part, value }`) as NDJSON on `stdout`.

### `tartlet sanity <file> [--cycles <n>]`

Compile `<file>` and run the Tartlet sanity checker over `<n>` cycles (default: `4`, capped at `4096`). Prints a JSON report containing the sanity findings and computed piece length (`cycles`, `seconds`, and formatted `text`).

- **Exit code**: `0` when `report.ok` is `true`; `1` otherwise.

### `tartlet corpus <runs-dir>`

Recursively walk `<runs-dir>` for `.json` files with a string `output` field, extract Tartlet code blocks, classify them, and print a JSON summary (`{ total, buckets, top }` — top 50 ranked entries) to `stdout`.

- **Exit code**: `2` if `<runs-dir>` is missing.

### `tartlet prompt`

Print the registry-generated Tartlet system prompt (`systemPrompt()`) to `stdout` for LLM and AI-agent workflows.

### `tartlet samples <import|verify|list> <dir> [...]`

Manage local sample collections:

- `tartlet samples import <dir> --into <collection> [--bank <name>] [--license <spdx>] [--root <note>]`
  Import audio files from `<dir>` into `<collection>`, printing each imported entry to `stdout`.
- `tartlet samples verify <dir>`
  Verify integrity and metadata of a sample collection. Prints any problems found and either `collection ok` (exit `0`) or `<N> problem(s)` (exit `1`).
- `tartlet samples list <dir> [--json]`
  List entries in a sample collection in tabular text or JSON (`--json`).

## Exit Codes

| Exit Code | Meaning |
| :---: | :--- |
| `0` | Success (no errors in `check`, `sanity` passed, `samples verify` clean, or output emitted). |
| `1` | Domain failure (error diagnostics in `check`, failed `sanity` report, or problems in `samples verify`). |
| `2` | CLI usage error (unknown subcommand or missing required arguments/flags). |

## Examples

```bash
# Check a Tartlet program and emit JSON diagnostics
tartlet check song.tartlet --json

# Enforce a minimum piece duration of 30 seconds
tartlet check song.tartlet --min-seconds 30

# Query events in the first 2 cycles
tartlet events song.tartlet 0 2

# Run an 8-cycle sanity check
tartlet sanity song.tartlet --cycles 8

# Print the LLM system prompt
tartlet prompt

# Verify and list a sample collection
tartlet samples verify ./my-samples
tartlet samples list ./my-samples --json
```
