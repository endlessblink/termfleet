import { request } from 'node:http';

export function call(directory, token, method, path, body) {
  return new Promise((resolve, reject) => {
    const req = request({ socketPath: `${directory}/core.sock`, path, method,
      headers: { authorization: `Bearer ${token}`, 'x-core-protocol': '1', 'content-type': 'application/json' } }, response => {
      let data = '';
      response.setEncoding('utf8');
      response.on('data', part => { data += part; });
      response.on('end', () => {
        try { resolve({ status: response.statusCode, body: JSON.parse(data) }); } catch (error) { reject(error); }
      });
    });
    req.setTimeout(2000, () => req.destroy(new Error('core request timed out; outcome uncertain, retain id')));
    req.on('error', reject);
    req.end(body ? JSON.stringify(body) : undefined);
  });
}
