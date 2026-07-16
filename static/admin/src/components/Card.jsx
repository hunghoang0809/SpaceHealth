import React from 'react';

// Section card - viền mảnh + tiêu đề, dùng cho từng nhóm setting (Email Digest, Thresholds).
export default function Card({ title, description, children }) {
  return (
    <section
      style={{
        border: '1px solid #DFE1E6',
        borderRadius: 6,
        padding: 20,
        marginBottom: 16,
        background: '#fff'
      }}
    >
      <h2 style={{ fontSize: 14, fontWeight: 600, margin: 0, color: '#172B4D' }}>{title}</h2>
      {description && <p style={{ fontSize: 12, color: '#6B778C', margin: '4px 0 16px' }}>{description}</p>}
      {!description && <div style={{ marginBottom: 16 }} />}
      {children}
    </section>
  );
}
