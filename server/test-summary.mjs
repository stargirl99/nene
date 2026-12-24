export function parseTestSummary(output) {
  if (typeof output !== 'string' || !output.trim()) return null;
  const text = output.replace(/\x1b\[[0-9;]*m/g, '');

  // 1. node:test TAP (# pass N / # fail N) or spec reporter (ℹ pass N / ℹ fail N)
  const nodePass = text.match(/^[#ℹ]\s+pass\s+(\d+)\s*$/m);
  const nodeFail = text.match(/^[#ℹ]\s+fail\s+(\d+)\s*$/m);
  if (nodePass && nodeFail) {
    const nodeSkip = text.match(/^[#ℹ]\s+skipped\s+(\d+)\s*$/m);
    return {
      passed: Number(nodePass[1]),
      failed: Number(nodeFail[1]),
      skipped: nodeSkip ? Number(nodeSkip[1]) : 0,
    };
  }

  // 2. Jest: "Tests:       1 failed, 11 passed, 12 total"
  const jestLine = text.match(/^\s*Tests:\s+(.+?)\s+\d+\s+total\s*$/m);
  if (jestLine) {
    const body = jestLine[1];
    const p = body.match(/(\d+)\s+passed/i);
    const f = body.match(/(\d+)\s+failed/i);
    const s = body.match(/(\d+)\s+(?:skipped|pending|todo)/i);
    if (p || f) {
      return {
        passed: p ? Number(p[1]) : 0,
        failed: f ? Number(f[1]) : 0,
        skipped: s ? Number(s[1]) : 0,
      };
    }
  }

  // 3. Vitest: "Tests  11 passed | 1 failed (12)"
  const vitestLine = text.match(/^\s*Tests\s{2,}(.+?)\(\d+\)\s*$/m);
  if (vitestLine) {
    const body = vitestLine[1];
    const p = body.match(/(\d+)\s+passed/i);
    const f = body.match(/(\d+)\s+failed/i);
    const s = body.match(/(\d+)\s+skipped/i);
    if (p || f) {
      return {
        passed: p ? Number(p[1]) : 0,
        failed: f ? Number(f[1]) : 0,
        skipped: s ? Number(s[1]) : 0,
      };
    }
  }

  // 4. pytest: "===== 5 passed, 1 failed, 2 skipped in 0.3s ====="
  const pytestLine = text.match(/={2,}\s*([^=\n]+?)\s+in\s+[\d.]+s\s*={2,}/i);
  if (pytestLine) {
    const body = pytestLine[1];
    const p = body.match(/(\d+)\s+passed/i);
    const f = body.match(/(\d+)\s+(?:failed|errors?)/i);
    const s = body.match(/(\d+)\s+skipped/i);
    if (p || f || s) {
      return {
        passed: p ? Number(p[1]) : 0,
        failed: f ? Number(f[1]) : 0,
        skipped: s ? Number(s[1]) : 0,
      };
    }
  }

  // 5. cargo test: "test result: ok. 5 passed; 0 failed; 1 ignored"
  const cargoLine = text.match(/test result:\s+(?:ok|FAILED)\.\s+(\d+)\s+passed;\s+(\d+)\s+failed;\s+(\d+)\s+ignored/i);
  if (cargoLine) {
    return {
      passed: Number(cargoLine[1]),
      failed: Number(cargoLine[2]),
      skipped: Number(cargoLine[3]),
    };
  }

  // 6. go test: "ok   pkg  0.012s" / "FAIL pkg 0.03s"
  const goOk = text.match(/^ok\s+\S+\s+(?:[\d.]+s|\(cached\))/gm);
  const goFail = text.match(/^FAIL\s+\S+(?:\s+[\d.]+s|\s+\[)/gm);
  if ((goOk && goOk.length > 0) || (goFail && goFail.length > 0)) {
    return {
      passed: goOk ? goOk.length : 0,
      failed: goFail ? goFail.length : 0,
      skipped: 0,
    };
  }

  return null;
}

