import React, { useEffect, useRef, useState } from 'react';
import { invoke } from '@forge/bridge';
import { colorForName, getInitials, resolveAvatarUrl } from '../utils/avatar';

const DEBOUNCE_MS = 300;

export default function UserPicker({ onSelect, disabled, siteOrigin }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState(null);
  const debounceRef = useRef(null);
  const containerRef = useRef(null);

  useEffect(() => {
    clearTimeout(debounceRef.current);
    if (query.trim().length < 2) {
      setResults([]);
      setLoading(false);
      return undefined;
    }
    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      const { users } = await invoke('searchUsers', { query: query.trim() });
      setResults(users);
      setLoading(false);
      setOpen(true);
    }, DEBOUNCE_MS);
    return () => clearTimeout(debounceRef.current);
  }, [query]);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handlePick = (user) => {
    setSelected(user);
    setQuery(user.displayName);
    setOpen(false);
    onSelect(user.accountId);
  };

  const handleQueryChange = (e) => {
    setQuery(e.target.value);
    setSelected(null);
    onSelect(null);
  };

  return (
    <div ref={containerRef} style={{ position: 'relative', width: 220 }}>
      <input
        type="text"
        placeholder="Search by name..."
        value={query}
        onChange={handleQueryChange}
        onFocus={() => results.length > 0 && setOpen(true)}
        disabled={disabled}
        style={{
          width: '100%',
          padding: '8px 12px',
          border: selected ? '2px solid #00875A' : '1px solid #DFE1E6',
          borderRadius: 6,
          fontSize: 13,
          boxSizing: 'border-box',
          outline: 'none',
          transition: 'all 0.15s ease'
        }}
      />
      {open && (
        <div
          className="user-picker-results"
          style={{
            position: 'absolute',
            top: '100%',
            left: 0,
            right: 0,
            zIndex: 10,
            background: '#fff',
            border: '1px solid #DFE1E6',
            borderRadius: 8,
            marginTop: 4,
            maxHeight: 220,
            overflowY: 'auto',
            boxShadow: '0 10px 15px -3px rgba(9, 30, 66, 0.08)'
          }}
        >
          {loading && <div style={{ padding: 10, fontSize: 12, color: '#6B778C' }}>Searching...</div>}
          {!loading && results.length === 0 && <div style={{ padding: 10, fontSize: 12, color: '#6B778C' }}>No users found.</div>}
          {!loading &&
            results.map((user) => {
              const avatarUrl = resolveAvatarUrl(user.avatarUrl, siteOrigin);
              return (
                <div
                  key={user.accountId}
                  onClick={() => handlePick(user)}
                  className="user-picker-item"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 12px',
                    cursor: 'pointer',
                    fontSize: 13
                  }}
                  onMouseDown={(e) => e.preventDefault()}
                >
                  {avatarUrl ? (
                    <img src={avatarUrl} alt="" width={20} height={20} style={{ borderRadius: '50%' }} />
                  ) : (
                    <span
                      style={{
                        width: 20,
                        height: 20,
                        borderRadius: '50%',
                        background: colorForName(user.accountId),
                        color: '#fff',
                        fontSize: 9,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0
                      }}
                    >
                      {getInitials(user.displayName)}
                    </span>
                  )}
                  <span>{user.displayName}</span>
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
}
