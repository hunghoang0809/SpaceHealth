const { computeDelta } = require('../resolvers/delta');

function page(pageId, issueTypes, overrides = {}) {
  return { pageId, title: `Page ${pageId}`, healthScore: 100, issueTypes, ...overrides };
}

describe('computeDelta', () => {
  test('page mới bị stale (trước OK, nay có issue) -> newIssues.stale = 1', () => {
    const current = [page('1', ['stale'])];
    const prev = {}; // scan trước page 1 không có issue gì (không xuất hiện trong snapshot)

    const result = computeDelta(current, prev);

    expect(result.newIssues.stale).toBe(1);
    expect(result.resolvedIssues.stale).toBeUndefined();
  });

  test('page stale scan 1, fixed scan 2 -> resolvedIssues.stale = 1', () => {
    const current = [page('1', [])]; // hết issue
    const prev = { 1: { types: ['stale'], weeksUnresolved: { stale: 1 } } };

    const result = computeDelta(current, prev);

    expect(result.resolvedIssues.stale).toBe(1);
    expect(result.newIssues.stale).toBeUndefined();
    expect(result.nextPageIssues['1']).toBeUndefined(); // hết issue -> không còn trong snapshot mới
  });

  test('page stale 3 scan liên tiếp -> persistentPages có weeksUnresolved = 3', () => {
    // Scan 1: chưa có history -> weeksUnresolved.stale = 1
    let result = computeDelta([page('1', ['stale'])], {});
    expect(result.nextPageIssues['1'].weeksUnresolved.stale).toBe(1);

    // Scan 2: vẫn stale -> weeksUnresolved.stale = 2 -> đủ ngưỡng persistent (>=2)
    result = computeDelta([page('1', ['stale'])], result.nextPageIssues);
    expect(result.nextPageIssues['1'].weeksUnresolved.stale).toBe(2);
    expect(result.persistentPages.find((p) => p.pageId === '1').weeksUnresolved).toBe(2);

    // Scan 3: vẫn stale -> weeksUnresolved.stale = 3
    result = computeDelta([page('1', ['stale'])], result.nextPageIssues);
    expect(result.persistentPages.find((p) => p.pageId === '1').weeksUnresolved).toBe(3);
  });

  test('page mất khỏi space (archived/xoá) nhưng trước có issue -> vẫn tính resolvedIssues', () => {
    const current = []; // page 1 không còn active
    const prev = { 1: { types: ['orphan'], weeksUnresolved: { orphan: 1 } } };

    const result = computeDelta(current, prev);

    expect(result.resolvedIssues.orphan).toBe(1);
  });

  test('persistentPages chỉ lấy tối đa 5 page, sắp xếp weeksUnresolved giảm dần', () => {
    const prev = {};
    for (let i = 1; i <= 7; i++) {
      prev[String(i)] = { types: ['stale'], weeksUnresolved: { stale: i } }; // page i đã unresolved i tuần
    }
    const current = Object.keys(prev).map((id) => page(id, ['stale']));

    const result = computeDelta(current, prev);

    expect(result.persistentPages).toHaveLength(5);
    expect(result.persistentPages[0].weeksUnresolved).toBe(8); // page 7 (7+1) đứng đầu
    expect(result.persistentPages.map((p) => p.weeksUnresolved)).toEqual([8, 7, 6, 5, 4]);
  });

  test('issue vẫn còn nhưng không phải mới/không phải resolved -> không tính vào newIssues/resolvedIssues', () => {
    const current = [page('1', ['stale'])];
    const prev = { 1: { types: ['stale'], weeksUnresolved: { stale: 1 } } };

    const result = computeDelta(current, prev);

    expect(result.newIssues).toEqual({});
    expect(result.resolvedIssues).toEqual({});
  });
});
