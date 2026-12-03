/**
 * Self-contained local HTTP test harness for Playwright E2E verification of P0-01.
 * Used strictly by `playwright.config.ts` during E2E runs; never imported by production code.
 * Implements canonical C05 REST envelopes and minimal Supabase Auth session endpoints so
 * Next.js Server Components, Edge Proxy, Server Actions, and browser fetches execute end-to-end.
 */
import http from 'node:http';
import crypto from 'node:crypto';

const PORT = Number(process.env.E2E_HARNESS_PORT ?? 4199);

const CANONICAL_ROLES = [
  { canonical_role_id: '10000000-0000-4000-8000-000000000001', name: 'Backend Development' },
  { canonical_role_id: '10000000-0000-4000-8000-000000000002', name: 'Full-Stack Development' },
  { canonical_role_id: '10000000-0000-4000-8000-000000000003', name: 'DevOps Engineering' },
  { canonical_role_id: '10000000-0000-4000-8000-000000000004', name: 'Data Engineering' },
];

const USER_ID = 'aaaaaaaa-1111-4111-8111-111111111111';

function makeTestJwt(userId, email) {
  const header = Buffer.from(
    JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
  ).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const payload = Buffer.from(
    JSON.stringify({
      aud: 'authenticated',
      exp: now + 7200,
      iat: now,
      sub: userId,
      email,
      role: 'authenticated',
      app_metadata: { provider: 'email', providers: ['email'] },
      user_metadata: {},
    }),
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', 'e2e-test-harness-only-key')
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${sig}`;
}

function createInitialState() {
  const now = new Date().toISOString();
  return {
    user: {
      id: USER_ID,
      email: 'learner@example.com',
      phone: null,
      role: 'USER',
      status: 'active',
      linked_providers: ['email'],
      verified_contact: true,
    },
    userMetadata: {
      full_name: '',
      contact_email: 'learner@example.com',
    },
    effectiveAccess: {
      roadmap_generator: true,
      daily_plan: true,
      quiz_practice: true,
      ai_practice_review: true,
      progress_tracking: true,
      ai_mentor: true,
      technology_update: false,
    },
    profile: {
      current_role: null,
      education: null,
      experience_level: null,
      existing_skills: [],
      existing_skills_none: false,
      learning_preference: null,
      preferred_daily_hours: 2,
      timezone: 'Asia/Dhaka',
      timezone_detected: true,
      active_career_goal_ids: [],
      profile_complete: false,
      missing_fields: ['current_role', 'experience_level', 'existing_skills', 'learning_preference'],
      updated_at: now,
    },
    goals: [],
    roadmaps: [],
    jobs: new Map(),
    idempotency: new Map(),
    calls: {
      epA01: [],
      epA02: [],
      epC01: [],
      epC03: [],
      epC04: [],
      epC05: [],
      epR01: [],
      epJ01: [],
    },
    config: {
      /** Suggested level returned by EP-C01 for newly created goals. */
      suggestedLevel: 'junior',
      /** Scripted job behavior: 'succeed' | 'hold_preparing' | 'fail_retryable_once' | 'fail_non_retryable' */
      jobMode: 'succeed',
      /** Number of EP-R01 calls already failed when jobMode === 'fail_retryable_once'. */
      failedOnceCount: 0,
    },
  };
}

let state = createInitialState();

function updateProfileCompleteness() {
  const missing = [];
  if (!state.profile.current_role) missing.push('current_role');
  if (!state.profile.experience_level) missing.push('experience_level');
  if (
    !state.profile.existing_skills_none &&
    state.profile.existing_skills.length === 0
  ) {
    missing.push('existing_skills');
  }
  if (!state.profile.learning_preference) missing.push('learning_preference');
  if (!state.profile.preferred_daily_hours) missing.push('preferred_daily_hours');
  if (!state.profile.timezone) missing.push('timezone');
  const confirmedGoalIds = state.goals
    .filter((g) => g.status === 'confirmed')
    .map((g) => g.id);
  state.profile.active_career_goal_ids = state.goals
    .filter((g) => g.status !== 'discontinued')
    .map((g) => g.id);
  state.profile.missing_fields = missing;
  state.profile.profile_complete =
    missing.length === 0 && confirmedGoalIds.length > 0;
  state.profile.updated_at = new Date().toISOString();
}

function buildDraftRoadmap(goal) {
  const roadmapId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  const now = new Date().toISOString();
  const roleName = goal.proposed_role?.name ?? 'Backend Development';
  const targetLevel = goal.target_level ?? 'junior';
  const item1Id = crypto.randomUUID();
  const topic1Id = crypto.randomUUID();
  const skill1Id = crypto.randomUUID();

  const item = {
    id: item1Id,
    item_id: item1Id,
    lineage_id: item1Id,
    topic_id: topic1Id,
    skill_id: skill1Id,
    phase_no: 1,
    phase_title: 'Core Engineering Foundations',
    title: 'HTTP & REST API Design Fundamentals',
    priority: 'core',
    gap_type: 'missing',
    required_depth: `${targetLevel} production fundamentals`,
    estimated_effort_hours: 8,
    sequence_no: 1,
    depends_on: [],
    depends_on_lineage_ids: [],
    reason: 'Essential baseline for building reliable services.',
    retired: false,
    sources: [
      {
        publisher: 'MDN Web Docs',
        url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP',
      },
    ],
  };

  const detail = {
    id: roadmapId,
    career_goal_id: goal.id,
    canonical_role_id:
      goal.proposed_role?.canonical_role_id ??
      CANONICAL_ROLES[0].canonical_role_id,
    role_name: roleName,
    target_level: targetLevel,
    status: 'draft',
    is_focus: false,
    version_id: versionId,
    version_no: 1,
    version_state: 'draft',
    summary: {
      current_situation: `Starting ${roleName} path tailored for ${targetLevel} level.`,
      target_interpretation: `Focused ${targetLevel}-level curriculum for ${roleName}.`,
      expected_career_impact:
        'Builds practical production fundamentals step by step.',
      next_steps: ['Review Phase 1 topics', 'Lock roadmap to build Daily Plan'],
    },
    phases: [
      {
        phase_no: 1,
        title: 'Core Engineering Foundations',
        milestones: [
          {
            id: crypto.randomUUID(),
            title: `Complete ${targetLevel} core service milestone`,
          },
        ],
        items: [item],
      },
    ],
    items: [item],
    level_outline: [
      {
        career_level: targetLevel,
        outline: ['Core Engineering Foundations'],
      },
    ],
    size_guardrail: {
      active_topic_count: 1,
      soft_max_topics: 45,
      materially_large: false,
      warning: null,
    },
    warnings: [],
    stale: false,
    stale_reason: null,
    locked_at: null,
    created_at: now,
  };

  const summary = {
    id: roadmapId,
    career_goal_id: goal.id,
    canonical_role_id: detail.canonical_role_id,
    role_name: roleName,
    target_level: targetLevel,
    status: 'draft',
    is_focus: false,
    current_version_id: null,
    current_version_no: null,
    draft_version_no: 1,
    has_open_draft: true,
    has_open_merge: false,
    has_daily_plan: false,
    stale: false,
    stale_draft: false,
    locked_at: null,
    archived_at: null,
    created_at: now,
    updated_at: now,
  };

  return { detail, summary };
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers':
      'Authorization, Content-Type, Idempotency-Key, Accept-Language, apikey, x-client-info, x-supabase-api-version',
    ...extraHeaders,
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        resolve({});
      }
    });
  });
}

function supabaseUserPayload() {
  const now = new Date().toISOString();
  return {
    id: state.user.id,
    aud: 'authenticated',
    role: 'authenticated',
    email: state.user.email,
    email_confirmed_at: now,
    phone: state.user.phone ?? '',
    confirmed_at: now,
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: state.userMetadata,
    identities: [],
    created_at: now,
    updated_at: now,
  };
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
      'Access-Control-Allow-Headers':
        'Authorization, Content-Type, Idempotency-Key, Accept-Language, apikey, x-client-info, x-supabase-api-version',
    });
    res.end();
    return;
  }

  const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
  const pathname = url.pathname;
  const method = req.method ?? 'GET';

  // ─── E2E Control Endpoints ────────────────────────────────────
  if (pathname === '/__e2e/health') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === '/__e2e/reset' && method === 'POST') {
    const body = await readBody(req);
    state = createInitialState();
    if (body.config) {
      state.config = { ...state.config, ...body.config };
    }
    if (body.profile) {
      state.profile = { ...state.profile, ...body.profile };
    }
    if (body.userMetadata) {
      state.userMetadata = { ...state.userMetadata, ...body.userMetadata };
    }
    if (Array.isArray(body.goals)) {
      state.goals = body.goals;
    }
    if (Array.isArray(body.roadmaps)) {
      state.roadmaps = body.roadmaps;
    }
    updateProfileCompleteness();
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === '/__e2e/state' && method === 'GET') {
    sendJson(res, 200, {
      calls: state.calls,
      goals: state.goals,
      roadmaps: state.roadmaps.map((r) => r.summary),
      jobs: Array.from(state.jobs.values()).map((j) => ({
        job_id: j.job_id,
        status: j.status,
        polls: j.polls,
        held: j.held,
      })),
    });
    return;
  }

  const releaseMatch = pathname.match(/^\/__e2e\/jobs\/([^/]+)\/release$/);
  if (releaseMatch && method === 'POST') {
    const job = state.jobs.get(releaseMatch[1]);
    if (job) {
      job.held = false;
      job.status = 'succeeded';
      if (!job.result_ref) {
        const goal = state.goals.find((g) => g.id === job.goalId);
        if (goal) {
          const built = buildDraftRoadmap(goal);
          goal.roadmap_id = built.summary.id;
          state.roadmaps.push(built);
          job.result_ref = { type: 'roadmap', id: built.summary.id };
        }
      }
      job.finished_at = new Date().toISOString();
    }
    sendJson(res, 200, { ok: Boolean(job) });
    return;
  }

  // ─── Minimal Supabase Auth Endpoints ──────────────────────────
  if (pathname === '/auth/v1/user' && method === 'GET') {
    sendJson(res, 200, supabaseUserPayload());
    return;
  }

  if (pathname === '/auth/v1/user' && method === 'PUT') {
    const body = await readBody(req);
    if (body.data && typeof body.data === 'object') {
      state.userMetadata = { ...state.userMetadata, ...body.data };
    }
    sendJson(res, 200, supabaseUserPayload());
    return;
  }

  if (pathname === '/auth/v1/token' && method === 'POST') {
    const accessToken = makeTestJwt(state.user.id, state.user.email);
    sendJson(res, 200, {
      access_token: accessToken,
      token_type: 'bearer',
      expires_in: 7200,
      expires_at: Math.floor(Date.now() / 1000) + 7200,
      refresh_token: 'e2e-refresh-token',
      user: supabaseUserPayload(),
    });
    return;
  }

  if (pathname === '/auth/v1/logout' && method === 'POST') {
    res.writeHead(204);
    res.end();
    return;
  }

  // ─── Canonical C05 Backend REST API ───────────────────────────
  if (pathname === '/api/v1/auth/register' && method === 'POST') {
    const body = await readBody(req);
    state.calls.epA01.push(body);
    if (typeof body.email === 'string' && body.email.trim()) {
      state.user.email = body.email.trim().toLowerCase();
      state.userMetadata.contact_email = state.user.email;
    }
    sendJson(res, 201, {
      success: true,
      data: {
        verification_channel: body.phone ? 'phone' : 'email',
        contact_masked: body.email ? 'l***@example.com' : '+88017***',
        expires_in_seconds: 600,
        resend_available_at: new Date(Date.now() + 60_000).toISOString(),
      },
    });
    return;
  }

  if (pathname === '/api/v1/auth/verify-email' && method === 'POST') {
    const body = await readBody(req);
    state.calls.epA02.push(body);
    const accessToken = makeTestJwt(state.user.id, state.user.email);
    sendJson(res, 200, {
      success: true,
      data: {
        access_token: accessToken,
        refresh_token: 'e2e-refresh-token',
        expires_in: 7200,
        token_type: 'Bearer',
        user: state.user,
        profile_complete: state.profile.profile_complete,
        next_step: state.profile.profile_complete
          ? 'app_home'
          : 'profile_setup',
      },
    });
    return;
  }

  if (pathname === '/api/v1/auth/login' && method === 'POST') {
    const accessToken = makeTestJwt(state.user.id, state.user.email);
    sendJson(res, 200, {
      success: true,
      data: {
        access_token: accessToken,
        refresh_token: 'e2e-refresh-token',
        expires_in: 7200,
        token_type: 'Bearer',
        user: state.user,
        profile_complete: state.profile.profile_complete,
        next_step: state.profile.profile_complete
          ? 'app_home'
          : 'profile_setup',
      },
    });
    return;
  }

  if (pathname === '/api/v1/auth/me' && method === 'GET') {
    sendJson(res, 200, {
      success: true,
      data: {
        user: state.user,
        profile_complete: state.profile.profile_complete,
        effective_access: state.effectiveAccess,
        verified_contact_required: false,
      },
    });
    return;
  }

  if (pathname === '/api/v1/profile' && method === 'GET') {
    sendJson(res, 200, { success: true, data: state.profile });
    return;
  }

  if (pathname === '/api/v1/profile' && method === 'PATCH') {
    const body = await readBody(req);
    if ('current_role' in body) state.profile.current_role = body.current_role;
    if ('education' in body) state.profile.education = body.education;
    if ('experience_level' in body)
      state.profile.experience_level = body.experience_level;
    if ('timezone' in body && body.timezone) state.profile.timezone = body.timezone;
    if ('preferred_daily_hours' in body)
      state.profile.preferred_daily_hours = body.preferred_daily_hours;
    if (body.existing_skills_none === true) {
      state.profile.existing_skills_none = true;
      state.profile.existing_skills = [];
    } else if (Array.isArray(body.existing_skills)) {
      state.profile.existing_skills_none = false;
      state.profile.existing_skills = body.existing_skills.map((name, idx) => ({
        skill_id: `20000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
        name: String(name),
        alias_resolved: true,
        learning_state: 'learning',
        source: 'self_reported',
      }));
    }
    updateProfileCompleteness();
    sendJson(res, 200, { success: true, data: state.profile });
    return;
  }

  if (pathname === '/api/v1/profile/preferences' && method === 'PATCH') {
    const body = await readBody(req);
    state.profile.learning_preference = body.learning_preference ?? 'hands_on';
    updateProfileCompleteness();
    sendJson(res, 200, { success: true, data: state.profile });
    return;
  }

  if (pathname === '/api/v1/profile/learning-settings' && method === 'PATCH') {
    const body = await readBody(req);
    if (typeof body.preferred_daily_hours === 'number') {
      state.profile.preferred_daily_hours = body.preferred_daily_hours;
    }
    if (typeof body.timezone === 'string') {
      state.profile.timezone = body.timezone;
    }
    updateProfileCompleteness();
    sendJson(res, 200, { success: true, data: state.profile });
    return;
  }

  if (pathname === '/api/v1/career/goals' && method === 'GET') {
    const statusFilter = url.searchParams.get('status');
    const items = statusFilter
      ? state.goals.filter((g) => g.status === statusFilter)
      : state.goals;
    sendJson(res, 200, {
      success: true,
      data: items,
      meta: { limit: 100, next_cursor: null },
    });
    return;
  }

  if (pathname === '/api/v1/career/goals' && method === 'POST') {
    const body = await readBody(req);
    state.calls.epC01.push(body);
    const goal = {
      id: crypto.randomUUID(),
      goal_text: String(body.goal_text ?? 'Backend developer').trim(),
      status: 'awaiting_confirmation',
      clarification_round: 0,
      clarification_question: null,
      proposed_role: CANONICAL_ROLES[0],
      alternative_roles: [
        { ...CANONICAL_ROLES[1], rationale: null },
        { ...CANONICAL_ROLES[2], rationale: null },
      ],
      suggested_level: state.config.suggestedLevel,
      target_level: null,
      roadmap_id: null,
      created_at: new Date().toISOString(),
    };
    state.goals.unshift(goal);
    updateProfileCompleteness();
    sendJson(res, 201, { success: true, data: goal });
    return;
  }

  const goalMatch = pathname.match(/^\/api\/v1\/career\/goals\/([^/]+)$/);
  if (goalMatch && method === 'GET') {
    state.calls.epC03.push({ id: goalMatch[1], at: Date.now() });
    const found = state.goals.find((g) => g.id === goalMatch[1]);
    if (!found) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Goal not found' },
      });
      return;
    }
    sendJson(res, 200, { success: true, data: found });
    return;
  }

  const clarifyMatch = pathname.match(
    /^\/api\/v1\/career\/goals\/([^/]+)\/clarify$/,
  );
  if (clarifyMatch && method === 'POST') {
    const body = await readBody(req);
    state.calls.epC04.push({ id: clarifyMatch[1], body });
    const found = state.goals.find((g) => g.id === clarifyMatch[1]);
    if (!found) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Goal not found' },
      });
      return;
    }
    found.status = 'awaiting_confirmation';
    found.clarification_question = null;
    found.proposed_role = CANONICAL_ROLES[0];
    found.alternative_roles = [
      { ...CANONICAL_ROLES[1], rationale: null },
      { ...CANONICAL_ROLES[2], rationale: null },
    ];
    found.suggested_level = state.config.suggestedLevel;
    sendJson(res, 200, { success: true, data: found });
    return;
  }

  if (goalMatch && method === 'PATCH') {
    const found = state.goals.find((g) => g.id === goalMatch[1]);
    const body = await readBody(req);
    if (!found) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Goal not found' },
      });
      return;
    }
    found.goal_text = String(body.goal_text ?? found.goal_text).trim();
    sendJson(res, 200, { success: true, data: found });
    return;
  }

  const confirmMatch = pathname.match(
    /^\/api\/v1\/career\/goals\/([^/]+)\/confirm$/,
  );
  if (confirmMatch && method === 'POST') {
    const body = await readBody(req);
    state.calls.epC05.push({ id: confirmMatch[1], body });
    const found = state.goals.find((g) => g.id === confirmMatch[1]);
    if (!found) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Goal not found' },
      });
      return;
    }
    const offeredRoles = [
      ...(found.proposed_role ? [found.proposed_role] : []),
      ...(Array.isArray(found.alternative_roles)
        ? found.alternative_roles
        : []),
    ];
    const chosenRole = offeredRoles.find(
      (r) => r.canonical_role_id === body.canonical_role_id,
    );
    if (!chosenRole) {
      sendJson(res, 422, {
        success: false,
        error: {
          code: 'ROLE_MISMATCH',
          message:
            'Selected canonical_role_id is not one of the offered roles for this goal',
        },
      });
      return;
    }
    found.status = 'confirmed';
    found.proposed_role = chosenRole;
    found.target_level = body.target_level;
    updateProfileCompleteness();
    sendJson(res, 200, { success: true, data: found });
    return;
  }

  if (pathname === '/api/v1/roadmaps/generate' && method === 'POST') {
    const body = await readBody(req);
    const idempotencyKey = req.headers['idempotency-key'];
    state.calls.epR01.push({ body, idempotencyKey });

    if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) {
      sendJson(res, 422, {
        success: false,
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Idempotency-Key header is required',
        },
      });
      return;
    }

    const bodySig = JSON.stringify(body);
    const existingIdem = state.idempotency.get(idempotencyKey);
    if (existingIdem) {
      if (existingIdem.signature !== bodySig) {
        sendJson(res, 409, {
          success: false,
          error: {
            code: 'IDEMPOTENCY_KEY_REUSED',
            message: 'Idempotency key reused with different body',
          },
        });
        return;
      }
      sendJson(res, 202, { success: true, data: existingIdem.accepted });
      return;
    }

    const goal = state.goals.find((g) => g.id === body.career_goal_id);
    if (!goal || goal.status !== 'confirmed') {
      sendJson(res, 409, {
        success: false,
        error: {
          code: 'GOAL_NOT_CONFIRMED',
          message: 'Goal must be confirmed',
        },
      });
      return;
    }
    if (body.level_confirmed !== true) {
      sendJson(res, 422, {
        success: false,
        error: {
          code: 'LEVEL_NOT_CONFIRMED',
          message: 'level_confirmed must be true',
        },
      });
      return;
    }
    if (!goal.target_level || body.target_level !== goal.target_level) {
      sendJson(res, 422, {
        success: false,
        error: {
          code: 'VALIDATION_FAILED',
          message:
            'target_level must match the confirmed career goal target_level',
        },
      });
      return;
    }

    const jobId = crypto.randomUUID();
    const shouldFailRetryable =
      state.config.jobMode === 'fail_retryable_once' &&
      state.config.failedOnceCount === 0;
    if (shouldFailRetryable) {
      state.config.failedOnceCount += 1;
    }

    const jobRecord = {
      job_id: jobId,
      kind: 'roadmap_generate',
      status: 'queued',
      goalId: goal.id,
      polls: 0,
      held: state.config.jobMode === 'hold_preparing',
      failMode: shouldFailRetryable
        ? 'retryable'
        : state.config.jobMode === 'fail_non_retryable'
          ? 'non_retryable'
          : null,
      result_ref: null,
      error: null,
      retryable: false,
      created_at: new Date().toISOString(),
      finished_at: null,
    };
    state.jobs.set(jobId, jobRecord);

    const accepted = {
      job_id: jobId,
      kind: 'roadmap_generate',
      status: 'queued',
      poll_url: `/api/v1/jobs/${jobId}`,
      retry_after_seconds: 1,
    };
    state.idempotency.set(idempotencyKey, { signature: bodySig, accepted });

    sendJson(res, 202, { success: true, data: accepted });
    return;
  }

  const jobMatch = pathname.match(/^\/api\/v1\/jobs\/([^/]+)$/);
  if (jobMatch && method === 'GET') {
    const jobId = jobMatch[1];
    state.calls.epJ01.push({ jobId, at: Date.now() });
    const job = state.jobs.get(jobId);
    if (!job) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'JOB_NOT_FOUND', message: 'Job not found' },
      });
      return;
    }

    job.polls += 1;
    if (job.status === 'queued' || job.status === 'preparing') {
      if (job.held) {
        job.status = 'preparing';
      } else if (job.failMode === 'retryable') {
        job.status = 'failed';
        job.retryable = true;
        job.error = {
          code: 'AI_GENERATION_FAILED',
          message: 'AI generation failed. No partial data was saved.',
          retryable: true,
        };
        job.finished_at = new Date().toISOString();
      } else if (job.failMode === 'non_retryable') {
        job.status = 'failed';
        job.retryable = false;
        job.error = {
          code: 'AI_GENERATION_FAILED',
          message: 'AI generation failed. No partial data was saved.',
          retryable: false,
        };
        job.finished_at = new Date().toISOString();
      } else if (job.polls === 1) {
        job.status = 'preparing';
      } else {
        const goal = state.goals.find((g) => g.id === job.goalId);
        if (goal && !job.result_ref) {
          const built = buildDraftRoadmap(goal);
          goal.roadmap_id = built.summary.id;
          state.roadmaps.push(built);
          job.result_ref = { type: 'roadmap', id: built.summary.id };
        }
        job.status = 'succeeded';
        job.finished_at = new Date().toISOString();
      }
    }

    sendJson(res, 200, {
      success: true,
      data: {
        job_id: job.job_id,
        kind: job.kind,
        status: job.status,
        result_ref: job.result_ref,
        error: job.error,
        retryable: job.retryable,
        created_at: job.created_at,
        finished_at: job.finished_at,
      },
    });
    return;
  }

  if (pathname === '/api/v1/roadmaps' && method === 'GET') {
    const statusFilter = url.searchParams.get('status');
    const items = state.roadmaps
      .map((r) => r.summary)
      .filter((r) => !statusFilter || r.status === statusFilter);
    sendJson(res, 200, {
      success: true,
      data: items,
      meta: { limit: 20, next_cursor: null },
    });
    return;
  }

  const roadmapMatch = pathname.match(/^\/api\/v1\/roadmaps\/([^/]+)$/);
  if (roadmapMatch && method === 'GET') {
    const found = state.roadmaps.find((r) => r.detail.id === roadmapMatch[1]);
    if (!found) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Roadmap not found' },
      });
      return;
    }
    sendJson(res, 200, { success: true, data: found.detail });
    return;
  }

  if (pathname === '/api/v1/learning/today' && method === 'GET') {
    sendJson(res, 200, {
      success: true,
      data: {
        status: 'no_focus_roadmap',
        roadmap_id: null,
        plan_id: null,
        plan_day: null,
        topic: null,
        quiz: { attempt_id: null, status: null, can_retry: false },
        job: null,
        requires_learning_hours: false,
      },
    });
    return;
  }

  if (pathname === '/api/v1/progress' && method === 'GET') {
    sendJson(res, 200, {
      success: true,
      data: {
        summary: {
          not_started: 0,
          learning: 0,
          practicing: 0,
          proficient: 0,
        },
        skills: [],
        shared_skills: [],
        weak_areas: [],
      },
    });
    return;
  }

  sendJson(res, 404, {
    success: false,
    error: {
      code: 'RESOURCE_NOT_FOUND',
      message: `Unhandled E2E route: ${method} ${pathname}`,
    },
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`E2E harness server listening on http://127.0.0.1:${PORT}`);
});
