type Method = 'GET' | 'POST' | 'DELETE';

/** Calls the local service. Throws with its message when it refuses. */
export async function request<T>(
	path: string,
	params: Record<string, number | string> = {},
	method: Method = 'GET',
): Promise<T> {
	const query = new URLSearchParams(Object.entries(params).map(([key, value]) => [key, String(value)]));
	const response = await fetch(`/api/${path}?${query}`, { method });
	const body = (await response.json()) as T & { error?: string };
	if (!response.ok) throw new Error(body.error ?? String(response.status));
	return body;
}
