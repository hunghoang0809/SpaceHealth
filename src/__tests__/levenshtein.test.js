const { levenshteinSimilarity } = require('../resolvers/levenshtein');

describe('levenshteinSimilarity', () => {
  test('"Setup Guide v1" và "Setup Guide v2" -> similarity > 0.85 (T10.4.1)', () => {
    expect(levenshteinSimilarity('Setup Guide v1', 'Setup Guide v2')).toBeGreaterThan(0.85);
  });

  test('"API Docs" và "Meeting Notes" -> similarity < 0.85 (T10.4.1)', () => {
    expect(levenshteinSimilarity('API Docs', 'Meeting Notes')).toBeLessThan(0.85);
  });

  test('title giống hệt nhau -> similarity = 1', () => {
    expect(levenshteinSimilarity('Same Title', 'Same Title')).toBe(1);
  });

  test('1 chuỗi rỗng -> similarity = 0 (trừ khi cả 2 đều rỗng)', () => {
    expect(levenshteinSimilarity('Something', '')).toBe(0);
    expect(levenshteinSimilarity('', '')).toBe(1);
  });
});
