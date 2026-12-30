/**
 * Production-safe API URL helper.
 * - Same-origin deployments (AI Studio, Docker single-service, Vercel/Netlify /api/* rewrites):
 *   leave VITE_API_BASE_URL empty so requests stay relative to the current origin.
 * - Split cross-origin deployments:
 *   set VITE_API_BASE_URL="https://api.your-domain.com" at build time.
 */
const RAW_BASE = (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? '';
const API_BASE = RAW_BASE.trim().replace(/\/+$/, '');

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return API_BASE ? `${API_BASE}${normalized}` : normalized;
}
