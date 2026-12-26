// Runs the built worker in plain Node (22.7 or newer), for its API alone, at http://HOST:PORT/status/<id>.
// Run self-host/build first.
import http from 'node:http';

import { getXAccount } from './x-account.mjs';

const host = process.env.HOST ?? '127.0.0.1';
const port = Number(process.env.PORT ?? 3230);
// The worker answers with its API only for a name in its API_HOST_LIST.
const apiHost = 'api.fxtwitter.com';
// X does not answer a request whose User-Agent says "node", which Node adds when there is none.
const userAgent =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';

const send = globalThis.fetch;

globalThis.fetch = (input, init) => {
  const request = new Request(input, init);

  if (!request.headers.has('user-agent')) request.headers.set('user-agent', userAgent);

  return send(request);
};

/** Where Workers keep X's guest token. The API also puts its answers here, with no lifetime, and those are not kept. */
const kept = new Map();
const keyOf = request => (typeof request === 'string' ? request : request.url);

globalThis.caches = {
  default: {
    match: async request => {
      const entry = kept.get(keyOf(request));

      return entry && entry.expiresAt > Date.now() ? entry.response.clone() : undefined;
    },
    put: async (request, response) => {
      const seconds = Number(
        /max-age=(\d+)/.exec(response.headers.get('cache-control') ?? '')?.[1] ?? 0
      );

      if (seconds) kept.set(keyOf(request), { response, expiresAt: Date.now() + seconds * 1000 });
    },
    delete: async request => kept.delete(keyOf(request))
  }
};

// The worker logs every step of every request.
console.log = () => undefined;

const { default: worker } = await import('../dist/worker.js');
const context = {
  waitUntil: promise => void Promise.resolve(promise).catch(error => console.error(error)),
  passThroughOnException: () => undefined
};

http
  .createServer(async (incoming, outgoing) => {
    try {
      const account = getXAccount();
      // X gives a visitor no translation, and takes two seconds to say so.
      const path = account ? incoming.url : incoming.url.replace(/^(\/status\/\d+)\/\w+$/, '$1');
      const request = new Request(`https://${apiHost}${path}`, {
        headers: { 'user-agent': incoming.headers['user-agent'] ?? '' }
      });
      Object.defineProperty(request, 'cf', { value: {} });
      const response = await worker.fetch(request, { TwitterProxy: account }, context);
      const body = Buffer.from(await response.arrayBuffer());

      outgoing.writeHead(response.status, {
        'content-type': response.headers.get('content-type') ?? 'text/plain'
      });
      outgoing.end(body);
    } catch (error) {
      console.error(error);
      outgoing.writeHead(500).end();
    }
  })
  .listen(port, host, () => console.info(`FxEmbed's API is at http://${host}:${port}`));
