type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

/**
 * Calls the local service, with `body` sent as JSON; `keepalive` lets the call outlive the page. Throws with its
 * message when it refuses, or when the signal aborts the call.
 */
export async function request<T>(
  path: string,
  params: Record<string, number | string> = {},
  method: Method = 'GET',
  signal?: AbortSignal,
  { body, keepalive }: { body?: unknown; keepalive?: boolean } = {},
): Promise<T> {
  const query = new URLSearchParams(
    Object.entries(params).map(([key, value]) => [key, String(value)]),
  );
  const sent =
    body === undefined
      ? {}
      : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } };
  const response = await fetch(`/api/${path}?${query}`, { method, signal, keepalive, ...sent });
  if (response.ok) return (await response.json()) as T;
  // A refusal of the service has a message; without the service (a proxy answering) there is none.
  const refusal = (await response.json().catch(() => ({}))) as { error?: string };
  throw new Error(refusal.error ?? `no answer from the local service (${response.status})`);
}
