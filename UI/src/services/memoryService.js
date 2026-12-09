import { authedJsonHeaders } from './authToken';

const API = import.meta.env.VITE_API_BASE || 'http://localhost:8000';

async function request(path = '', data, signal) {
  const response = await fetch(`${API}/api/memory${path}`, {
    method: data ? 'POST' : 'GET',
    headers: await authedJsonHeaders(),
    body: data ? JSON.stringify(data) : undefined,
    signal,
    cache: 'no-store',
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    if (body.detail === 'memory_content_ineligible') {
      throw new Error('This text can’t be saved. Choose a short excerpt without sensitive or third-party details.');
    }
    throw new Error('Memory is unavailable right now. Try again.');
  }
  return response.json();
}

export const loadMemoryFeatures = signal => request('/features', undefined, signal);
export const loadChatMemory = id => request(`/chat/${id}`);
export const changeMemory = (action, data = {}) => request('', { action, ...data });

export async function loadMemories(signal) {
  const data = await request('', undefined, signal);
  let cursor = data.next;
  while (cursor) {
    const page = await request(`?after=${encodeURIComponent(cursor)}`, undefined, signal);
    data.items.push(...page.items);
    cursor = page.next;
  }
  return data;
}
