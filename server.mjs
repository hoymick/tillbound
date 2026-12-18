import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const files = new Map([
  ['/', ['index.html', 'text/html']],
  ['/testnet.html', ['testnet.html', 'text/html']],
  ['/testnet', ['testnet.html', 'text/html']],
  ['/testnet-client.js', ['testnet-client.js', 'text/javascript']],
  ['/style.css', ['style.css', 'text/css']],
  ['/app.mjs', ['app.mjs', 'text/javascript']],
  ['/job.mjs', ['job.mjs', 'text/javascript']],
  ['/testnet-evidence.json', ['testnet-evidence.json', 'application/json']],
]);

const port = Number(process.env.PORT ?? 4173);
createServer(async (request, response) => {
  const file = files.get(request.url);
  if (!file || request.method !== 'GET') {
    response.writeHead(404).end();
    return;
  }

  try {
    const data = await readFile(new URL('./dist/' + file[0], import.meta.url));
    response.writeHead(200, {
      'content-type': file[1] + '; charset=utf-8',
      'x-content-type-options': 'nosniff',
    }).end(data);
  } catch (error) {
    response.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
  }
}).listen(port, '127.0.0.1', () => console.log('Tillbound demo: http://127.0.0.1:' + port));
