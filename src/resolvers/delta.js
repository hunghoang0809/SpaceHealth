const PERSISTENT_THRESHOLD_WEEKS = 2;
const MAX_PERSISTENT_PAGES = 5;

// So sánh issues của scan hiện tại với snapshot lưu trong ScanHistory scan trước để tính
// newIssues/resolvedIssues/persistentPages (design mục 4.4 Entity 4, T18.2.1-T18.4.1).
//
// currentPages: [{ pageId, title, healthScore, issueTypes: [type, ...] }]
// prevPageIssues: { [pageId]: { types: [type, ...], weeksUnresolved: { [type]: n } } }
//   - snapshot lấy từ ScanHistory.pageIssues của lần scan trước, chỉ chứa page có >=1 issue
export function computeDelta(currentPages, prevPageIssues) {
  const newIssues = {};
  const resolvedIssues = {};
  const nextPageIssues = {};
  const persistentCandidates = [];
  const currentPageIds = new Set(currentPages.map((p) => p.pageId));

  for (const page of currentPages) {
    const prev = prevPageIssues[page.pageId];
    const prevTypes = new Set(prev?.types ?? []);
    const currentTypes = page.issueTypes;
    const weeksUnresolved = {};

    for (const type of currentTypes) {
      if (!prevTypes.has(type)) {
        newIssues[type] = (newIssues[type] ?? 0) + 1;
      }
      // Issue vẫn còn ở scan này -> +1 tuần liên tiếp chưa xử lý (reset về 1 nếu mới phát sinh).
      weeksUnresolved[type] = (prev?.weeksUnresolved?.[type] ?? 0) + 1;
    }

    for (const type of prevTypes) {
      if (!currentTypes.includes(type)) {
        resolvedIssues[type] = (resolvedIssues[type] ?? 0) + 1;
      }
    }

    if (currentTypes.length > 0) {
      nextPageIssues[page.pageId] = { types: currentTypes, weeksUnresolved };
      const maxWeeks = Math.max(...currentTypes.map((t) => weeksUnresolved[t]));
      if (maxWeeks >= PERSISTENT_THRESHOLD_WEEKS) {
        persistentCandidates.push({
          pageId: page.pageId,
          title: page.title,
          healthScore: page.healthScore,
          issues: currentTypes,
          weeksUnresolved: maxWeeks
        });
      }
    }
  }

  // Page có issue trước đây nhưng giờ không còn active/tồn tại nữa -> coi như đã resolved hết.
  for (const [pageId, prev] of Object.entries(prevPageIssues)) {
    if (!currentPageIds.has(pageId)) {
      for (const type of prev.types) {
        resolvedIssues[type] = (resolvedIssues[type] ?? 0) + 1;
      }
    }
  }

  persistentCandidates.sort((a, b) => b.weeksUnresolved - a.weeksUnresolved);

  return {
    newIssues,
    resolvedIssues,
    persistentPages: persistentCandidates.slice(0, MAX_PERSISTENT_PAGES),
    nextPageIssues
  };
}
