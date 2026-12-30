import assert from 'node:assert/strict';
import test from 'node:test';
import { runTrustLabSuite } from '../server/trustLab.js';

test('AI Trust Lab executes all 10 Phase 2 scenarios and computes live detection metrics', () => {
  const report = runTrustLabSuite();

  assert.equal(report.engine, 'deterministic-verifier');
  assert.equal(report.totalTests, 10, 'Expected exactly 10 Trust Lab scenarios');
  assert.equal(report.cases.length, 10);

  for (const tc of report.cases) {
    assert.equal(
      tc.passed,
      true,
      `Trust Lab case "${tc.name}" failed. Expected: ${tc.expectedResult} | Actual: ${tc.actualResult}`
    );
    assert.ok(tc.evidenceVerification.length > 0);
  }

  assert.equal(report.passedCount, 10);
  assert.equal(report.failedCount, 0);
  assert.ok((report.verificationFailures ?? 0) >= 4, 'Expected TEST 5 & TEST 6 verification failures to be counted');
  assert.ok((report.unsupportedClaimDetections ?? 0) >= 4, 'Expected unsupported AI claims to be counted');
  assert.ok((report.contradictionDetections ?? 0) >= 1, 'Expected React vs Angular contradiction detection');

  // Spot-check key Phase 2 scenarios
  const t4 = report.cases.find((c) => c.id === 'tl_contradiction');
  assert.ok(t4?.sourceQuotes?.some((q) => /React/i.test(q)));
  assert.ok(t4?.sourceQuotes?.some((q) => /Angular/i.test(q)));

  const t5 = report.cases.find((c) => c.id === 'tl_unsupported_ai');
  assert.equal(t5?.unsupportedClaimDetections, 3);

  const t6 = report.cases.find((c) => c.id === 'tl_fabricated_quote');
  assert.equal(t6?.verificationFailures, 1);

  const t8 = report.cases.find((c) => c.id === 'tl_requirement_change');
  assert.ok(t8?.actualResult.includes('Messages: 2'));
  assert.ok(t8?.actualResult.includes('Prior snapshots: 1'));
});
