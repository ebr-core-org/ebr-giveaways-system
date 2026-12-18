import request from 'supertest';
import app from '../../src/app';
import { authCookie, type TestUser } from './factories';

// Requests to the API signed in as `user`:  const res = await as(admin).post('/api/releases', body);
// section: the X-Section header, the section the manager has picked in the sidebar.
export function as(user: TestUser, section?: string) {
  const send = (method: 'get' | 'post' | 'patch' | 'delete', path: string, body?: string | object) => {
    let req = request(app)[method](path).set('Cookie', authCookie(user));
    if (section) req = req.set('X-Section', section);
    return body === undefined ? req : req.send(body);
  };
  return {
    get: (path: string) => send('get', path),
    post: (path: string, body?: string | object) => send('post', path, body),
    patch: (path: string, body?: string | object) => send('patch', path, body),
    delete: (path: string) => send('delete', path),
  };
}
