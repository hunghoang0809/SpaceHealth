import React, { useCallback, useEffect, useRef, useState } from 'react';
import { invoke, view } from '@forge/bridge';
import ScoreCard from './components/ScoreCard';
import IssueBreakdown from './components/IssueBreakdown';
import FilterBar from './components/FilterBar';
import PageTable from './components/PageTable';
import ScanProgress from './components/ScanProgress';
import BulkActionBar from './components/BulkActionBar';
import StatsRow from './components/StatsRow';
import UserPicker from './components/UserPicker';
import MentionTextArea from './components/MentionTextArea';

const POLL_INTERVAL_MS = 5000;
const POST_SCAN_REFRESH_DELAY_MS = 1500; // kvs.query eventually consistent - đợi trước khi refetch

const ISSUE_LABELS = {
  stale: 'Stale',
  orphan: 'Orphan',
  duplicateTitle: 'Duplicate',
  missingLabels: 'No labels',
  ownerDeactivated: 'Deactivated Owner',
  tooShort: 'Too short'
};

function App() {
  const [spaceId, setSpaceId] = useState(null);
  const [spaceKey, setSpaceKey] = useState(null); // text key như "DEV", "PROJ" - dùng để build URL trang
  const [siteOrigin, setSiteOrigin] = useState(null);
  const [dashboard, setDashboard] = useState(null);
  const [filter, setFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [scanProgress, setScanProgress] = useState({ currentBatchIndex: null, totalBatches: null });
  const [bulkActionBusy, setBulkActionBusy] = useState(false);
  const [bulkActionResult, setBulkActionResult] = useState(null);
  const [assigningPage, setAssigningPage] = useState(null);
  const [newOwnerId, setNewOwnerId] = useState(null);
  const [reassignReason, setReassignReason] = useState('');
  const [verifyingPage, setVerifyingPage] = useState(null);
  const [dismissingIssue, setDismissingIssue] = useState(null);
  const pollTimerRef = useRef(null);

  const fetchDashboard = useCallback(async () => {
    if (!spaceId) return;
    const data = await invoke('getDashboardData', { spaceId });
    setDashboard(data);
    return data;
  }, [spaceId]);

  useEffect(() => {
    view.getContext().then((ctx) => {
      setSpaceId(ctx.extension?.space?.id);
      setSpaceKey(ctx.extension?.space?.key ?? null);
      try {
        setSiteOrigin(new URL(ctx.extension?.location).origin);
      } catch (e) {
        setSiteOrigin(null);
      }
    });
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  // Poll getScanStatus mỗi 5s khi có scan đang chạy
  useEffect(() => {
    clearTimeout(pollTimerRef.current);
    if (!dashboard || dashboard.scanStatus !== 'running') return undefined;

    const poll = async () => {
      if (dashboard.scanId) {
        const status = await invoke('getScanStatus', { spaceId, scanId: dashboard.scanId });
        setScanProgress({ currentBatchIndex: status.currentBatchIndex ?? null, totalBatches: status.totalBatches ?? null });

        if (status.status === 'success' || status.status === 'failed') {
          setTimeout(async () => {
            const fresh = await fetchDashboard();
            setScanProgress({ currentBatchIndex: null, totalBatches: null });
            void fresh;
          }, POST_SCAN_REFRESH_DELAY_MS);
          return;
        }
      } else {
        await fetchDashboard();
      }
      pollTimerRef.current = setTimeout(poll, POLL_INTERVAL_MS);
    };

    pollTimerRef.current = setTimeout(poll, POLL_INTERVAL_MS);
    return () => clearTimeout(pollTimerRef.current);
  }, [dashboard?.scanStatus, dashboard?.scanId, spaceId]);

  const handleScanNow = async () => {
    const result = await invoke('triggerScan', { spaceId });
    setDashboard((prev) => ({ ...prev, scanStatus: 'running', scanId: result.scanId }));
    setScanProgress({ currentBatchIndex: 0, totalBatches: result.totalBatches ?? null });
  };

  const toggleSelect = (pageId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(pageId)) next.delete(pageId);
      else next.add(pageId);
      return next;
    });
  };

  const runBulkAction = async (action, extra = {}) => {
    setBulkActionBusy(true);
    setBulkActionResult(null);
    try {
      const pageIds = [...selectedIds];
      const result = await invoke('bulkAction', { action, spaceId, pageIds, ...extra });
      setBulkActionResult(result);
      setSelectedIds(new Set());
      await fetchDashboard();
    } finally {
      setBulkActionBusy(false);
    }
  };

  const handleArchive = () => runBulkAction('archive');
  
  const handleConfirmAssign = async () => {
    if (!assigningPage || !newOwnerId || !reassignReason.trim()) return;
    setBulkActionBusy(true);
    try {
      const result = await invoke('bulkAction', {
        action: 'assignOwner',
        spaceId,
        pageIds: [assigningPage.pageId],
        newOwnerAccountId: newOwnerId,
        comment: reassignReason.trim()
      });
      setBulkActionResult(result);
      setAssigningPage(null);
      setNewOwnerId(null);
      setReassignReason('');
      await fetchDashboard();
    } finally {
      setBulkActionBusy(false);
    }
  };

  const handleVerifyPage = async (pageId) => {
    try {
      const updatedPage = await invoke('verifyPage', { spaceId, pageId });
      setDashboard((prev) => {
        if (!prev) return prev;
        const newPages = prev.pages.map((p) => (p.pageId === pageId ? updatedPage : p));
        const activePages = newPages.filter((p) => p.status === 'active');
        const avgScore = activePages.length > 0
          ? Math.round(activePages.reduce((acc, p) => acc + p.healthScore, 0) / activePages.length)
          : 0;
        return {
          ...prev,
          pages: newPages,
          spaceHealthScore: avgScore
        };
      });
    } catch (err) {
      console.error('Failed to verify page:', err);
    }
  };

  const handleDismissIssue = async (pageId, issueType) => {
    try {
      const updatedPage = await invoke('dismissIssue', { spaceId, pageId, issueType });
      setDashboard((prev) => {
        if (!prev) return prev;
        const newPages = prev.pages.map((p) => (p.pageId === pageId ? updatedPage : p));
        const activePages = newPages.filter((p) => p.status === 'active');
        const avgScore = activePages.length > 0
          ? Math.round(activePages.reduce((acc, p) => acc + p.healthScore, 0) / activePages.length)
          : 0;
        return {
          ...prev,
          pages: newPages,
          spaceHealthScore: avgScore
        };
      });
    } catch (err) {
      console.error('Failed to dismiss issue:', err);
    }
  };

  if (!dashboard) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '80vh', fontFamily: 'sans-serif' }}>
        <div style={{
          border: '4px solid #f1f5f9',
          borderTop: '4px solid #0052cc',
          borderRadius: '50%',
          width: '36px',
          height: '36px',
          animation: 'spin 1s infinite linear',
          marginBottom: '16px'
        }} />
        <div style={{ color: '#475569', fontSize: '13px', fontWeight: 600 }}>Loading SpaceHealth Dashboard...</div>
        <style>{`
          @keyframes spin {
            0% { transform: rotate(0deg); }
            100% { transform: rotate(360deg); }
          }
        `}</style>
      </div>
    );
  }

  // Lọc theo cả issue category và query tìm kiếm tiêu đề
  const filteredPages = dashboard.pages.filter((p) => {
    const matchesFilter = filter === 'all' || p.issues.some((i) => i.type === filter);
    const matchesSearch = !searchQuery || p.title.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesFilter && matchesSearch;
  });

  return (
    <div className="dashboard-container">
      <div className="dashboard-header">
        <div className="dashboard-title-wrapper">
          <h1>SpaceHealth Dashboard</h1>
          <p className="dashboard-subtitle">Monitor page hygiene, fix stale contents, and assign page owners.</p>
        </div>
      </div>

      <div className="summary-grid">
        <ScoreCard spaceHealthScore={dashboard.spaceHealthScore} scoreDelta={dashboard.scoreDelta} scannedAt={dashboard.scannedAt} />
        <StatsRow pages={dashboard.pages} delta={dashboard.delta} />
      </div>

      <ScanProgress
        running={dashboard.scanStatus === 'running'}
        currentBatchIndex={scanProgress.currentBatchIndex}
        totalBatches={scanProgress.totalBatches}
      />

      <IssueBreakdown issueBreakdown={dashboard.issueBreakdown} activeFilter={filter} onFilterChange={setFilter} />

      <FilterBar
        activeFilter={filter}
        onFilterChange={setFilter}
        onScanNow={handleScanNow}
        scanDisabled={dashboard.scanStatus === 'running'}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
      />

      <BulkActionBar
        selectedCount={selectedIds.size}
        onArchive={handleArchive}
        busy={bulkActionBusy}
        isSpaceAdmin={dashboard.userRole === 'spaceAdmin'}
      />

      {bulkActionResult && (
        <div className={`bulk-result-notification ${bulkActionResult.failed.length > 0 ? 'error' : 'success'}`}>
          {bulkActionResult.failed.length > 0 ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"></polygon>
              <line x1="12" y1="8" x2="12" y2="12"></line>
              <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path>
              <polyline points="22 4 12 14.01 9 11.01"></polyline>
            </svg>
          )}
          <span>
            {bulkActionResult.success.length} pages updated successfully
            {bulkActionResult.failed.length > 0 && `, ${bulkActionResult.failed.length} failed: ${bulkActionResult.failed.map((f) => f.error).join('; ')}`}
          </span>
        </div>
      )}

      <PageTable pages={filteredPages} selectedIds={selectedIds} onToggleSelect={toggleSelect} siteOrigin={siteOrigin} spaceKey={spaceKey} onVerifyClick={(page) => setVerifyingPage(page)} onDismissClick={(page, type) => setDismissingIssue({ page, issueType: type })} onAssignOwnerClick={(page) => setAssigningPage(page)} isSpaceAdmin={dashboard.userRole === 'spaceAdmin'} />

      <p className="footer-text">Showing {filteredPages.length} of {dashboard.pages.length} pages</p>

      {assigningPage && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(9, 30, 66, 0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
        }}>
          <div style={{
            backgroundColor: '#fff',
            borderRadius: 8,
            boxShadow: '0 20px 25px -5px rgba(9, 30, 66, 0.15), 0 10px 10px -5px rgba(9, 30, 66, 0.04)',
            width: 440,
            padding: 24,
            boxSizing: 'border-box'
          }}>
            <h3 style={{ margin: '0 0 8px 0', fontSize: 18, fontWeight: 600, color: '#172B4D' }}>
              Assign Owner
            </h3>
            <p style={{ margin: '0 0 20px 0', fontSize: 13, color: '#6B778C' }}>
              Gán Owner mới và nhập lý do thay đổi cho trang: <strong style={{ color: '#172B4D' }}>{assigningPage.title}</strong>
            </p>

            <div style={{ marginBottom: 16 }}>
              <label style={{ fontSize: 12, fontWeight: 600, color: '#42526E', display: 'block', marginBottom: 6 }}>
                New Owner
              </label>
              <UserPicker onSelect={setNewOwnerId} siteOrigin={siteOrigin} />
            </div>

            <div style={{ marginBottom: 24 }}>
              <label style={{ fontSize: 12, fontWeight: 600, color: '#42526E', display: 'block', marginBottom: 6 }}>
                Comment
              </label>
              <MentionTextArea
                placeholder="Nhập comment (sử dụng @ để tag)..."
                value={reassignReason}
                onChange={setReassignReason}
                siteOrigin={siteOrigin}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
              <button
                onClick={() => {
                  setAssigningPage(null);
                  setNewOwnerId(null);
                  setReassignReason('');
                }}
                className="btn-secondary"
                style={{
                  padding: '8px 16px',
                  background: '#F4F5F7',
                  border: 'none',
                  borderRadius: 4,
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer',
                  color: '#172B4D'
                }}
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmAssign}
                disabled={!newOwnerId || !reassignReason.trim()}
                style={{
                  padding: '8px 16px',
                  background: (!newOwnerId || !reassignReason.trim()) ? '#A5C2F4' : '#0052CC',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 4,
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: (!newOwnerId || !reassignReason.trim()) ? 'default' : 'pointer'
                }}
              >
                Assign
              </button>
            </div>
          </div>
        </div>
      )}
      {verifyingPage && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(9, 30, 66, 0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
        }}>
          <div style={{
            backgroundColor: '#fff',
            borderRadius: 8,
            boxShadow: '0 20px 25px -5px rgba(9, 30, 66, 0.15), 0 10px 10px -5px rgba(9, 30, 66, 0.04)',
            width: 400,
            padding: 24,
            boxSizing: 'border-box',
            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
          }}>
            <h3 style={{ margin: '0 0 8px 0', fontSize: 18, fontWeight: 600, color: '#172B4D' }}>
              Verify Page
            </h3>
            <p style={{ margin: '0 0 24px 0', fontSize: 14, color: '#475569', lineHeight: 1.5 }}>
              Xác nhận trang <strong style={{ color: '#172B4D' }}>{verifyingPage.title}</strong> vẫn cập nhật?<br/>
              <span style={{ fontSize: 12, color: '#6B778C', marginTop: 8, display: 'block' }}>
                Hành động này sẽ cập nhật ngày xác nhận về hôm nay, giúp ẩn cảnh báo Stale và tính lại điểm số.
              </span>
            </p>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
              <button
                onClick={() => setVerifyingPage(null)}
                className="btn-secondary"
                style={{
                  padding: '8px 16px',
                  background: '#F4F5F7',
                  border: 'none',
                  borderRadius: 4,
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer',
                  color: '#172B4D'
                }}
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  const pageId = verifyingPage.pageId;
                  setVerifyingPage(null);
                  await handleVerifyPage(pageId);
                }}
                style={{
                  padding: '8px 16px',
                  background: '#0052CC',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 4,
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Confirm
              </button>
            </div>
          </div>
        </div>
      )}

      {dismissingIssue && (
        <div style={{
          position: 'fixed',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: 'rgba(9, 30, 66, 0.5)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          zIndex: 1000,
        }}>
          <div style={{
            backgroundColor: '#fff',
            borderRadius: 8,
            boxShadow: '0 20px 25px -5px rgba(9, 30, 66, 0.15), 0 10px 10px -5px rgba(9, 30, 66, 0.04)',
            width: 400,
            padding: 24,
            boxSizing: 'border-box',
            fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif'
          }}>
            <h3 style={{ margin: '0 0 8px 0', fontSize: 18, fontWeight: 600, color: '#172B4D' }}>
              Dismiss Issue
            </h3>
            <p style={{ margin: '0 0 24px 0', fontSize: 14, color: '#475569', lineHeight: 1.5 }}>
              Bạn có chắc chắn muốn bỏ qua lỗi <strong style={{ color: '#DE350B' }}>{ISSUE_LABELS[dismissingIssue.issueType] || dismissingIssue.issueType}</strong> trên trang <strong style={{ color: '#172B4D' }}>{dismissingIssue.page.title}</strong>?<br/>
              <span style={{ fontSize: 12, color: '#6B778C', marginTop: 8, display: 'block' }}>
                Lỗi này sẽ được đánh dấu bỏ qua và không bị trừ điểm Health Score nữa.
              </span>
            </p>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
              <button
                onClick={() => setDismissingIssue(null)}
                className="btn-secondary"
                style={{
                  padding: '8px 16px',
                  background: '#F4F5F7',
                  border: 'none',
                  borderRadius: 4,
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer',
                  color: '#172B4D'
                }}
              >
                Cancel
              </button>
              <button
                onClick={async () => {
                  const { page, issueType } = dismissingIssue;
                  setDismissingIssue(null);
                  await handleDismissIssue(page.pageId, issueType);
                }}
                style={{
                  padding: '8px 16px',
                  background: '#DE350B',
                  color: '#fff',
                  border: 'none',
                  borderRadius: 4,
                  fontSize: 14,
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                Dismiss
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
