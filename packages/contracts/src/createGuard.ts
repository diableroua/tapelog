/** What the guard reads of a request: header names in lower case. */
interface Asked {
  method?: string | undefined;
  headers: Record<string, string | string[] | undefined>;
}

/**
 * Lets in only our own pages, for a server on this computer at `port`. Host protects from DNS rebinding, Origin from
 * requests by other sites. Changes need an Origin, reading works without it. The interface and the service both ask it.
 */
export function createGuard(port: number, extraOrigins: string[] = []) {
  const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
  const origins = [...hosts.map((host) => `http://${host}`), ...extraOrigins];
  return ({ method, headers }: Asked): boolean => {
    const { host, origin } = headers;
    // Images and scripts on other sites send no Origin. Following a link to the terminal is fine.
    if (headers['sec-fetch-site'] === 'cross-site' && headers['sec-fetch-mode'] !== 'navigate')
      return false;
    return (
      hosts.some((own) => own === host) &&
      (origin === undefined ? method === 'GET' : origins.some((own) => own === origin))
    );
  };
}
