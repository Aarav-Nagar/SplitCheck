// Serves docs/ on this computer only. npm start
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname, join, normalize, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('./docs/', import.meta.url));
const port = Number(process.env.PORT ?? 4197);
const types = {'.html':'text/html; charset=utf-8', '.js':'text/javascript', '.css':'text/css',
  '.woff2':'font/woff2', '.png':'image/png', '.txt':'text/plain; charset=utf-8'};
createServer(async (request, response) => {
  try {
    const path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    const file = normalize(join(root, path.endsWith('/') ? path + 'index.html' : path));
    if (!file.startsWith(root.endsWith(sep) ? root : root + sep)) throw Error('outside docs');
    const body = await readFile(file);
    response.writeHead(200, {'content-type': types[extname(file)] ?? 'application/octet-stream'}).end(body);
  } catch { response.writeHead(404).end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port + '/'));
