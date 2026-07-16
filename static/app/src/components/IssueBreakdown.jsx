import React from 'react';

const ISSUE_LABELS = [
  { type: 'stale', label: 'Stale Pages' },
  { type: 'orphan', label: 'Orphan Pages' },
  { type: 'duplicateTitle', label: 'Duplicate Titles' },
  { type: 'missingLabels', label: 'No Labels' },
  { type: 'ownerDeactivated', label: 'No Owner' },
  { type: 'tooShort', label: 'Too Short' }
];

const ORPHAN_TOOLTIP =
  'No internal links point to these pages. They may still be accessed via bookmarks, search, or external links - not guaranteed to be genuinely orphaned.';

export default function IssueBreakdown({ issueBreakdown, activeFilter, onFilterChange }) {
  return (
    <div>
      <div className="breakdown-section-title">Scan Results by Category</div>
      <div className="breakdown-grid">
        {ISSUE_LABELS.map(({ type, label }) => {
          const count = issueBreakdown?.[type] ?? 0;
          const isActive = activeFilter === type;

          return (
            <button
              key={type}
              title={type === 'orphan' ? ORPHAN_TOOLTIP : undefined}
              onClick={() => onFilterChange(isActive ? 'all' : type)}
              className={`breakdown-btn ${type} ${isActive ? 'active' : ''} ${type === 'orphan' ? 'help-cursor' : ''}`}
            >
              <div className="breakdown-count">{count}</div>
              <div className="breakdown-label">{label}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
