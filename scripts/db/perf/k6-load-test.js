// scripts/db/perf/k6-load-test.js
// Reproducible 100-VU k6 load qualification script (R38-PERF-001, C05 SLOs).
// Zero external AI spend: targets read/health/readiness/profile endpoints only.
//
// Usage (local or staging):
//   k6 run -e BASE_URL=http://127.0.0.1:3200 [-e BEARER_TOKEN=<jwt>] [-e VUS=100] [-e DURATION=30s] scripts/db/perf/k6-load-test.js

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

const BASE_URL = (__ENV.BASE_URL || 'http://127.0.0.1:3200').replace(/\/$/, '');
const BEARER_TOKEN = (__ENV.BEARER_TOKEN || '').trim();
const TARGET_VUS = Number(__ENV.VUS || 100);
const HOLD_DURATION = __ENV.DURATION || '30s';

const errorRate = new Rate('acm_errors');
const healthLatency = new Trend('acm_health_ms', true);
const readyLatency = new Trend('acm_ready_ms', true);
const profileLatency = new Trend('acm_profile_ms', true);

export const options = {
  stages: [
    { duration: '10s', target: Math.max(10, Math.floor(TARGET_VUS / 2)) },
    { duration: HOLD_DURATION, target: TARGET_VUS },
    { duration: '5s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    acm_errors: ['rate<0.01'],
    acm_health_ms: ['p(95)<300'],
    acm_ready_ms: ['p(95)<300'],
    ...(BEARER_TOKEN ? { acm_profile_ms: ['p(95)<1000'] } : {}),
  },
};

export default function () {
  const healthRes = http.get(`${BASE_URL}/health`, {
    tags: { endpoint: 'health' },
  });
  healthLatency.add(healthRes.timings.duration);
  const healthOk = check(healthRes, {
    'health status 200': (r) => r.status === 200,
  });

  const readyRes = http.get(`${BASE_URL}/ready`, {
    tags: { endpoint: 'ready' },
  });
  readyLatency.add(readyRes.timings.duration);
  const readyOk = check(readyRes, {
    'ready status 200': (r) => r.status === 200,
  });

  let authOk = true;
  if (BEARER_TOKEN) {
    const profileRes = http.get(`${BASE_URL}/api/v1/profile`, {
      headers: { Authorization: `Bearer ${BEARER_TOKEN}` },
      tags: { endpoint: 'profile' },
    });
    profileLatency.add(profileRes.timings.duration);
    authOk = check(profileRes, {
      'profile status 200': (r) => r.status === 200,
    });
  }

  errorRate.add(!(healthOk && readyOk && authOk));
  sleep(0.2);
}
