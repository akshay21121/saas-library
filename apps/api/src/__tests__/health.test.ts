import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { loadEnv } from '../config/env.js';

const testEnv = loadEnv({
  NODE_ENV: 'test',
  PORT: '4000',
  MAIN_SAAS_DOMAIN: 'library.masterdesk.in',
  TRUST_PROXY_HOPS: '1',
  CORS_ALLOWED_ORIGINS: 'http://localhost:5173,https://library.masterdesk.in',
});

describe('API foundation', () => {
  const app = createApp(testEnv);

  it('returns ok health check and resolves main SaaS domain', async () => {
    const res = await request(app)
      .get('/api/v1/health')
      .set('Host', 'library.masterdesk.in');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.hostContext).toEqual({
      kind: 'SAAS_MAIN',
      host: 'library.masterdesk.in',
      slug: null,
    });
  });

  it('resolves tenant wildcard subdomain from X-Forwarded-Host when trust proxy is enabled', async () => {
    const res = await request(app)
      .get('/api/v1/health')
      .set('X-Forwarded-Host', 'apex.library.masterdesk.in');

    expect(res.status).toBe(200);
    expect(res.body.hostContext).toEqual({
      kind: 'TENANT_SUBDOMAIN',
      host: 'apex.library.masterdesk.in',
      slug: 'apex',
    });
  });

  it('returns structured 404 JSON for unknown routes', async () => {
    const res = await request(app).get('/api/v1/non-existent');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
