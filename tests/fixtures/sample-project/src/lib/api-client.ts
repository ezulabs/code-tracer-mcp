export async function apiGet(url: string): Promise<unknown> {
  const response = await fetch(url);
  return response.json();
}

export async function apiPost(url: string, body: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return response.json();
}
