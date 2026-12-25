/** Address of the local service, for this server only: the browser asks `/api/` of the page's own address. */
export const serviceUrl = () =>
  process.env.TAPELOG_SERVICE_URL ?? `http://127.0.0.1:${process.env.TAPELOG_PORT ?? 8377}`;
