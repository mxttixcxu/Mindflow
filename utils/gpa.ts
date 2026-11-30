import { Test } from '../types';

export interface WeightedGPAResult {
  average30: number;
  base110: number;
  weightedSum: number;
  totalCfu: number;
  gradedCount: number;
  cumLaudeCount: number;
  highGradesCount: number;
  gradedTests: Test[];
}

/**
 * Single authoritative Italian-university Weighted GPA calculator shared across
 * StudyContext, Stats Graduation Simulator, and AI Grade Prediction.
 * - Excludes AI simulations (`type === 'simulation'`).
 * - Respects `cfu === 0` (Idoneità / Pass-Fail): never coerces 0 CFU to 6 CFU!
 * - Normalizes custom `maxScore` scales to `/30`, treating `30L` (`cumLaude`) consistently as `30` for official `/110` base.
 */
export function computeWeightedGPA(tests: Test[]): WeightedGPAResult {
  const gradedTests = tests.filter(
    (item) =>
      item.type !== 'simulation' &&
      ((item.grade !== undefined && item.grade !== null && !Number.isNaN(Number(item.grade)) && Number(item.grade) > 0) ||
        Boolean(item.cumLaude))
  );

  let weightedSum = 0;
  let totalCfu = 0;
  let cumLaudeCount = 0;
  let highGradesCount = 0;

  for (const item of gradedTests) {
    const max = Number(item.maxScore) && Number(item.maxScore) > 0 ? Number(item.maxScore) : 30;
    const rawVal = item.cumLaude ? max : Number(item.grade);
    const normalized30 = Math.min(30, Math.max(0, (rawVal / max) * 30));

    if (item.cumLaude) cumLaudeCount++;
    if (normalized30 >= 25) highGradesCount++;

    // Preserve explicit 0 CFU (Idoneità / Pass-Fail) — only default to 6 when cfu is undefined/null/NaN
    const parsedCfu =
      item.cfu !== undefined && item.cfu !== null && !Number.isNaN(Number(item.cfu))
        ? Math.max(0, Number(item.cfu))
        : 6;

    if (parsedCfu > 0) {
      weightedSum += normalized30 * parsedCfu;
      totalCfu += parsedCfu;
    }
  }

  const average30 = totalCfu > 0 ? weightedSum / totalCfu : 0;
  const base110 = average30 > 0 ? (average30 * 110) / 30 : 0;

  return {
    average30,
    base110,
    weightedSum,
    totalCfu,
    gradedCount: gradedTests.length,
    cumLaudeCount,
    highGradesCount,
    gradedTests,
  };
}
