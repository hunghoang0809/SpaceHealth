import React from 'react';

// Recipient hiển thị dạng chip thay vì list text thô + nút x cạnh nhau.
export default function EmailChip({ email, onRemove }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 6px 4px 10px',
        borderRadius: 14,
        background: '#EAECF0',
        fontSize: 13,
        color: '#172B4D'
      }}
    >
      {email}
      <button
        onClick={onRemove}
        aria-label={`Remove ${email}`}
        style={{
          border: 'none',
          background: 'transparent',
          borderRadius: '50%',
          width: 18,
          height: 18,
          lineHeight: '18px',
          textAlign: 'center',
          cursor: 'pointer',
          color: '#6B778C',
          padding: 0,
          fontSize: 14
        }}
      >
        ×
      </button>
    </span>
  );
}
