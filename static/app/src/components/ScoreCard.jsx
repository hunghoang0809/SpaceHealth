import React from 'react';
import { scoreToColor, formatRelativeTime } from '../utils/scoreToColor';

// Space Health Score lớn + delta badge (xanh nếu +, đỏ nếu -) + "Scanned X ago" + SVG Gauge.
export default function ScoreCard({ spaceHealthScore, scoreDelta, scannedAt }) {
  const score = spaceHealthScore ?? 0;
  const color = scoreToColor(score);

  // Circumference for radius=36 is 2 * PI * 36 = 226.195
  const circumference = 226.195;
  const strokeDashoffset = circumference - (score / 100) * circumference;

  return (
    <div className="dash-card score-card-wrapper">
      <div className="score-info">
        <span className="score-label">Space Health Score</span>
        <div className="score-display">
          <span className="score-number" style={{ color }}>
            {spaceHealthScore ?? '—'}
          </span>
          {scoreDelta != null && (
            <span className={`score-trend-badge ${scoreDelta >= 0 ? 'trend-up' : 'trend-down'}`}>
              {scoreDelta >= 0 ? '▲' : '▼'} {Math.abs(scoreDelta)} vs last week
            </span>
          )}
        </div>
        <div className="score-meta">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 4 }}>
            <circle cx="12" cy="12" r="10"></circle>
            <polyline points="12 6 12 12 16 14"></polyline>
          </svg>
          Scanned {formatRelativeTime(scannedAt)}
        </div>
      </div>

      {spaceHealthScore != null && (
        <div className="score-gauge-container">
          <svg className="gauge-svg" width="90" height="90">
            <circle className="gauge-bg" cx="45" cy="45" r="36" />
            <circle
              className="gauge-fill"
              cx="45"
              cy="45"
              r="36"
              stroke={color}
              strokeDasharray={circumference}
              strokeDashoffset={strokeDashoffset}
            />
          </svg>
          <span className="gauge-text" style={{ color }}>{score}%</span>
        </div>
      )}
    </div>
  );
}
