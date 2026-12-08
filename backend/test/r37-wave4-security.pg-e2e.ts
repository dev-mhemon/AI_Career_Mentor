/**
 * R37-028 — Real NestJS AppModule + Real Disposable PostgreSQL Security & Contract E2E Suite.
 *
 * - Boots the real `AppModule`, real `SupabaseAuthGuard`, real `SupabaseStrategy` (ES256 JWKS),
 *   real `AccessGuard`, real `DatabaseService` (`SET LOCAL ROLE service_role` + advisory locks),
 *   and real PostgreSQL 17 with migrations `000`–`029` applied.
 * - Zero mocking of `AccessGuard`, `SupabaseAuthGuard`, `DatabaseService`, or advisory locks.
 * - Zero live AI provider calls (`$0.00` external spend).
 */
import 'reflect-metadata';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { type App } from 'supertest/types.js';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DatabaseService } from '../src/auth/services/database.service.js';
import { configureHttp } from '../src/common/http.js';
import { PostgresJobQueueConsumer } from '../src/jobs/services/postgres-job-queue.consumer.js';
import {
  assertDisposablePostgresConfig,
  assertDisposablePostgresConnection,
} from './disposable-pg.guard.js';
import {
  startLocalAuthStub,
  type LocalAuthStubHandle,
} from './support/local-auth-stub.js';

const USER_A_ID = '11111111-1111-4111-8111-111111111111';
const USER_B_ID = '22222222-2222-4222-8222-222222222222';
const USER_UNVERIFIED_ID = '33333333-3333-4333-8333-333333333333';
const USER_SUSPENDED_ID = '44444444-4444-4444-8444-444444444444';
const ADMIN_USER_ID = '55555555-5555-4555-8555-555555555555';

const SESS_A_APPROVED = 'aaaaaaaa-1111-4111-8111-111111111111';
const SESS_A_UNAPPROVED = 'aaaaaaaa-1111-4111-8111-111111111112';
const SESS_A_REVOKED = 'aaaaaaaa-1111-4111-8111-111111111113';
const SESS_A_LOGOUT = 'aaaaaaaa-1111-4111-8111-111111111114';
const SESS_B_APPROVED = 'bbbbbbbb-2222-4222-8222-222222222221';
const SESS_UNVERIFIED = 'cccccccc-3333-4333-8333-333333333331';
const SESS_SUSPENDED = 'dddddddd-4444-4444-8444-444444444441';
const SESS_ADMIN = 'eeeeeeee-5555-4555-8555-555555555551';

const GOAL_A_ID = '60000000-0000-4000-8000-000000000001';
const GOAL_B_ID = '60000000-0000-4000-8000-000000000002';
const ROADMAP_A_ID = '61000000-0000-4000-8000-000000000001';
const ROADMAP_B_ID = '61000000-0000-4000-8000-000000000002';
const VERSION_A_ID = '62000000-0000-4000-8000-000000000001';
const VERSION_B_ID = '62000000-0000-4000-8000-000000000002';
const PLAN_A_ID = '63000000-0000-4000-8000-000000000001';
const PLAN_B_ID = '63000000-0000-4000-8000-000000000002';
const PLAN_ITEM_A_ID = '64000000-0000-4000-8000-000000000001';
const PLAN_ITEM_B_ID = '64000000-0000-4000-8000-000000000002';
const TOPIC_ID = '65000000-0000-4000-8000-000000000001';
const QUIZ_ID = '66000000-0000-4000-8000-000000000001';
const QUESTION_ID = '67000000-0000-4000-8000-000000000001';
const ATTEMPT_A_ID = '68000000-0000-4000-8000-000000000001';
const ATTEMPT_B_ID = '68000000-0000-4000-8000-000000000002';
const CONV_A_ID = '69000000-0000-4000-8000-000000000001';
const CONV_B_ID = '69000000-0000-4000-8000-000000000002';
const DEL_REQ_B_ID = '6a000000-0000-4000-8000-000000000002';

describe('R37-028 — Real AppModule & Disposable PostgreSQL Security E2E', () => {
  let authStub: LocalAuthStubHandle;
  let app: INestApplication<App>;
  let dataSource: DataSource;
  let databaseService: DatabaseService;

  let tokenAApproved: string;
  let tokenAUnapproved: string;
  let tokenARevoked: string;
  let tokenALogout: string;
  let tokenAExpired: string;
  let tokenBApproved: string;
  let tokenUnverified: string;
  let tokenSuspended: string;
  let tokenAdmin: string;

  beforeAll(async () => {
    // 1. Refuse any unsafe / non-disposable DB target before touching NestJS or TypeORM.
    assertDisposablePostgresConfig(process.env);

    // 2. Ensure zero external AI credentials exist in this process.
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    delete process.env.GEMINI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    delete process.env.ANTHROPIC_API_KEY;

    // 3. Launch ephemeral loopback ES256 JWKS + GoTrue auth stub.
    authStub = await startLocalAuthStub();
    process.env.SUPABASE_URL = authStub.baseUrl;
    process.env.SUPABASE_JWKS_URL = authStub.jwksUrl;
    process.env.SUPABASE_ANON_KEY =
      'sb_publishable_r37_w4_e2e_local_not_secret';
    process.env.SUPABASE_SERVICE_ROLE_KEY =
      'r37-w4-e2e-service-role-key-not-secret';
    process.env.AUTH_HMAC_SECRET =
      process.env.AUTH_HMAC_SECRET ||
      'ephemeral-r37-wave4-e2e-hmac-secret-32-bytes-minimum';
    process.env.NODE_ENV = 'test';
    process.env.AI_EXECUTION_MODE = 'synthetic';
    process.env.MAINTENANCE_SCHEDULER_ENABLED = 'false';
    process.env.TECH_UPDATE_SCHEDULER_ENABLED = 'false';

    // 4. Dynamically import AppModule AFTER setting ephemeral SUPABASE_URL so
    //    ConfigModule.forRoot({ validate }) validates against the live stub URL.
    const { AppModule } = await import('../src/app.module.js');
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    configureHttp(app);
    await app.init();
    app.get(PostgresJobQueueConsumer).start();

    dataSource = app.get(DataSource);
    databaseService = app.get(DatabaseService);

    // 5. Verify live PostgreSQL server identity matches disposable safety guard.
    await assertDisposablePostgresConnection((sql) => dataSource.query(sql));

    // 6. Seed isolated multi-tenant fixtures directly into disposable PostgreSQL.
    await seedSecurityFixtures(dataSource);

    // 7. Sign genuine ES256 JWTs verified by real SupabaseStrategy via JWKS.
    tokenAApproved = authStub.signToken({
      sub: USER_A_ID,
      sessionId: SESS_A_APPROVED,
      email: 'user-a@r37-e2e.invalid',
    });
    tokenAUnapproved = authStub.signToken({
      sub: USER_A_ID,
      sessionId: SESS_A_UNAPPROVED,
      email: 'user-a@r37-e2e.invalid',
    });
    tokenARevoked = authStub.signToken({
      sub: USER_A_ID,
      sessionId: SESS_A_REVOKED,
      email: 'user-a@r37-e2e.invalid',
    });
    tokenALogout = authStub.signToken({
      sub: USER_A_ID,
      sessionId: SESS_A_LOGOUT,
      email: 'user-a@r37-e2e.invalid',
    });
    tokenAExpired = authStub.signToken({
      sub: USER_A_ID,
      sessionId: SESS_A_APPROVED,
      email: 'user-a@r37-e2e.invalid',
      expiresInSeconds: -120,
    });
    tokenBApproved = authStub.signToken({
      sub: USER_B_ID,
      sessionId: SESS_B_APPROVED,
      email: 'user-b@r37-e2e.invalid',
    });
    tokenUnverified = authStub.signToken({
      sub: USER_UNVERIFIED_ID,
      sessionId: SESS_UNVERIFIED,
      email: 'unverified@r37-e2e.invalid',
    });
    tokenSuspended = authStub.signToken({
      sub: USER_SUSPENDED_ID,
      sessionId: SESS_SUSPENDED,
      email: 'suspended@r37-e2e.invalid',
    });
    tokenAdmin = authStub.signToken({
      sub: ADMIN_USER_ID,
      sessionId: SESS_ADMIN,
      email: 'admin@r37-e2e.invalid',
    });
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (authStub) {
      await authStub.close();
    }
  });

  describe('1. Authentication, Session Approval, Revocation & Account Inspection', () => {
    it('rejects missing bearer token with 401 AUTH_REQUIRED and omits retryAfterSeconds (ES-05)', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/profile')
        .expect(401);
      expect(res.body.success).toBe(false);
      expect(res.body.error.code).toBe('AUTH_REQUIRED');
      expect('retryAfterSeconds' in res.body.error).toBe(false);
    });

    it('rejects malformed and expired bearer tokens with 401 INVALID_TOKEN / TOKEN_EXPIRED', async () => {
      const malformed = await request(app.getHttpServer())
        .get('/api/v1/profile')
        .set('Authorization', 'Bearer not.a.valid.jwt')
        .expect(401);
      expect(malformed.body.error.code).toBe('INVALID_TOKEN');

      const expired = await request(app.getHttpServer())
        .get('/api/v1/profile')
        .set('Authorization', `Bearer ${tokenAExpired}`)
        .expect(401);
      expect(expired.body.error.code).toBe('TOKEN_EXPIRED');
    });

    it('blocks valid unapproved session on protected routes (403) while allowing GET /api/v1/auth/me (accountInspection)', async () => {
      const protectedRes = await request(app.getHttpServer())
        .get('/api/v1/profile')
        .set('Authorization', `Bearer ${tokenAUnapproved}`)
        .expect(403);
      expect(protectedRes.body.error.code).toBe('UNVERIFIED_ACCOUNT');

      const patchRes = await request(app.getHttpServer())
        .patch('/api/v1/profile')
        .set('Authorization', `Bearer ${tokenAUnapproved}`)
        .send({ current_role: 'Blocked Mutation' })
        .expect(403);
      expect(patchRes.body.error.code).toBe('UNVERIFIED_ACCOUNT');

      // PR #79 / Migration 022 accountInspection exception: unrevoked + unapproved session allowed on /auth/me
      const meRes = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${tokenAUnapproved}`)
        .expect(200);
      expect(meRes.body.data.user.id).toBe(USER_A_ID);
    });

    it('allows unverified-contact user on GET /api/v1/auth/me but rejects protected application routes with 403', async () => {
      const meRes = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${tokenUnverified}`)
        .expect(200);
      expect(meRes.body.data.user.id).toBe(USER_UNVERIFIED_ID);
      expect(meRes.body.data.user.verified_contact).toBe(false);

      const profileRes = await request(app.getHttpServer())
        .get('/api/v1/profile')
        .set('Authorization', `Bearer ${tokenUnverified}`)
        .expect(403);
      expect(profileRes.body.error.code).toBe('UNVERIFIED_ACCOUNT');
    });

    it('allows suspended user on GET /api/v1/auth/me (allowSuspended) while blocking protected routes with 403 ACCOUNT_SUSPENDED', async () => {
      const meRes = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${tokenSuspended}`)
        .expect(200);
      expect(meRes.body.data.user.status).toBe('suspended');

      const profileRes = await request(app.getHttpServer())
        .get('/api/v1/profile')
        .set('Authorization', `Bearer ${tokenSuspended}`)
        .expect(403);
      expect(profileRes.body.error.code).toBe('ACCOUNT_SUSPENDED');
    });

    it('rejects revoked session with 401 INVALID_TOKEN on BOTH protected routes and GET /api/v1/auth/me', async () => {
      const profileRes = await request(app.getHttpServer())
        .get('/api/v1/profile')
        .set('Authorization', `Bearer ${tokenARevoked}`)
        .expect(401);
      expect(profileRes.body.error.code).toBe('INVALID_TOKEN');

      const meRes = await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${tokenARevoked}`)
        .expect(401);
      expect(meRes.body.error.code).toBe('INVALID_TOKEN');
    });

    it('revokes session in PostgreSQL on POST /api/v1/auth/logout and keeps repeat logout idempotent', async () => {
      // Before logout: approved session succeeds on /profile
      await request(app.getHttpServer())
        .get('/api/v1/profile')
        .set('Authorization', `Bearer ${tokenALogout}`)
        .expect(200);

      // First logout: succeeds and revokes session locally + calls GoTrue /auth/v1/logout?scope=local
      const logout1 = await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${tokenALogout}`)
        .expect(200);
      expect(logout1.body.success).toBe(true);
      expect(authStub.logoutCalls.some((c) => c.scope === 'local')).toBe(true);

      // Immediately after logout: protected route AND /auth/me reject revoked token with 401
      await request(app.getHttpServer())
        .get('/api/v1/profile')
        .set('Authorization', `Bearer ${tokenALogout}`)
        .expect(401);
      await request(app.getHttpServer())
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${tokenALogout}`)
        .expect(401);

      // Repeat logout with already-revoked token remains idempotent (200)
      const logout2 = await request(app.getHttpServer())
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${tokenALogout}`)
        .expect(200);
      expect(logout2.body.success).toBe(true);
    });
  });

  describe('2. Multi-Tenant Isolation, Representative Contracts & Admin Authorization', () => {
    it('isolates Profile reads/writes strictly per user without leaking other tenants', async () => {
      const aGet = await request(app.getHttpServer())
        .get('/api/v1/profile')
        .set('Authorization', `Bearer ${tokenAApproved}`)
        .expect(200);
      expect(aGet.body.data.current_role).toBe('User A Original Role');

      const aPatch = await request(app.getHttpServer())
        .patch('/api/v1/profile')
        .set('Authorization', `Bearer ${tokenAApproved}`)
        .send({ current_role: 'User A Updated Role' })
        .expect(200);
      expect(aPatch.body.data.current_role).toBe('User A Updated Role');

      // User B remains strictly unaffected
      const bGet = await request(app.getHttpServer())
        .get('/api/v1/profile')
        .set('Authorization', `Bearer ${tokenBApproved}`)
        .expect(200);
      expect(bGet.body.data.current_role).toBe('User B Private Role');
      expect(JSON.stringify(bGet.body)).not.toContain('User A');
    });

    it('isolates Career Goals, Roadmaps, Daily Plan, Quiz, Mentor & Account Deletion across users with zero existence/PII leakage', async () => {
      // Career Goals
      const goalsA = await request(app.getHttpServer())
        .get('/api/v1/career/goals')
        .set('Authorization', `Bearer ${tokenAApproved}`)
        .expect(200);
      expect(JSON.stringify(goalsA.body)).toContain(GOAL_A_ID);
      expect(JSON.stringify(goalsA.body)).not.toContain(GOAL_B_ID);
      expect(JSON.stringify(goalsA.body)).not.toContain('User B Secret Goal');

      const crossGoal = await request(app.getHttpServer())
        .get(`/api/v1/career/goals/${GOAL_B_ID}`)
        .set('Authorization', `Bearer ${tokenAApproved}`)
        .expect(404);
      expect(JSON.stringify(crossGoal.body)).not.toContain(
        'User B Secret Goal',
      );

      // Roadmaps
      const roadmapsA = await request(app.getHttpServer())
        .get('/api/v1/roadmaps')
        .set('Authorization', `Bearer ${tokenAApproved}`)
        .expect(200);
      expect(JSON.stringify(roadmapsA.body)).toContain(ROADMAP_A_ID);
      expect(JSON.stringify(roadmapsA.body)).not.toContain(ROADMAP_B_ID);

      await request(app.getHttpServer())
        .get(`/api/v1/roadmaps/${ROADMAP_B_ID}`)
        .set('Authorization', `Bearer ${tokenAApproved}`)
        .expect(404);

      // Daily Plan (Learning)
      const planA = await request(app.getHttpServer())
        .get('/api/v1/learning/daily-plan')
        .set('Authorization', `Bearer ${tokenAApproved}`)
        .expect(200);
      expect(planA.body.data.plan_id).toBe(PLAN_A_ID);
      expect(JSON.stringify(planA.body)).not.toContain(PLAN_B_ID);

      // Quiz Attempts
      const ownQuiz = await request(app.getHttpServer())
        .get(`/api/v1/quiz/${ATTEMPT_A_ID}`)
        .set('Authorization', `Bearer ${tokenAApproved}`)
        .expect(200);
      expect(ownQuiz.body.data.attempt_id).toBe(ATTEMPT_A_ID);

      await request(app.getHttpServer())
        .get(`/api/v1/quiz/${ATTEMPT_B_ID}`)
        .set('Authorization', `Bearer ${tokenAApproved}`)
        .expect(404);

      // Mentor Conversations
      const convsA = await request(app.getHttpServer())
        .get('/api/v1/mentor/conversations')
        .set('Authorization', `Bearer ${tokenAApproved}`)
        .expect(200);
      expect(JSON.stringify(convsA.body)).toContain(CONV_A_ID);
      expect(JSON.stringify(convsA.body)).not.toContain(CONV_B_ID);
      expect(JSON.stringify(convsA.body)).not.toContain('User B Private Chat');

      // Account Deletion Request status: User A has none (404); must NOT see User B's request
      const delA = await request(app.getHttpServer())
        .get('/api/v1/account/deletion-requests/current')
        .set('Authorization', `Bearer ${tokenAApproved}`)
        .expect(404);
      expect(delA.body.error.code).toBe('DELETION_REQUEST_NOT_FOUND');
      expect(JSON.stringify(delA.body)).not.toContain(DEL_REQ_B_ID);
      expect(JSON.stringify(delA.body)).not.toContain(USER_B_ID);

      const delB = await request(app.getHttpServer())
        .get('/api/v1/account/deletion-requests/current')
        .set('Authorization', `Bearer ${tokenBApproved}`)
        .expect(200);
      expect(delB.body.data.id).toBe(DEL_REQ_B_ID);
    });

    it('enforces platform_admin authorization on /api/v1/admin/* endpoints', async () => {
      const nonAdminUsers = await request(app.getHttpServer())
        .get('/api/v1/admin/users')
        .set('Authorization', `Bearer ${tokenAApproved}`)
        .expect(403);
      expect(nonAdminUsers.body.error.code).toBe('ADMIN_REQUIRED');

      const nonAdminFeatures = await request(app.getHttpServer())
        .get('/api/v1/admin/features')
        .set('Authorization', `Bearer ${tokenAApproved}`)
        .expect(403);
      expect(nonAdminFeatures.body.error.code).toBe('ADMIN_REQUIRED');

      const adminUsers = await request(app.getHttpServer())
        .get('/api/v1/admin/users')
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(200);
      expect(adminUsers.body.success).toBe(true);
      expect(Array.isArray(adminUsers.body.data)).toBe(true);
      expect(adminUsers.body.data.length).toBeGreaterThanOrEqual(4);
      // R38-PRIV-001: EP-AD01 returns contact_masked only (no raw email/phone)
      for (const userRow of adminUsers.body.data) {
        expect('email' in userRow).toBe(false);
        expect('phone' in userRow).toBe(false);
        expect(typeof userRow.contact_masked).toBe('string');
      }

      const adminFeatures = await request(app.getHttpServer())
        .get('/api/v1/admin/features')
        .set('Authorization', `Bearer ${tokenAdmin}`)
        .expect(200);
      expect(adminFeatures.body.success).toBe(true);
    });

    it('serves GET /health (200 ok) and validates bad DTO payloads without retryAfterSeconds: null (ES-05)', async () => {
      const health = await request(app.getHttpServer())
        .get('/health')
        .expect(200);
      expect(health.body.status).toBe('ok');
      expect(health.body.checks.database).toBe('ok');

      const badPatch = await request(app.getHttpServer())
        .patch('/api/v1/profile')
        .set('Authorization', `Bearer ${tokenAApproved}`)
        .send({ experience_level: 'not-a-valid-level' })
        .expect(422);
      expect(badPatch.body.success).toBe(false);
      expect('retryAfterSeconds' in badPatch.body.error).toBe(false);
    });
  });

  describe('3. Real PostgreSQL Concurrency, Rollback, RLS & Migration 029 Security Boundaries', () => {
    it('serializes concurrent per-user transactions via PostgreSQL advisory locks with zero lost updates', async () => {
      const order: string[] = [];

      const tx1 = databaseService.transaction(USER_A_ID, async (db) => {
        order.push('tx1:start');
        await db.query(
          `UPDATE public.user_profiles SET education = 'Step1' WHERE user_id = $1`,
          [USER_A_ID],
        );
        // Hold the real PostgreSQL advisory lock for 150ms
        await db.query('SELECT pg_sleep(0.15)');
        order.push('tx1:end');
        return 'tx1';
      });

      // Slight stagger so tx1 reliably acquires the advisory lock first
      await new Promise((r) => setTimeout(r, 30));

      const tx2 = databaseService.transaction(USER_A_ID, async (db) => {
        order.push('tx2:start');
        const [row] = await db.query(
          `SELECT education FROM public.user_profiles WHERE user_id = $1`,
          [USER_A_ID],
        );
        await db.query(
          `UPDATE public.user_profiles SET education = $2 WHERE user_id = $1`,
          [USER_A_ID, `${row.education}+Step2`],
        );
        order.push('tx2:end');
        return row.education;
      });

      const [, observedByTx2] = await Promise.all([tx1, tx2]);
      expect(order).toEqual(['tx1:start', 'tx1:end', 'tx2:start', 'tx2:end']);
      expect(observedByTx2).toBe('Step1');

      const [finalRow] = await dataSource.query(
        `SELECT education FROM public.user_profiles WHERE user_id = $1`,
        [USER_A_ID],
      );
      expect(finalRow.education).toBe('Step1+Step2');
    });

    it('rolls back partial writes completely when a DatabaseService transaction throws', async () => {
      await expect(
        databaseService.transaction(USER_A_ID, async (db) => {
          await db.query(
            `UPDATE public.user_profiles SET education = 'SHOULD_ROLL_BACK' WHERE user_id = $1`,
            [USER_A_ID],
          );
          throw new Error('Simulated business failure after SQL write');
        }),
      ).rejects.toThrow('Simulated business failure after SQL write');

      const [row] = await dataSource.query(
        `SELECT education FROM public.user_profiles WHERE user_id = $1`,
        [USER_A_ID],
      );
      expect(row.education).toBe('Step1+Step2');
    });

    it('enforces RLS tenant isolation and Migration 029 private.effective_feature_access / private.is_admin boundaries', async () => {
      const qr = dataSource.createQueryRunner();
      await qr.connect();
      try {
        // Test authenticated role as User A
        await qr.startTransaction();
        await qr.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
          JSON.stringify({
            sub: USER_A_ID,
            session_id: SESS_A_APPROVED,
            role: 'authenticated',
          }),
        ]);
        await qr.query('SET LOCAL ROLE authenticated');

        const visibleGoals = await qr.query(
          'SELECT id FROM public.career_goals ORDER BY id',
        );
        expect(visibleGoals.map((r: { id: string }) => r.id)).toEqual([
          GOAL_A_ID,
        ]);

        const [isAdminA] = await qr.query(
          'SELECT private.is_admin() AS is_admin',
        );
        expect(isAdminA.is_admin).toBe(false);

        const [ownAccess] = await qr.query(
          `SELECT private.effective_feature_access($1::uuid, 'ai_mentor'::public.feature_key) AS allowed`,
          [USER_A_ID],
        );
        expect(ownAccess.allowed).toBe(true);

        // Cross-user private.effective_feature_access MUST fail closed (false) for authenticated caller
        // even though User B actually has ai_mentor enabled (verified via service_role below).
        const [crossAccess] = await qr.query(
          `SELECT private.effective_feature_access($1::uuid, 'ai_mentor'::public.feature_key) AS allowed`,
          [USER_B_ID],
        );
        expect(crossAccess.allowed).toBe(false);

        await qr.rollbackTransaction();

        // Test authenticated role as platform_admin
        await qr.startTransaction();
        await qr.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
          JSON.stringify({
            sub: ADMIN_USER_ID,
            session_id: SESS_ADMIN,
            role: 'authenticated',
          }),
        ]);
        await qr.query('SET LOCAL ROLE authenticated');
        const [isAdminTrue] = await qr.query(
          'SELECT private.is_admin() AS is_admin',
        );
        expect(isAdminTrue.is_admin).toBe(true);
        await qr.rollbackTransaction();

        // Test service_role retains backend lookup privilege for any target user (User B is true)
        await qr.startTransaction();
        await qr.query('SET LOCAL ROLE service_role');
        const [serviceAccess] = await qr.query(
          `SELECT private.effective_feature_access($1::uuid, 'ai_mentor'::public.feature_key) AS allowed`,
          [USER_B_ID],
        );
        expect(serviceAccess.allowed).toBe(true);
        await qr.rollbackTransaction();

        // SEC-W4-006 / SEC-W4-007: Suspended platform_admin MUST fail private.is_admin() = false
        await qr.startTransaction();
        await qr.query(
          `UPDATE public.users
              SET status = 'suspended',
                  suspended_at = now()
            WHERE id = $1`,
          [ADMIN_USER_ID],
        );
        await qr.query(`SELECT set_config('request.jwt.claims', $1, true)`, [
          JSON.stringify({
            sub: ADMIN_USER_ID,
            session_id: SESS_ADMIN,
            role: 'authenticated',
          }),
        ]);
        await qr.query('SET LOCAL ROLE authenticated');
        const [suspendedAdminDb] = await qr.query(
          'SELECT private.is_admin() AS is_admin',
        );
        expect(suspendedAdminDb.is_admin).toBe(false);
        await qr.rollbackTransaction();
      } finally {
        if (qr.isTransactionActive) {
          await qr.rollbackTransaction();
        }
        await qr.release();
      }
    });

    it('SEC-W4-006 / SEC-W4-007: rejects JWT signature tampering, alg-confusion (HS256/none), cross-user write IDORs, and suspended administrator API calls', async () => {
      // 1. JWT signature tampering rejected with 401
      const validToken = authStub.signToken({
        sub: USER_A_ID,
        sessionId: SESS_A_APPROVED,
        email: 'user-a@r37-e2e.invalid',
      });
      const parts = validToken.split('.');
      const tamperedSig =
        (parts[2]![0] === 'A' ? 'B' : 'A') + parts[2]!.slice(1);
      const tamperedJwt = `${parts[0]}.${parts[1]}.${tamperedSig}`;
      const tamperedRes = await request(app.getHttpServer())
        .get('/api/v1/profile')
        .set('Authorization', `Bearer ${tamperedJwt}`);
      expect(tamperedRes.status).toBe(401);

      // 2. JWT algorithm-confusion (alg=none & alg=HS256) rejected with 401
      const fakePayload = Buffer.from(
        JSON.stringify({
          sub: USER_A_ID,
          session_id: SESS_A_APPROVED,
          aud: 'authenticated',
          iss: `${authStub.baseUrl}/auth/v1`,
          exp: Math.floor(Date.now() / 1000) + 3600,
        }),
      ).toString('base64url');
      const algNoneJwt = `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${fakePayload}.`;
      const algHs256Jwt = `${Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url')}.${fakePayload}.ZmFrZS1obWFjLXNpZw`;

      for (const forged of [algNoneJwt, algHs256Jwt]) {
        const res = await request(app.getHttpServer())
          .get('/api/v1/profile')
          .set('Authorization', `Bearer ${forged}`);
        expect(res.status).toBe(401);
      }

      // 3. Cross-user WRITE IDOR rejection on REAL implemented write routes (R38-SEC-001):
      // First prove the routes exist and accept legitimate owner User B (not dead 404 routes).
      const tokenBApproved = authStub.signToken({
        sub: USER_B_ID,
        sessionId: SESS_B_APPROVED,
        email: 'user-b@r37-e2e.invalid',
      });
      const [roleRowForIdor] = await dataSource.query(
        `SELECT id FROM public.career_roles ORDER BY slug LIMIT 1`,
      );
      const legitimateRoadmapFocus = await request(app.getHttpServer())
        .post(`/api/v1/roadmaps/${ROADMAP_B_ID}/focus`)
        .set('Authorization', `Bearer ${tokenBApproved}`)
        .send({});
      expect(legitimateRoadmapFocus.status).toBe(200);

      const legitimateGoalConfirm = await request(app.getHttpServer())
        .post(`/api/v1/career/goals/${GOAL_B_ID}/confirm`)
        .set('Authorization', `Bearer ${tokenBApproved}`)
        .send({
          canonical_role_id: roleRowForIdor.id,
          target_level: 'senior',
        });
      // GOAL_B_ID is already confirmed, proving the real controller & service ran (409, not 404)
      expect(legitimateGoalConfirm.status).toBe(409);

      // Now verify User A is rejected with structured domain 404 RESOURCE_NOT_FOUND (never mutating User B's rows)
      const writeGoalConfirmRes = await request(app.getHttpServer())
        .post(`/api/v1/career/goals/${GOAL_B_ID}/confirm`)
        .set('Authorization', `Bearer ${validToken}`)
        .send({
          canonical_role_id: roleRowForIdor.id,
          target_level: 'senior',
        });
      expect(writeGoalConfirmRes.status).toBe(404);
      expect(writeGoalConfirmRes.body.error?.code).toBe('RESOURCE_NOT_FOUND');
      expect(writeGoalConfirmRes.body.error?.message).toMatch(/goal/i);

      const writeRoadmapRes = await request(app.getHttpServer())
        .post(`/api/v1/roadmaps/${ROADMAP_B_ID}/focus`)
        .set('Authorization', `Bearer ${validToken}`)
        .send({});
      expect(writeRoadmapRes.status).toBe(404);
      expect(writeRoadmapRes.body.error?.code).toBe('RESOURCE_NOT_FOUND');
      expect(writeRoadmapRes.body.error?.message).toMatch(/roadmap/i);

      const writeDiscontinueGoalRes = await request(app.getHttpServer())
        .delete(`/api/v1/career/goals/${GOAL_B_ID}`)
        .set('Authorization', `Bearer ${validToken}`);
      expect(writeDiscontinueGoalRes.status).toBe(404);
      expect(writeDiscontinueGoalRes.body.error?.code).toBe(
        'RESOURCE_NOT_FOUND',
      );
      expect(writeDiscontinueGoalRes.body.error?.message).toMatch(/goal/i);

      // Verify User B's database records were NOT modified by User A
      const [goalBAfter] = await dataSource.query(
        `SELECT status, target_level FROM public.career_goals WHERE id = $1`,
        [GOAL_B_ID],
      );
      expect(goalBAfter.status).toBe('confirmed');
      expect(goalBAfter.target_level).toBe('mid');

      const [delBAfter] = await dataSource.query(
        `SELECT status FROM public.account_deletion_requests WHERE id = $1`,
        [DEL_REQ_B_ID],
      );
      expect(delBAfter.status).toBe('scheduled');

      // 3b. R38-SEC-005: POST /api/v1/auth/sync rejects revoked sessions with 401 INVALID_TOKEN
      const revokedTokenForSync = authStub.signToken({
        sub: USER_A_ID,
        sessionId: SESS_A_REVOKED,
        email: 'user-a@r37-e2e.invalid',
      });
      const revokedSyncRes = await request(app.getHttpServer())
        .post('/api/v1/auth/sync')
        .set('Authorization', `Bearer ${revokedTokenForSync}`);
      expect(revokedSyncRes.status).toBe(401);
      expect(revokedSyncRes.body.error?.code).toBe('INVALID_TOKEN');

      // 4. Suspended administrator rejected on /api/v1/admin/* (403)
      const adminToken = authStub.signToken({
        sub: ADMIN_USER_ID,
        sessionId: SESS_ADMIN,
        email: 'admin@r37-e2e.invalid',
      });
      await dataSource.query(
        `UPDATE public.users
            SET status = 'suspended',
                suspended_at = now()
          WHERE id = $1`,
        [ADMIN_USER_ID],
      );
      try {
        const suspendedAdminRes = await request(app.getHttpServer())
          .get('/api/v1/admin/users')
          .set('Authorization', `Bearer ${adminToken}`);
        expect(suspendedAdminRes.status).toBe(403);
      } finally {
        await dataSource.query(
          `UPDATE public.users
              SET status = 'active',
                  suspended_at = NULL
            WHERE id = $1`,
          [ADMIN_USER_ID],
        );
      }

      // 5. GET /health remains accessible via @SkipThrottle() while global AppThrottlerGuard protects /api/v1/*
      const healthRes = await request(app.getHttpServer()).get('/health');
      expect(healthRes.status).toBe(200);
    });
  });
});

async function seedSecurityFixtures(ds: DataSource): Promise<void> {
  const [roleRow] = await ds.query(
    `SELECT id FROM public.career_roles ORDER BY slug LIMIT 1`,
  );
  const [skillRow] = await ds.query(
    `SELECT id FROM public.skills ORDER BY slug LIMIT 1`,
  );
  if (!roleRow?.id || !skillRow?.id) {
    throw new Error(
      'Disposable PostgreSQL is missing seeded career_roles or skills (apply migrations 000–029 first).',
    );
  }
  const roleId: string = roleRow.id;
  const skillId: string = skillRow.id;

  const users = [
    {
      id: USER_A_ID,
      email: 'user-a@r37-e2e.invalid',
      status: 'active',
      verified: true,
      roleName: 'User A Original Role',
    },
    {
      id: USER_B_ID,
      email: 'user-b@r37-e2e.invalid',
      status: 'active',
      verified: true,
      roleName: 'User B Private Role',
    },
    {
      id: USER_UNVERIFIED_ID,
      email: 'unverified@r37-e2e.invalid',
      status: 'active',
      verified: false,
      roleName: 'Unverified Role',
    },
    {
      id: USER_SUSPENDED_ID,
      email: 'suspended@r37-e2e.invalid',
      status: 'suspended',
      verified: true,
      roleName: 'Suspended Role',
    },
    {
      id: ADMIN_USER_ID,
      email: 'admin@r37-e2e.invalid',
      status: 'active',
      verified: true,
      roleName: 'Platform Admin',
    },
  ];

  for (const u of users) {
    await ds.query(
      `INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`,
      [u.id, u.email],
    );
    await ds.query(
      `INSERT INTO public.users (id, email, verified_contact, status, suspended_at)
       VALUES ($1, $2, $3, $4::public.user_status, CASE WHEN $4 = 'suspended' THEN now() ELSE NULL END)
       ON CONFLICT (id) DO NOTHING`,
      [u.id, u.email, u.verified, u.status],
    );
    await ds.query(
      `INSERT INTO public.user_profiles (user_id, current_role_title, experience_level, existing_skills_none, preferred_daily_hours, timezone, timezone_detected)
       VALUES ($1, $2, 'mid', true, 2.0, 'Asia/Dhaka', true)
       ON CONFLICT (user_id) DO NOTHING`,
      [u.id, u.roleName],
    );
    await ds.query(
      `INSERT INTO public.user_preferences (user_id, learning_preference)
       VALUES ($1, 'hands_on')
       ON CONFLICT (user_id) DO NOTHING`,
      [u.id],
    );
    await ds.query(
      `INSERT INTO public.user_auth_providers (user_id, provider, provider_subject, contact_value, is_primary, verified_at)
       VALUES ($1, 'email', $2, $2, true, CASE WHEN $3 THEN now() ELSE NULL END)
       ON CONFLICT DO NOTHING`,
      [u.id, u.email, u.verified],
    );
  }

  // Promote ADMIN_USER_ID to platform_admin
  await ds.query(
    `INSERT INTO public.admin_users (user_id, role) VALUES ($1, 'platform_admin') ON CONFLICT (user_id) DO NOTHING`,
    [ADMIN_USER_ID],
  );

  // Create auth.sessions rows
  const sessions = [
    [SESS_A_APPROVED, USER_A_ID],
    [SESS_A_UNAPPROVED, USER_A_ID],
    [SESS_A_REVOKED, USER_A_ID],
    [SESS_A_LOGOUT, USER_A_ID],
    [SESS_B_APPROVED, USER_B_ID],
    [SESS_UNVERIFIED, USER_UNVERIFIED_ID],
    [SESS_SUSPENDED, USER_SUSPENDED_ID],
    [SESS_ADMIN, ADMIN_USER_ID],
  ];
  for (const [sid, uid] of sessions) {
    await ds.query(
      `INSERT INTO auth.sessions (id, user_id) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING`,
      [sid, uid],
    );
  }

  // Approve sessions via private.approve_auth_session
  for (const [uid, sid] of [
    [USER_A_ID, SESS_A_APPROVED],
    [USER_A_ID, SESS_A_REVOKED],
    [USER_A_ID, SESS_A_LOGOUT],
    [USER_B_ID, SESS_B_APPROVED],
    [USER_SUSPENDED_ID, SESS_SUSPENDED],
    [ADMIN_USER_ID, SESS_ADMIN],
  ]) {
    const [approved] = await ds.query(
      `SELECT private.approve_auth_session($1::uuid, $2::uuid, 'password_login') AS ok`,
      [uid, sid],
    );
    if (!approved?.ok) {
      throw new Error(`Failed to approve fixture session ${sid} for ${uid}`);
    }
  }
  // Revoke SESS_A_REVOKED explicitly
  await ds.query(
    `UPDATE private.approved_auth_sessions
        SET revoked_at = now()
      WHERE user_id = $1::uuid
        AND session_id = $2::uuid`,
    [USER_A_ID, SESS_A_REVOKED],
  );

  // Shared approved topic + quiz + 1 MCQ question (reduced quiz)
  await ds.query(
    `INSERT INTO public.topics (id, skill_id, slug, title, career_level, content_version, status, explanation_markdown, approved_at, language)
     VALUES ($1, $2, 'r37-e2e-security-topic', 'PostgreSQL Security & RLS', 'mid', 1, 'approved', '# RLS Basics', now(), 'en')
     ON CONFLICT (id) DO NOTHING`,
    [TOPIC_ID, skillId],
  );
  await ds.query(
    `INSERT INTO public.quizzes (id, topic_id, content_version, variant_no, status, mcq_count, free_response_count, is_reduced, approved_at)
     VALUES ($1, $2, 1, 1, 'approved', 1, 0, true, now())
     ON CONFLICT (id) DO NOTHING`,
    [QUIZ_ID, TOPIC_ID],
  );
  await ds.query(
    `INSERT INTO public.quiz_questions (id, quiz_id, sort_order, question_type, difficulty, prompt, options, correct_option_id, explanation)
     VALUES ($1, $2, 1, 'mcq', 'application', 'Which SQL clause isolates rows per tenant?',
             '[{"option_id":"a","text":"Row Level Security"},{"option_id":"b","text":"ORDER BY"}]'::jsonb,
             'a', 'RLS enforces row-level tenant boundaries.')
     ON CONFLICT (id) DO NOTHING`,
    [QUESTION_ID, QUIZ_ID],
  );

  // Seed separate Career Goal, Roadmap, Version, Daily Plan, Plan Item, Quiz Attempt, Mentor Conversation per tenant
  const tenantResources = [
    {
      userId: USER_A_ID,
      goalId: GOAL_A_ID,
      goalText: 'User A Backend Goal',
      roadmapId: ROADMAP_A_ID,
      versionId: VERSION_A_ID,
      planId: PLAN_A_ID,
      planItemId: PLAN_ITEM_A_ID,
      attemptId: ATTEMPT_A_ID,
      convId: CONV_A_ID,
      convTitle: 'User A Mentor Thread',
      lineageId: '70000000-0000-4000-8000-000000000001',
    },
    {
      userId: USER_B_ID,
      goalId: GOAL_B_ID,
      goalText: 'User B Secret Goal',
      roadmapId: ROADMAP_B_ID,
      versionId: VERSION_B_ID,
      planId: PLAN_B_ID,
      planItemId: PLAN_ITEM_B_ID,
      attemptId: ATTEMPT_B_ID,
      convId: CONV_B_ID,
      convTitle: 'User B Private Chat',
      lineageId: '70000000-0000-4000-8000-000000000002',
    },
  ];

  for (const t of tenantResources) {
    await ds.query(
      `INSERT INTO public.career_goals (id, user_id, goal_text, status, target_level, confirmed_role_id, confirmed_at)
       VALUES ($1, $2, $3, 'confirmed', 'mid', $4, now())
       ON CONFLICT (id) DO NOTHING`,
      [t.goalId, t.userId, t.goalText, roleId],
    );
    await ds.query(
      `INSERT INTO public.roadmaps (id, user_id, career_goal_id, canonical_role_id, target_level, status, is_focus)
       VALUES ($1, $2, $3, $4, 'mid', 'draft', false)
       ON CONFLICT (id) DO NOTHING`,
      [t.roadmapId, t.userId, t.goalId, roleId],
    );
    await ds.query(
      `INSERT INTO public.roadmap_versions (id, roadmap_id, user_id, version_no, state, created_by, target_level, locked_at)
       VALUES ($1, $2, $3, 1, 'locked', 'ai', 'mid', now())
       ON CONFLICT (id) DO NOTHING`,
      [t.versionId, t.roadmapId, t.userId],
    );
    await ds.query(
      `UPDATE public.roadmaps
          SET status = 'locked',
              is_focus = true,
              current_version_id = $2,
              locked_at = now()
        WHERE id = $1`,
      [t.roadmapId, t.versionId],
    );
    await ds.query(
      `INSERT INTO public.daily_plans (id, user_id, roadmap_id, hours_per_day, status, roadmap_version_id, plan_revision)
       VALUES ($1, $2, $3, 2.0, 'active', $4, 1)
       ON CONFLICT (id) DO NOTHING`,
      [t.planId, t.userId, t.roadmapId, t.versionId],
    );
    await ds.query(
      `INSERT INTO public.daily_plan_items (id, plan_id, user_id, day_no, sort_order, lineage_id, topic_id, allocated_hours, status)
       VALUES ($1, $2, $3, 1, 1, $4, $5, 1.0, 'pending')
       ON CONFLICT (id) DO NOTHING`,
      [t.planItemId, t.planId, t.userId, t.lineageId, TOPIC_ID],
    );
    await ds.query(
      `INSERT INTO public.quiz_attempts (id, user_id, daily_plan_item_id, quiz_id, attempt_no, status, question_ids)
       VALUES ($1, $2, $3, $4, 1, 'generated', ARRAY[$5::uuid])
       ON CONFLICT (id) DO NOTHING`,
      [t.attemptId, t.userId, t.planItemId, QUIZ_ID, QUESTION_ID],
    );
    await ds.query(
      `INSERT INTO public.conversations (id, user_id, context_type, roadmap_id, title)
       VALUES ($1, $2, 'general', $3, $4)
       ON CONFLICT (id) DO NOTHING`,
      [t.convId, t.userId, t.roadmapId, t.convTitle],
    );
  }

  // Seed an active account deletion request strictly for User B
  await ds.query(
    `INSERT INTO public.account_deletion_requests (id, user_id, status, provider_deletion_requested, requested_at)
     VALUES ($1, $2, 'scheduled', false, now())
     ON CONFLICT (id) DO NOTHING`,
    [DEL_REQ_B_ID, USER_B_ID],
  );
}
