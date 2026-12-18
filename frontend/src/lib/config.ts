/** HTTP API origin. Empty means same host as the page (Vite proxies /api and /sites in development). */
export const API_BASE: string = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, "") ?? "";
