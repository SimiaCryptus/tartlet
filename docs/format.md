# Tartlet — Data & File Format Specification

This document specifies the primary text and JSON data formats read and written by Tartlet:

1. **Tartlet Composition Source** (`.tartlet` / Strudel-family text DSL)
2. **Music IR** (serialized JSON intermediate representation)
3. **Album Catalog & Sketch JSON** (playground album & share format)
4. **WAV Sample Banks & Manifests** (host-supplied audio assets)

For exhaustive function and control tables, see [language.md](language.md), [language_extensions.md](language_extensions.md), [samples.md](samples.md), and [diagnostics.md](diagnostics.md).

---

## 1. Format Identity

| Format              | Extension(s)           | MIME Type                   | Encoding                                                                | Versioning                             |
| :------------------ | :--------------------- | :-------------------------- | :---------------------------------------------------------------------- | :------------------------------------- |
| **Tartlet Source**  | `.tartlet`, `.strudel` | `text/plain; charset=utf-8` | UTF-8                                                                   | Registry levels `L1` / `L2` / `L3`     |
| **Music IR**        | `.tartlet.ir.json`     | `application/json`          | UTF-8 JSON                                                              | Integer `version` field in root object |
| **Album JSON**      | `.json`                | `application/json`          | UTF-8 JSON                                                              | `schemaVersion` field                  |
| **Sample Manifest** | `manifest.json`        | `application/json`          | UTF-8 JSON                                                              | `version` field + per-file SHA-256     |
| **Sample Audio**    | `.wav`                 | `audio/wav`                 | RIFF/WAVE little-endian (PCM 16/24-bit, IEEE float 32-bit, mono/stereo) | Standard RIFF/WAVE                     |

---

## 2. Tartlet Composition Source (DSL Grammar)

### 2.1 Document Structure (Summary EBNF)

Statements terminate at a newline, `;`, or EOF. A leading `.` on the next line continues a method chain. Line comments (`// ...`) and block comments (`/* ... */`) are preserved in the syntax tree.

```ebnf
Document     ::= Statement*
Statement    ::= Directive
               | Binding
               | LabeledTrack
               | Expression

Directive    ::= "setcpm" "(" Expr ")"
               | "sample" "(" String "," String ")"
               | "samples" "(" String ")"
               | "importClip" "(" String "," String ("," ObjectLiteral)? ")"

Binding      ::= ("const" | "let") Ident "=" (Lambda | Expr)
LabeledTrack ::= ("$" | Ident) ":" Expr

Lambda       ::= Ident "=>" Expr
               | "(" IdentList? ")" "=>" Expr

Expr         ::= Primary ( "." Ident "(" ArgList? ")" )*
Primary      ::= Number | String | Ident | Call | "(" Expr ")" | "[" ArgList? "]"
```

### 2.2 Mini-Notation Grammar (Inside Quoted Pattern Strings)

Strings passed to pattern constructors (`s("...")`, `note("...")`, `n("...")`, etc.) are parsed by the closed mini-notation parser:

| Construct              | Syntax                   | Meaning                                       |
| :--------------------- | :----------------------- | :-------------------------------------------- |
| **Sequence**           | `a b c`                  | Subdivide cycle equally across elements       |
| **Rest**               | `~`                      | Silence for that slot                         |
| **Sub-sequence**       | `[a b]`                  | Group elements into one step                  |
| **Polyrhythm / Stack** | `[a, b]` or `a, b`       | Play branches simultaneously                  |
| **Polymeter**          | `{a b c, d e}%n`         | Align steps across differing lengths          |
| **Alternation**        | `<a b c>`                | One item per cycle                            |
| **Speed / Slow**       | `a*4`, `a/2`             | Repeat faster or stretch slower               |
| **Euclidean rhythm**   | `bd(3,8)` or `bd(3,8,1)` | Bjorklund distribution with optional rotation |
| **Elongate / Weight**  | `a@2`, `a _ _`           | Relative duration weight                      |
| **Replicate**          | `a!3`                    | Repeat as separate equal steps                |
| **Degrade / Choice**   | `a?`, `a?0.3`, `a\|b`    | Seeded probabilistic drop or choice           |

See [language.md](language.md#mini-notation) for the complete mini-notation specification and [language_extensions.md](language_extensions.md) for user-defined functions and L3 standard library helpers.

---

## 3. Music IR, Album & Sample Formats

### 3.1 Music IR (`Program`)

The checker lowers source text into a prototype-free, JSON-serializable `Program` IR:

- `version`: schema version integer.
- `cpm`: normalized rational tempo `[numerator, denominator]` (serialized as `[n, d]`, or decimal strings outside safe-integer bounds).
- `outputs`: ordered array of compiled track IR nodes (each carrying `id`, `label`, `expr`, and muting status).
- `resources`: validated list of relative `sample(...)` / `samples(...)` declarations.
- `params`: declared `param(name, default, min?, max?)` descriptors.
- `advisories`: static safety/listening advisories (e.g., `I-EXT-PULSE`, headphone-only flags).

### 3.2 Sample Bank Manifest (`manifest.json`)

Host-supplied WAV sample banks are indexed by a manifest validated as untrusted input (see [samples.md](samples.md)):

```json
{
  "version": 1,
  "name": "studio-kit",
  "license": "CC0-1.0",
  "entries": [
    {
      "name": "kick",
      "path": "drums/kick.wav",
      "sha256": "<64-hex-sha256>",
      "license": "CC0-1.0",
      "kind": "impulse"
    }
  ]
}
```

### 3.3 Album Catalog JSON

The playground bundles and mounts collections of sketches as JSON albums (stored under `albums/` at the repository root) containing `id`, `name`, `description`, `author`, `license`, and `sketches[]` (`name`, inline `source` or external relative `file` pointing to a dedicated `.tartlet` file, optional `seed`, `description`, `category`, `tags`, `rating`, `comment`).

---

## 4. Semantics & Validation Rules

- **Closed Registry**: All built-in constructors, controls, and transforms are resolved against the authoritative registry (`L1` core Strudel, `L2` extended Strudel, `L3` Tartlet extensions). Unknown names produce structured errors and mute only the affected track.
- **Declaration Order**: Bindings and user functions must be declared before use; shadowing built-in registry names and self-recursion are rejected statically.
- **Relative Sample Paths**: Sample paths MUST be relative to the host's configured root. Absolute paths, URL schemes, backslashes, and escaping `..` segments are rejected at check time.
- **Content Pinning**: Loaded WAV files are verified against their manifest SHA-256 hash; mismatches emit `W-RES-HASH` rather than silently playing modified bytes.
- **Structured Diagnostics**: Every warning or error is returned as `{ id, severity, message, range, track?, fix? }` (see [diagnostics.md](diagnostics.md)).

---

## 5. Versioning & Compatibility

- **Additive Registry Growth**: New controls and transforms are added as `L3` extensions without breaking existing `L1`/`L2` documents.
- **IR Validation**: `fromJson` rejects unknown schema versions and any object containing `__proto__`, `constructor`, or `prototype` keys.
- **Forward-Compatible Diagnostics**: Unrecognized optional metadata fields in Album JSON are ignored; invalid sketches are skipped with user-visible notices.

---

## 6. Security & Limits

- **Zero Code Execution**: `eval`, `new Function`, `import`/`export`, `class`, `new`, loops (`for`, `while`), and property access on arbitrary JS objects are syntactically forbidden (`E-LX-*`).
- **Bounded Sizes**: Hard caps enforce maximum source length, AST depth, inline-expansion size, query step count, event density, and WAV byte length.
- **Untrusted Binary Parsing**: The RIFF/WAVE parser is hand-written and bounds-checked; malformed headers or unsupported encodings are rejected with `W-RES-FORMAT`.
- **No Core Network Access**: Parsing and checking never perform network or filesystem I/O.

---

## 7. Complete Annotated Examples

### Minimal Valid Composition

```js
$: s('bd*2 [~ bd] sd ~, hh*8').gain(0.8);
```

### Full-Featured Composition (Tempo, Bindings, User Function, Live Param, Acoustics)

```js
setcpm(96 / 4);

// User-defined helper function (structurally non-recursive)
const shimmer = (x) => x.room(0.45).delay(0.25).gain(0.65);

// Live controllable cutoff parameter (exposed as a slider in hosts)
const cutoff = param('cutoff', 900, 150, 4500);

drums: s('bd(3,8), [~ sd]*2, hh*8?0.15').gain(0.85);

bass: note('<d2 d2 f2 c2>').s('sawtooth').lpf(cutoff).decay(0.22).sustain(0.4).release(0.15);

lead: n('<0 2 4 7 9 7 4 2>').scale('D:minor').s('triangle').every(4, shimmer).space('hall').slow(2);
```
