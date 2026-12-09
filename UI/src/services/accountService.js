import { getAuthTokenForUser } from './authToken';

const API_BASE = import.meta.env.VITE_API_BASE || 'http://localhost:8000';
const EXPORT_FOOTER = ',"complete":true}\n';

export class AccountActionError extends Error {
  constructor(code, retryAfter = 0) {
    super(code);
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

export async function accountRequest(path, { body, method = 'GET', signal, token, userId } = {}) {
  const bearer = token || await getAuthTokenForUser(userId);
  if (!bearer) throw new AccountActionError('session_invalid');
  let response;
  try {
    response = await fetch(`${API_BASE}/api/account${path}`, {
      method,
      signal,
      cache: 'no-store',
      headers: { Authorization: `Bearer ${bearer}`, ...(body && { 'Content-Type': 'application/json' }) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new AccountActionError(method === 'DELETE' ? 'request_unconfirmed' : 'export_failed');
  }
  if (response.ok) return response;
  const error = await response.json().catch(() => ({}));
  if (response.status === 429) {
    const seconds = Number(response.headers.get('Retry-After'));
    throw new AccountActionError('rate_limited', Number.isFinite(seconds) ? seconds : 0);
  }
  const fallback = response.status === 401 ? 'session_invalid' : 'request_failed';
  throw new AccountActionError(typeof error.detail === 'string' ? error.detail : fallback);
}

export function saveDataFile(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadAccountData(userId, signal) {
  const response = await accountRequest('/export', { signal, userId });
  const blob = await response.blob();
  const footer = await blob.slice(-EXPORT_FOOTER.length).text();
  if (signal.aborted) return;
  if (footer !== EXPORT_FOOTER) throw new AccountActionError('export_failed');
  const filename = response.headers.get('Content-Disposition')?.match(/filename="(sjsu-student-support-data-\d{4}-\d{2}-\d{2}\.json)"/)?.[1];
  saveDataFile(blob, filename || 'sjsu-student-support-data.json');
}
