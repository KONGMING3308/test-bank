export class ApiError extends Error {
  constructor(message, code, status) {
    super(message);
    this.name = 'ApiError';
    this.code = code || 'REQUEST_FAILED';
    this.status = status || 0;
  }
}

export async function api(path, { method = 'GET', body, token, signal } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'same-origin',
      signal,
    });
  } catch {
    throw new ApiError('无法连接服务，请检查网络后重试', 'NETWORK_ERROR', 0);
  }
  let data = null;
  const text = await res.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    throw new ApiError(data?.message || `请求失败（${res.status}）`, data?.code, res.status);
  }
  return data;
}

/** 下载需要管理员会话的文件；401 时抛出 ADMIN_UNAUTHORIZED，交由页面提示重新登录。 */
export async function apiDownload(path, fallbackName = 'test-bank-export') {
  let res;
  try {
    res = await fetch(path, { credentials: 'same-origin', headers: { Accept: 'application/octet-stream, application/json' } });
  } catch {
    throw new ApiError('无法连接服务，请检查网络后重试', 'NETWORK_ERROR', 0);
  }
  if (!res.ok) {
    let data = null;
    try { data = JSON.parse(await res.text()); } catch { /* 非 JSON 错误体 */ }
    throw new ApiError(data?.message || `下载失败（${res.status}）`, data?.code, res.status);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const matched = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
  const filename = matched ? decodeURIComponent(matched[1]) : fallbackName;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
