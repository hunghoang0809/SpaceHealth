import React from 'react';

const FILTERS = [
  { key: 'all', label: 'All Pages' },
  { key: 'stale', label: 'Stale' },
  { key: 'orphan', label: 'Orphan' },
  { key: 'duplicateTitle', label: 'Duplicate' },
  { key: 'missingLabels', label: 'No labels' },
  { key: 'ownerDeactivated', label: 'No owner' },
  { key: 'tooShort', label: 'Too short' }
];

export default function FilterBar({
  activeFilter,
  onFilterChange,
  onScanNow,
  scanDisabled,
  searchQuery,
  onSearchChange
}) {
  return (
    <div className="filter-row">
      <div className="filter-group">
        {FILTERS.map(({ key, label }) => (
          <button
            key={key}
            onClick={() => onFilterChange(key)}
            className={`filter-tab ${activeFilter === key ? 'active' : ''}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div className="search-input-wrapper">
          <svg
            className="search-icon"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <circle cx="11" cy="11" r="8"></circle>
            <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
          </svg>
          <input
            type="text"
            placeholder="Search by title..."
            value={searchQuery ?? ''}
            onChange={(e) => onSearchChange(e.target.value)}
            className="search-input"
          />
        </div>

        <button
          onClick={onScanNow}
          disabled={scanDisabled}
          className="btn-scan"
        >
          {scanDisabled ? (
            <>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" style={{ animation: 'spin 1s infinite linear' }}>
                <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
              </svg>
              Scanning…
            </>
          ) : (
            <>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21.5 2v6h-6M21.34 15.57a10 10 0 1 1-.57-8.38l5.67-5.67" />
              </svg>
              Scan now
            </>
          )}
        </button>
      </div>

      <style jsx="true">{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  );
}
