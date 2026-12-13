import { describe, expect, it } from 'vitest';
import { rat, ZERO } from '@tartlet/time';
import { compile } from '@tartlet/core';
import { addMeasure, createSampleMelodyScore } from '@tartlet/score';
import { printAbc } from '@tartlet/abc';
import { check } from '../src';

describe('abc() constructor integration in @tartlet/check', () => {
  it('lowers abc() into ScoreNode and composes with Tartlet controls and transforms', () => {
    const src = `
setcpm(108 / 4);
const theme = abc(\`
  M:4/4
  L:1/8
  K:C
  | C2 D2 E2 F2 | G4 E4 |
  w: Do Re Mi Fa Sol Mi
\`);
lead: theme.s('voice').transpose(2);
`;
    const res = check(src, { documentId: 'abc-test', blobIndex: '0' });
    expect(res.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    const compiled = compile(res.program);
    const { events } = compiled.query({ begin: ZERO, end: rat(2) }, { provenance: true });
    expect(events.length).toBe(6);
    const first = events[0]!;
    // C4 (60) transposed +2 -> D4 (62)
    expect(first.value.note).toEqual({ kind: 'midi', value: 62 });
    expect(first.value.s).toBe('voice');
    expect(first.value.syl).toBe('do');
  });

  it('reports E-ABC-SYNTAX and mutes only the broken track', () => {
    const src = `
bad: abc('M:not-a-meter\\nK:C\\nC2 D2');
good: s('bd*4');
`;
    const res = check(src, { documentId: 'abc-test', blobIndex: '0' });
    expect(res.diagnostics.some((d) => d.id === 'E-ABC-SYNTAX')).toBe(true);
    expect(res.program.outputs.find((o) => o.label === 'bad')?.status).toBe('muted-error');
    expect(res.program.outputs.find((o) => o.label === 'good')?.status).toBe('ok');
  });

  it('produces zero warnings when checking printed sample score with added measure', () => {
    const score = addMeasure(createSampleMelodyScore());
    const lines = ['setcpm(96 / 4);'];
    for (let i = 0; i < score.parts.length; i++) {
      const p = score.parts[i]!;
      const abcText = printAbc({ ...score, parts: [p], hairpins: [] });
      lines.push(`p${String(i)}: abc(\`\n${abcText}\n\`).s('${p.instrument.sound}');`);
    }
    const res = check(lines.join('\n'), { documentId: 'abc-sample', blobIndex: '0' });
    expect(res.diagnostics.filter((d) => d.severity !== 'info')).toEqual([]);
  });

  it('accepts a multi-voice ABC string bound to a const variable', () => {
    const src = `
// Evening Nocturne in D Minor
setcpm(96 / 4);

const scoreAbc = \`
X:1
T:Evening Nocturne in D Minor
C:Tartlet
M:4/4
L:1/8
Q:1/4=96
K:Dm
V:1 name="Lead Melody" clef=treble sound=triangle
| !mp!D3 F A2 G2- e2 | G2 F E !tenuto!D4 c2 e2 d2 d2 B2 B2 | !mf!A3 B !accent!c2 B2 | c2 F E !p!!tenuto!D4 c2 D2 D2 |
V:2 name="Warm Bass" clef=bass sound=sawtooth
| [D,,A,,]4 [D,,A,,]4 | [B,,,F,,]4 [A,,,E,,]4 | [F,,C,]4 [C,,G,,]4 | [A,,,E,,]3 A,,, [D,,A,,]4 |
\`;

lead_melody: abc(scoreAbc, 1).s('triangle').room(0.45).release(0.35);
warm_bass: abc(scoreAbc, 2).s('sawtooth').lpf(550).gain(0.55).release(0.3);
`;
    const res = check(src, { documentId: 'abc-const', blobIndex: '0' });
    expect(res.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
    expect(res.program.outputs.every((o) => o.status === 'ok')).toBe(true);
    const compiled = compile(res.program);
    const { events } = compiled.query({ begin: ZERO, end: rat(4) }, { provenance: false });
    expect(events.length).toBeGreaterThan(20);
  });
});
