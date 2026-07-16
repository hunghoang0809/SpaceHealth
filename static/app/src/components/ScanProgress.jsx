import React from 'react';

// Progress bar khi ScanJob.status === 'running'. Hiện "Scanning batch X/Y" khi biết
// currentBatchIndex/totalBatches; nếu không có scanId thì hiện trạng thái indeterminate.
export default function ScanProgress({ running, currentBatchIndex, totalBatches }) {
  if (!running) return null;

  const knowsProgress = totalBatches != null && currentBatchIndex != null;
  const percent = knowsProgress && totalBatches > 0 ? Math.min(100, Math.round((currentBatchIndex / totalBatches) * 100)) : undefined;

  return (
    <div className="scan-progress-container">
      <div className="scan-progress-header">
        <div className="scan-progress-title">
          <span className="scan-pulse" />
          <span>{knowsProgress ? 'Scanning Space Contents...' : 'Initializing Scan...'}</span>
        </div>
        {percent != null && (
          <span className="scan-progress-percent">{percent}%</span>
        )}
      </div>
      <div className="scan-bar-bg">
        <div
          className={percent != null ? 'scan-bar-fill' : 'scan-bar-fill scan-bar-indeterminate'}
          style={percent != null ? { width: `${percent}%` } : undefined}
        />
      </div>
      <div className="scan-progress-sub">
        {knowsProgress
          ? `Batch ${currentBatchIndex} of ${totalBatches} processed. This may take a moment depending on the size of the space.`
          : 'Connecting to Confluence API and building batch scan job...'}
      </div>
    </div>
  );
}
