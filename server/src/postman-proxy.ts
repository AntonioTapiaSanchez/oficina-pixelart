import { lookup } from "dns/promises";

const PRIVATE_RANGES = [
  /^127\./,
  /^10\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^192\.168\./,
  /^169\.254\./,
  /^0\./,
  /^::1$/,
  /^fc00:/,
  /^fe80:/,
];

export function isPrivateIP(ip: string): boolean {
  return PRIVATE_RANGES.some((r) => r.test(ip));
}

export interface ProxyRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: string | null;
  timeout: number;
  allowPrivateIPs: boolean;
}

export interface ProxyResponse {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
  duration: number;
  size: number;
}

export async function executeRequest(req: ProxyRequest): Promise<ProxyResponse> {
  if (!req.allowPrivateIPs) {
    const url = new URL(req.url);
    const hostname = url.hostname;
    if (isPrivateIP(hostname)) {
      throw new Error(`Blocked request to private/internal IP: ${hostname}`);
    }
    try {
      const { address } = await lookup(hostname);
      if (isPrivateIP(address)) {
        throw new Error(`Blocked request to private/internal IP: ${hostname} resolved to ${address}`);
      }
    } catch (err: any) {
      if (err.message.includes("private")) throw err;
    }
  }

  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), req.timeout || 30000);

  try {
    const response = await fetch(req.url, {
      method: req.method,
      headers: req.headers,
      body: req.body,
      signal: controller.signal,
      redirect: "manual",
    });

    const body = await response.text();
    const duration = Date.now() - start;

    const headers: Record<string, string> = {};
    response.headers.forEach((v, k) => { headers[k] = v; });

    return {
      status: response.status,
      statusText: response.statusText,
      headers,
      body: body.length > 1_048_576 ? body.slice(0, 1_048_576) + "\n[Truncated — response exceeds 1MB]" : body,
      duration,
      size: body.length,
    };
  } finally {
    clearTimeout(timer);
  }
}
