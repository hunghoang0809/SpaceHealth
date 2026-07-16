// Helpers thuần function để xử lý Atlas Document Format (ADF) - tách riêng khỏi processBatch
// để test được không cần mock @forge/api (T5.5.1, T5.6.1).

// Đếm word count bằng cách gom toàn bộ text node rồi split theo whitespace.
export function countWords(adfDoc) {
  const text = collectText(adfDoc).join(' ').trim();
  if (!text) return 0;
  return text.split(/\s+/).length;
}

function collectText(node, acc = []) {
  if (!node || typeof node !== 'object') return acc;
  if (node.type === 'text' && typeof node.text === 'string') {
    acc.push(node.text);
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) collectText(child, acc);
  }
  return acc;
}

// Trích các internal Confluence link trong ADF: text mark type 'link', và node
// 'inlineCard'/'blockCard' (Smart Link). Trả về danh sách pageId duy nhất được trỏ tới.
// Confluence page URL luôn chứa '/pages/{id}' - tạm chấp nhận false positive với URL dạng
// khác (design Phụ lục B câu 3, T5.6.1).
export function extractLinkTargets(adfDoc) {
  const urls = collectUrls(adfDoc);
  const pageIds = new Set();
  for (const url of urls) {
    const match = /\/pages\/(\d+)/.exec(url);
    if (match) pageIds.add(match[1]);
  }
  return [...pageIds];
}

function collectUrls(node, acc = []) {
  if (!node || typeof node !== 'object') return acc;

  if ((node.type === 'inlineCard' || node.type === 'blockCard') && node.attrs?.url) {
    acc.push(node.attrs.url);
  }

  if (Array.isArray(node.marks)) {
    for (const mark of node.marks) {
      if (mark.type === 'link' && mark.attrs?.href) acc.push(mark.attrs.href);
    }
  }

  if (Array.isArray(node.content)) {
    for (const child of node.content) collectUrls(child, acc);
  }

  return acc;
}
