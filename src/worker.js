// Cloudflare Worker：/rpc 代理 BSC 节点；其余不存在的请求回源到原站
const ORIGIN = 'https://apxchain.shop';
const RPC_ENDPOINTS = [
  'https://bsc-dataseed.bnbchain.org/',
  'https://bsc-rpc.publicnode.com',
  'https://bsc.blockrazor.xyz',
  'https://1rpc.io/bnb',
];
const RPC_HEADERS = {
  'content-type': 'application/json',
  'access-control-allow-origin': '*',
  'cache-control': 'no-store',
};

async function handleRpc(request) {
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'access-control-allow-origin': '*',
        'access-control-allow-methods': 'POST, OPTIONS',
        'access-control-allow-headers': 'content-type',
      },
    });
  }
  if (request.method !== 'POST') {
    return new Response('Method Not Allowed', { status: 405, headers: RPC_HEADERS });
  }
  const body = await request.arrayBuffer();
  for (const endpoint of RPC_ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
        signal: AbortSignal.timeout(8000),
      });
      if (res.ok) {
        return new Response(await res.text(), { status: 200, headers: RPC_HEADERS });
      }
    } catch (e) {
      // 尝试下一个节点
    }
  }
  return new Response(
    JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'All RPC endpoints failed' } }),
    { status: 502, headers: RPC_HEADERS }
  );
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/rpc') return handleRpc(request);
    const target = new URL(url.pathname + url.search, ORIGIN);

    const headers = new Headers(request.headers);
    // 去掉可能让源站返回 304 的条件缓存头
    headers.delete('if-none-match');
    headers.delete('if-modified-since');
    // Cloudflare 内部头不转发
    for (const key of [...headers.keys()]) {
      if (key.startsWith('cf-')) headers.delete(key);
    }

    const hasBody = !['GET', 'HEAD'].includes(request.method);
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
      redirect: 'manual',
    });

    const out = new Headers(upstream.headers);
    const location = out.get('location');
    if (location) out.set('location', location.replace(ORIGIN, url.origin));
    out.set('x-mirror', 'proxy');

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: out,
    });
  },
};
