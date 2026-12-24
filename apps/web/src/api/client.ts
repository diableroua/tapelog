type Method = 'GET' | 'POST' | 'DELETE';

/** Calls the local service. Throws with its message when it refuses, or when the signal aborts the call. */
export async function request<T>(
	path: string,
	params: Record<string, number | string> = {},
	method: Method = 'GET',
	signal?: AbortSignal,
): Promise<T> {
	const query = new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)]));
	const response = await fetch(`/api/${path}?${query}`, { method, signal });
	if (response.ok) return (await response.json()) as T;
	// A refusal of the service has a message; without the service (a proxy answering) there is none.
	const body = (await response.json().catch(() => ({}))) as { error?: string };
	throw new Error(body.error ?? `no answer from the local service (${response.status})`);
}
