import React from 'react';
import { router } from '@forge/bridge';
import { scoreToColor } from '../utils/scoreToColor';
import { colorForName, getInitials, resolveAvatarUrl } from '../utils/avatar';

const ISSUE_LABELS = {
  stale: 'Stale',
  orphan: 'Orphan',
  duplicateTitle: 'Duplicate',
  missingLabels: 'No labels',
  ownerDeactivated: 'Deactivated Owner',
  tooShort: 'Too short'
};

const ORPHAN_TOOLTIP =
  'Orphan: no internal links point to this page. It may still be accessed via bookmarks, search, or external links - not guaranteed to be genuinely orphaned.';

function IssueBadge({ type, page, onDismissClick }) {
  const label = ISSUE_LABELS[type] ?? type;

  const dismissBtn = onDismissClick && (
    <button
      onClick={(e) => {
        e.stopPropagation();
        onDismissClick(page, type);
      }}
      style={{
        marginLeft: 6,
        border: 'none',
        background: 'none',
        color: 'inherit',
        cursor: 'pointer',
        fontWeight: 'bold',
        padding: '0 2px',
        fontSize: 12,
        opacity: 0.7,
        lineHeight: 1
      }}
      title={`Dismiss ${label}`}
    >
      ×
    </button>
  );

  if (type === 'orphan') {
    return (
      <span title={ORPHAN_TOOLTIP} className="issue-badge-pill orphan help-cursor">
        {label}
        {dismissBtn}
      </span>
    );
  }
  return (
    <span className={`issue-badge-pill ${type}`}>
      {label}
      {dismissBtn}
    </span>
  );
}

function OwnerCell({ metadata, siteOrigin, onAssignClick, isSpaceAdmin }) {
  const name = metadata?.ownerDisplayName ?? metadata?.ownerAccountId;
  const avatarUrl = metadata ? resolveAvatarUrl(metadata.ownerAvatarUrl, siteOrigin) : null;
  const statusText = metadata?.ownerActive === false ? 'Account deactivated' : metadata?.ownerActive === true ? 'Active' : 'Unknown status';
  const isDeactivated = metadata?.ownerActive === false;

  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: 8 }}>
      {metadata?.ownerAccountId ? (
        <div className="owner-avatar-wrapper" title={`${name} - ${statusText}`} style={{ flex: 1, minWidth: 0 }}>
          {avatarUrl ? (
            <img src={avatarUrl} alt="" width={24} height={24} className="avatar-img" />
          ) : (
            <span
              className="avatar-fallback"
              style={{ background: colorForName(metadata.ownerAccountId) }}
            >
              {getInitials(name)}
            </span>
          )}
          <span className={`owner-name ${isDeactivated ? 'deactivated' : ''}`} style={{ maxWidth: 80, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {name}
          </span>
        </div>
      ) : (
        <span style={{ color: '#6B778C', flex: 1, fontSize: 13 }}>— Unassigned</span>
      )}
      {/* Chỉ Space Admin mới được phép gán/thay đổi owner trang */}
      {isSpaceAdmin && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onAssignClick();
          }}
          style={{
            border: 'none',
            background: 'none',
            color: '#0052CC',
            cursor: 'pointer',
            fontSize: 12,
            fontWeight: 600,
            padding: '4px 6px',
            borderRadius: 3,
            backgroundColor: '#F4F5F7'
          }}
          className="owner-change-btn"
        >
          {metadata?.ownerAccountId ? 'Change' : 'Assign'}
        </button>
      )}
    </div>
  );
}

export default function PageTable({ pages, selectedIds, onToggleSelect, siteOrigin, spaceKey, onVerifyClick, onDismissClick, onAssignOwnerClick, isSpaceAdmin }) {
  if (pages.length === 0) {
    return (
      <div className="table-card" style={{ padding: '24px 16px', textAlign: 'center' }}>
        <p style={{ color: '#6B778C', margin: 0, fontSize: 14 }}>No pages matched the filter or search keyword.</p>
      </div>
    );
  }

  const allSelected = pages.length > 0 && pages.every(p => selectedIds.has(p.pageId));
  const toggleAll = () => {
    if (allSelected) {
      // Unselect all pages currently shown in the table
      pages.forEach(p => {
        if (selectedIds.has(p.pageId)) {
          onToggleSelect(p.pageId);
        }
      });
    } else {
      // Select all pages currently shown in the table
      pages.forEach(p => {
        if (!selectedIds.has(p.pageId)) {
          onToggleSelect(p.pageId);
        }
      });
    }
  };

  return (
    <div className="table-card">
      <table className="app-table">
        <thead>
          <tr>
            <th className="td-checkbox">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={toggleAll}
                style={{ cursor: 'pointer' }}
              />
            </th>
            <th>Page</th>
            <th style={{ width: 80 }}>Score</th>
            <th>Issues</th>
            <th style={{ width: 220 }}>Owner</th>
            <th style={{ width: 100 }}>Actions</th>
          </tr>
        </thead>
        <tbody>
          {pages.map((page) => (
            <tr key={page.pageId}>
              <td className="td-checkbox">
                <input
                  type="checkbox"
                  checked={selectedIds.has(page.pageId)}
                  onChange={() => onToggleSelect(page.pageId)}
                  style={{ cursor: 'pointer' }}
                />
              </td>
              <td>
                {siteOrigin && spaceKey ? (
                  <button
                    onClick={() => router.open(`${siteOrigin}/wiki/spaces/${spaceKey}/pages/${page.pageId}`)}
                    className="page-link-btn"
                  >
                    {page.title}
                  </button>
                ) : (
                  page.title
                )}
              </td>
              <td>
                <span
                  className="table-score-badge"
                  style={{ background: scoreToColor(page.healthScore) }}
                >
                  {page.healthScore}
                </span>
              </td>
              <td>
                {page.issues.length > 0 ? (
                  <div className="badge-container">
                    {page.issues.map((issue) => (
                      <IssueBadge key={issue.type} type={issue.type} page={page} onDismissClick={onDismissClick} />
                    ))}
                  </div>
                ) : (
                  <span style={{ color: '#00875A', fontWeight: 600, fontSize: 12 }}>— Healthy</span>
                )}
              </td>
              <td>
                <OwnerCell metadata={page.metadata} siteOrigin={siteOrigin} onAssignClick={() => onAssignOwnerClick(page)} isSpaceAdmin={isSpaceAdmin} />
              </td>
              <td>
                {page.issues.some((i) => i.type === 'stale') ? (
                  <button
                    onClick={() => onVerifyClick(page)}
                    className="action-btn-verify"
                    style={{
                      padding: '4px 8px',
                      background: '#F4F5F7',
                      border: '1px solid #DFE1E6',
                      borderRadius: 3,
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                      color: '#172B4D'
                    }}
                  >
                    Verify
                  </button>
                ) : (
                  <span style={{ color: '#6B778C', fontSize: 12 }}>—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
