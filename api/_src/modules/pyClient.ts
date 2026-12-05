import { env } from '../config/env.js';

export async function callPyMedia<TReq, TRes>(
  path: string,
  payload: TReq,
  fallback: () => TRes,
  requestId?: string
): Promise<TRes> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2200);
    const res = await fetch(`${env.pyMediaUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Service-Token': env.serviceToken,
        ...(requestId ? { 'X-Request-Id': requestId } : {}),
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return fallback();
    return (await res.json()) as TRes;
  } catch {
    return fallback();
  }
}
