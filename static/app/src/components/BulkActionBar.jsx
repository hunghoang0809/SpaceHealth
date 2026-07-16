import React, { useState } from 'react';

export default function BulkActionBar({ selectedCount, onArchive, busy, isSpaceAdmin }) {
  const [confirmingArchive, setConfirmingArchive] = useState(false);

  // Archive là action Confluence-level (cần Edit permission) → chỉ Space Admin mới được phép.
  // Nếu không phải Space Admin thì không hiển thị bulk bar gì cả.
  if (selectedCount === 0 || !isSpaceAdmin) return null;

  return (
    <div className="bulk-bar">
      <div className="bulk-title-area">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <line x1="16" y1="13" x2="8" y2="13"></line>
          <line x1="16" y1="17" x2="8" y2="17"></line>
          <polyline points="10 9 9 9 8 9"></polyline>
        </svg>
        <span>Bulk Actions</span>
        <span className="bulk-count-badge">{selectedCount} selected</span>
      </div>

      <div className="bulk-actions-wrapper">
        {!confirmingArchive && (
          <button
            disabled={busy}
            onClick={() => setConfirmingArchive(true)}
            className="btn-danger"
          >
            Archive Pages
          </button>
        )}

        {confirmingArchive && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ fontSize: 13, color: '#bf2600', fontWeight: 600 }}>
              Archive {selectedCount} pages? They will be hidden from search.
            </span>
            <button
              disabled={busy}
              onClick={() => {
                onArchive();
                setConfirmingArchive(false);
              }}
              className="btn-danger"
            >
              Confirm
            </button>
            <button
              disabled={busy}
              onClick={() => setConfirmingArchive(false)}
              className="btn-secondary"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
