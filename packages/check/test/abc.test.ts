import { describe, expect, it } from 'vitest';
import { rat, ZERO } from '@tartlet/time';
import { compile } from '@tartlet/core';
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
});
