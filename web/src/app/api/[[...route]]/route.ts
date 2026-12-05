import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type ExpressHandler = (req: IncomingMessage, res: ServerResponse) => void;
let cachedApp: ExpressHandler | null = null;

async function getExpressApp(): Promise<ExpressHandler> {
  if (cachedApp) return cachedApp;
  const candidates = [
    path.resolve(process.cwd(), '../api/_dist/app.js'),
    path.resolve(process.cwd(), 'api/_dist/app.js'),
  ];
  for (const cand of candidates) {
    try {
      const mod = (await import(/* webpackIgnore: true */ pathToFileURL(cand).href)) as { app: ExpressHandler };
      cachedApp = mod.app;
      return cachedApp;
    } catch {}
  }
  throw new Error('Could not locate compiled api/dist/app.js');
}

async function handle(request: Request): Promise<Response> {
  const expressApp = await getExpressApp();
  const url = new URL(request.url);
  const fullPath = `${url.pathname}${url.search}`;

  const bodyBytes =
    request.method === 'GET' || request.method === 'HEAD'
      ? undefined
      : Buffer.from(await request.arrayBuffer());

  return new Promise<Response>((resolve, reject) => {
    const sock = new Socket();
    const req = new IncomingMessage(sock);
    req.method = request.method;
    req.url = fullPath;
    request.headers.forEach((value, key) => {
      req.headers[key.toLowerCase()] = value;
    });

    if (bodyBytes && bodyBytes.length > 0) {
      req.push(bodyBytes);
    }
    req.push(null);

    const res = new ServerResponse(req);
    const chunks: Buffer[] = [];
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    res.write = ((chunk: unknown, ...rest: unknown[]) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      return (origWrite as (...a: unknown[]) => boolean)(chunk, ...rest);
    }) as typeof res.write;

    res.end = ((chunk?: unknown, ...rest: unknown[]) => {
      if (chunk && typeof chunk !== 'function') {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
      }
      const outHeaders = new Headers();
      for (const [k, v] of Object.entries(res.getHeaders())) {
        if (v === undefined) continue;
        if (Array.isArray(v)) v.forEach((item) => outHeaders.append(k, String(item)));
        else outHeaders.set(k, String(v));
      }
      const status = res.statusCode || 200;
      const body = status === 204 || status === 304 ? null : Buffer.concat(chunks);
      resolve(
        new Response(body, {
          status,
          statusText: res.statusMessage || '',
          headers: outHeaders,
        })
      );
      return (origEnd as (...a: unknown[]) => ServerResponse)(chunk, ...rest);
    }) as typeof res.end;

    res.on('error', reject);
    expressApp(req, res);
  });
}

export const GET = handle;
export const POST = handle;
export const PATCH = handle;
export const PUT = handle;
export const DELETE = handle;
export const OPTIONS = handle;
