import React from 'react';

function sumValues(obj) {
  return Object.values(obj ?? {}).reduce((acc, n) => acc + n, 0);
}

// "Pages scanned | Pages w/issues | Fixed this week" (design mục 4.2 layout).
// "Fixed this week" = tổng resolvedIssues từ delta - null ở scan đầu tiên.
export default function StatsRow({ pages, delta }) {
  const pagesWithIssues = pages.filter((p) => p.issues.length > 0).length;
  const fixedThisWeek = delta ? sumValues(delta.resolvedIssues) : null;

  return (
    <>
      <div className="dash-card">
        <div className="stat-card-content">
          <div className="stat-icon-wrapper blue">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
              <polyline points="14 2 14 8 20 8"></polyline>
              <line x1="16" y1="13" x2="8" y2="13"></line>
              <line x1="16" y1="17" x2="8" y2="17"></line>
              <polyline points="10 9 9 9 8 9"></polyline>
            </svg>
          </div>
          <div className="stat-details">
            <span className="stat-value">{pages.length}</span>
            <span className="stat-label">Pages scanned</span>
          </div>
        </div>
      </div>

      <div className="dash-card">
        <div className="stat-card-content">
          <div className={`stat-icon-wrapper ${pagesWithIssues > 0 ? 'danger' : 'green'}`}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path>
              <line x1="12" y1="9" x2="12" y2="13"></line>
              <line x1="12" y1="17" x2="12.01" y2="17"></line>
            </svg>
          </div>
          <div className="stat-details">
            <span className="stat-value">{pagesWithIssues}</span>
            <span className="stat-label">Pages w/ issues</span>
          </div>
        </div>
      </div>

      <div className="dash-card">
        <div className="stat-card-content">
          <div className="stat-icon-wrapper green">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
              <polyline points="22 4 12 14.01 9 11.01"></polyline>
            </svg>
          </div>
          <div className="stat-details">
            <span className="stat-value">{fixedThisWeek ?? '—'}</span>
            <span className="stat-label">Fixed this week</span>
          </div>
        </div>
      </div>
    </>
  );
}
