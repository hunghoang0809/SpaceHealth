import React, { useEffect, useRef, useState } from 'react';
import { invoke } from '@forge/bridge';
import { colorForName, getInitials, resolveAvatarUrl } from '../utils/avatar';

const DEBOUNCE_MS = 250;

export default function MentionTextArea({ value, onChange, placeholder, siteOrigin }) {
  const [showDropdown, setShowDropdown] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [mentionStartIndex, setMentionStartIndex] = useState(-1);
  const [mentions, setMentions] = useState([]); // array of { displayName, accountId }
  const debounceRef = useRef(null);
  const textareaRef = useRef(null);

  // Tìm kiếm users khi query mention thay đổi
  useEffect(() => {
    clearTimeout(debounceRef.current);
    if (!showDropdown || searchQuery.length < 1) {
      setUsers([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    debounceRef.current = setTimeout(async () => {
      try {
        const { users: fetchedUsers } = await invoke('searchUsers', { query: searchQuery });
        setUsers(fetchedUsers || []);
      } catch (err) {
        console.error('Lỗi search user cho mention:', err);
      } finally {
        setLoading(false);
      }
    }, DEBOUNCE_MS);

    return () => clearTimeout(debounceRef.current);
  }, [searchQuery, showDropdown]);

  // Phân tích văn bản khi gõ để phát hiện ký tự `@`
  const handleTextChange = (e) => {
    const text = e.target.value;
    const selectionStart = e.target.selectionStart;
    onChange(text);

    // Tìm kiếm ký tự '@' gần nhất trước con trỏ
    const textBeforeCursor = text.slice(0, selectionStart);
    const lastAtIndex = textBeforeCursor.lastIndexOf('@');

    if (lastAtIndex !== -1) {
      // Đảm bảo dấu @ ở đầu dòng hoặc sau dấu cách
      const charBeforeAt = lastAtIndex > 0 ? textBeforeCursor[lastAtIndex - 1] : ' ';
      if (/\s/.test(charBeforeAt)) {
        const query = textBeforeCursor.slice(lastAtIndex + 1);
        // Không chứa dấu cách (mention query thường viết liền không dấu cách cho đến khi chọn)
        if (!/\s/.test(query)) {
          setMentionStartIndex(lastAtIndex);
          setSearchQuery(query);
          setShowDropdown(true);
          return;
        }
      }
    }
    setShowDropdown(false);
  };

  // Chọn user từ dropdown
  const handleSelectUser = (user) => {
    if (mentionStartIndex === -1 || !textareaRef.current) return;

    const text = value;
    const beforeMention = text.slice(0, mentionStartIndex);
    const afterMention = text.slice(textareaRef.current.selectionStart);
    
    // Tạo text mới với dạng: @[Display Name](accountId)
    // Cú pháp đặc biệt này giúp backend parse dễ dàng thành thẻ ac:link mention của Confluence
    const mentionText = `@[${user.displayName}](${user.accountId}) `;
    const newText = beforeMention + mentionText + afterMention;

    onChange(newText);
    setShowDropdown(false);

    // Focus lại vào textarea và đặt con trỏ sau text mention
    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        const cursorPosition = mentionStartIndex + mentionText.length;
        textareaRef.current.setSelectionRange(cursorPosition, cursorPosition);
      }
    }, 10);
  };

  return (
    <div style={{ position: 'relative', width: '100%' }}>
      <textarea
        ref={textareaRef}
        placeholder={placeholder}
        value={value}
        onChange={handleTextChange}
        rows={3}
        style={{
          width: '100%',
          padding: '8px 10px',
          border: '1px solid #DFE1E6',
          borderRadius: 4,
          fontSize: 13,
          boxSizing: 'border-box',
          fontFamily: 'inherit',
          resize: 'vertical',
          outline: 'none'
        }}
      />
      {showDropdown && (
        <div
          style={{
            position: 'absolute',
            bottom: '100%',
            left: 0,
            right: 0,
            zIndex: 1010,
            background: '#fff',
            border: '1px solid #DFE1E6',
            borderRadius: 8,
            marginBottom: 4,
            maxHeight: 180,
            overflowY: 'auto',
            boxShadow: '0 10px 15px -3px rgba(9, 30, 66, 0.15)'
          }}
        >
          {loading && <div style={{ padding: '8px 12px', fontSize: 12, color: '#6B778C' }}>Searching users...</div>}
          {!loading && users.length === 0 && <div style={{ padding: '8px 12px', fontSize: 12, color: '#6B778C' }}>No users found.</div>}
          {!loading &&
            users.map((user) => {
              const avatarUrl = resolveAvatarUrl(user.avatarUrl, siteOrigin);
              return (
                <div
                  key={user.accountId}
                  onClick={() => handleSelectUser(user)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    padding: '8px 12px',
                    cursor: 'pointer',
                    fontSize: 13,
                    borderBottom: '1px solid #F4F5F7'
                  }}
                  onMouseDown={(e) => e.preventDefault()}
                  className="mention-picker-item"
                >
                  {avatarUrl ? (
                    <img src={avatarUrl} alt="" width={18} height={18} style={{ borderRadius: '50%' }} />
                  ) : (
                    <span
                      style={{
                        width: 18,
                        height: 18,
                        borderRadius: '50%',
                        background: colorForName(user.accountId),
                        color: '#fff',
                        fontSize: 8,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center'
                      }}
                    >
                      {getInitials(user.displayName)}
                    </span>
                  )}
                  <span style={{ fontWeight: 500, color: '#172B4D' }}>{user.displayName}</span>
                </div>
              );
            })}
        </div>
      )}
    </div>
  );
}
