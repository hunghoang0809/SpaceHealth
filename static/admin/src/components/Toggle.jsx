import React from 'react';

// Toggle switch kiểu Atlaskit thay vì checkbox thô.
export default function Toggle({ checked, onChange, label }) {
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: 10, cursor: 'pointer', userSelect: 'none' }}>
      <span
        onClick={onChange}
        role="switch"
        aria-checked={checked}
        style={{
          width: 36,
          height: 20,
          borderRadius: 10,
          background: checked ? '#0052CC' : '#DFE1E6',
          position: 'relative',
          transition: 'background 0.15s ease',
          flexShrink: 0
        }}
      >
        <span
          style={{
            position: 'absolute',
            top: 2,
            left: checked ? 18 : 2,
            width: 16,
            height: 16,
            borderRadius: '50%',
            background: '#fff',
            boxShadow: '0 1px 2px rgba(9,30,66,0.25)',
            transition: 'left 0.15s ease'
          }}
        />
      </span>
      {label && <span style={{ fontSize: 14, color: '#172B4D' }}>{label}</span>}
    </label>
  );
}
