// Dùng chung giữa processBatch (tính score lần đầu) và completeScan (tính lại sau khi
// recompute orphan với link graph đầy đủ) - tránh 2 nơi định nghĩa lệch nhau (design mục 4.3).
export const SCORE_DEDUCTION = {
  stale: 20,
  orphan: 15,
  duplicateTitle: 10,
  missingLabels: 5,
  tooShort: 5
};

export function calculateScore(issues, ignoreLabelDeduction = false) {
  const score = issues.reduce((acc, issue) => {
    if (issue.type === 'missingLabels' && ignoreLabelDeduction) return acc;
    return acc - (SCORE_DEDUCTION[issue.type] ?? 0);
  }, 100);
  return Math.max(0, score);
}
