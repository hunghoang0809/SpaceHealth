// Palette giống Avatar component của Atlassian Design System (màu đậm, nền cho initials).
const PALETTE = ['#0052CC', '#00875A', '#DE350B', '#6554C0', '#00A3BF', '#FF991F', '#403294', '#008DA6'];

function hashString(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

// Chọn 1 màu cố định (deterministic) theo tên/id - cùng 1 người luôn ra cùng 1 màu.
export function colorForName(seed) {
  return PALETTE[hashString(seed) % PALETTE.length];
}

// "Atlassian Admin" -> "AA", "hunghm" -> "HU", accountId dài -> 2 ký tự đầu.
export function getInitials(name) {
  if (!name) return '?';
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return (parts[0][0] + parts[1][0]).toUpperCase();
  }
  return name.slice(0, 2).toUpperCase();
}

// profilePicture.path từ Confluence API (cả /wiki/rest/api/user lẫn /wiki/rest/api/search/user)
// thường là đường dẫn tương đối (vd '/wiki/aa-avatar/...') - cần ghép với origin của site mới
// load được ảnh, vì Custom UI chạy trong iframe ở domain khác hoàn toàn với Confluence.
export function resolveAvatarUrl(avatarUrl, siteOrigin) {
  if (!avatarUrl) return null;
  if (/^https?:\/\//.test(avatarUrl)) return avatarUrl;
  if (!siteOrigin) return null;
  return `${siteOrigin}${avatarUrl}`;
}
