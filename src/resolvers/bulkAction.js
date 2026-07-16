import api, { route } from '@forge/api';
import { kvs } from '@forge/kvs';
import { checkUserPermission, isSpaceAdmin } from './permissions';
import { getSpaceConfig } from './spaceConfig';

// Dùng api.asApp() cho GET để lấy nội dung trang — asApp() không bị giới hạn bởi
// OAuth consent flow của từng user như asUser(). Authorization đã được verify
// upstream bằng isSpaceAdmin() trước khi resolver này được gọi.
async function getCurrentPage(pageId) {
  // Phải lấy cả body (storage representation) vì PUT /wiki/api/v2/pages/{id} là
  // full-replace — thiếu body sẽ bị Confluence reject với 401/400.
  const res = await api.asApp().requestConfluence(
    route`/wiki/api/v2/pages/${pageId}?body-format=storage`,
    { headers: { Accept: 'application/json' } }
  );
  if (!res.ok) throw new Error(`fetch page ${pageId} failed: ${res.status}`);
  const json = await res.json();
  return {
    title: json.title,
    status: json.status,
    versionNumber: json.version.number,
    // body.storage.value là nội dung XHTML hiện tại của trang
    bodyValue: json.body?.storage?.value ?? ''
  };
}

// Dùng asApp() thay vì asUser() cho PUT vì:
// 1. asUser() yêu cầu user phải đã OAuth-consent riêng cho write scope — không phải lúc nào cũng có.
// 2. Authorization đã được kiểm tra bằng isSpaceAdmin() trước khi gọi hàm này.
// 3. Space Admin permission đã được confirm — asApp() an toàn theo AGENTS.md khi có auth check upstream.
async function putPage(pageId, body) {
  const res = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${pageId}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) {
    const text = await res.text();
    let cleanMessage = `Update page ${pageId} failed (${res.status})`;
    try {
      const parsed = JSON.parse(text);
      if (parsed.errors && parsed.errors.length > 0) {
        cleanMessage = parsed.errors[0].title || parsed.errors[0].message || text;
      } else if (parsed.message) {
        cleanMessage = parsed.message;
      }
    } catch (e) {
      if (text) {
        cleanMessage = text;
      }
    }
    throw new Error(cleanMessage);
  }
}

async function archivePage(pageId) {
  // title + body + version.number hiện tại + 1 bắt buộc phải gửi lại, thiếu -> 401/409
  // (design mục 4.8 API 5).
  const { title, bodyValue, versionNumber } = await getCurrentPage(pageId);
  await putPage(pageId, {
    id: pageId,
    status: 'archived',
    title,
    body: { representation: 'storage', value: bodyValue },
    version: { number: versionNumber + 1 }
  });
}

function parseMentionsToStorageFormat(text) {
  // Tìm kiếm syntax @[Display Name](accountId) và thay thế bằng thẻ mention của Confluence
  const regex = /@\[([^\]]+)\]\(([^)]+)\)/g;
  return text.replace(regex, (match, displayName, accountId) => {
    return `<ac:link><ri:user account-id="${accountId}" /></ac:link>`;
  });
}

async function postFooterComment(pageId, commentText) {
  const formattedText = parseMentionsToStorageFormat(commentText);
  const res = await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${pageId}/footer-comments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify({
      body: {
        representation: 'storage',
        value: `<p>${formattedText}</p>`
      }
    })
  });
  if (!res.ok) {
    console.error(`Failed to post footer comment on page ${pageId}: ${res.status} ${await res.text()}`);
  }
}

async function reassignOwner(pageId, newOwnerAccountId, comment) {
  const { title, status, bodyValue, versionNumber } = await getCurrentPage(pageId);
  // ownerId là field hợp lệ theo Confluence REST API v2 schema để thay đổi chủ sở hữu trang.
  // Body (nội dung trang) phải được gửi kèm vì đây là full-replace endpoint.
  await putPage(pageId, {
    id: pageId,
    status,
    title,
    ownerId: newOwnerAccountId,
    body: { representation: 'storage', value: bodyValue },
    version: { number: versionNumber + 1 }
  });

  const auditMessage = `[SpaceHealth] Chủ sở hữu trang được thay đổi. Lý do: ${comment}`;
  await postFooterComment(pageId, auditMessage);
}

function pageHealthKey(siteId, spaceId, pageId) {
  return `PageHealth:${siteId}_${spaceId}_${pageId}`;
}

// Đồng bộ nhẹ vào PageHealth trong KVS để dashboard không hiển thị sai ngay lập tức, trước
// khi lần scan tiếp theo cập nhật đầy đủ lại.
async function syncPageHealthAfterArchive(siteId, spaceId, pageId) {
  const existing = await kvs.get(pageHealthKey(siteId, spaceId, pageId));
  if (existing) await kvs.set(pageHealthKey(siteId, spaceId, pageId), { ...existing, status: 'archived' });
}

async function syncPageHealthAfterReassign(siteId, spaceId, pageId, newOwnerAccountId) {
  const existing = await kvs.get(pageHealthKey(siteId, spaceId, pageId));
  if (existing) {
    await kvs.set(pageHealthKey(siteId, spaceId, pageId), {
      ...existing,
      metadata: {
        ...existing.metadata,
        ownerAccountId: newOwnerAccountId,
        // Chưa biết active/displayName/avatar của owner mới - để trống, lần scan tiếp theo
        // (S4.2 isOwnerActive) sẽ điền lại đầy đủ.
        ownerDisplayName: null,
        ownerAvatarUrl: null,
        ownerActive: null
      }
    });
  }
}

// Resolver bulkAction({ action, spaceId, pageIds, newOwnerAccountId }) - archive hoặc
// reassign owner hàng loạt, trả về { success: [pageId], failed: [{ pageId, error }] }
// (design mục 4.8 API 5/6, T13.1.1-T13.3.1, T14.1.1-T14.3.1).
export async function handler(req) {
  const { action, spaceId, pageIds, newOwnerAccountId, comment } = req.payload || {};
  const siteId = req.context?.cloudId;

  if (!action || !spaceId || !Array.isArray(pageIds) || pageIds.length === 0) {
    throw new Error('bulkAction: thiếu action/spaceId/pageIds trong payload');
  }
  if (action === 'assignOwner') {
    if (!newOwnerAccountId) {
      throw new Error('bulkAction: thiếu newOwnerAccountId cho action assignOwner');
    }
    if (!comment) {
      throw new Error('Cần nhập lý do reassign owner');
    }
  }
  if (!siteId) throw new Error('bulkAction: thiếu cloudId trong context');

  const spaceConfig = await getSpaceConfig(siteId, spaceId);

  // Archive và assignOwner đều gọi Confluence REST API với api.asUser() và yêu cầu
  // người thực hiện phải có Edit permission trên trang Confluence. Area Owner không nhất
  // thiết có quyền này → chỉ Space Admin mới được phép thực thi 2 action này.
  if (action === 'archive' || action === 'assignOwner') {
    const adminCheck = await isSpaceAdmin(req.context?.accountId, siteId, spaceId);
    if (!adminCheck) {
      throw new Error('Chỉ Space Admin mới được phép thực hiện Archive hoặc Assign Owner');
    }
  }

  const success = [];
  const failed = [];

  for (const pageId of pageIds) {
    try {
      const pageHealth = await kvs.get(pageHealthKey(siteId, spaceId, pageId));
      const isAuthorized = await checkUserPermission(
        req.context?.accountId,
        siteId,
        spaceId,
        pageHealth,
        spaceConfig
      );
      if (!isAuthorized) {
        throw new Error('Chỉ Space Admin hoặc Area Owner mới được thực hiện hành động này trên trang này');
      }

      if (action === 'archive') {
        await archivePage(pageId);
        await syncPageHealthAfterArchive(siteId, spaceId, pageId);
      } else if (action === 'assignOwner') {
        await reassignOwner(pageId, newOwnerAccountId, comment);
        await syncPageHealthAfterReassign(siteId, spaceId, pageId, newOwnerAccountId);
      } else {
        throw new Error(`action không hỗ trợ: ${action}`);
      }
      success.push(pageId);
    } catch (err) {
      failed.push({ pageId, error: err.message });
    }
  }

  return { success, failed };
}
