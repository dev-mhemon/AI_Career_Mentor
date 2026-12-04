/**
 * Self-contained local HTTP test harness for Playwright E2E verification.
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
const SKILL_HTTP_ID = '30000000-0000-4000-8000-000000000001';
const SKILL_SQL_ID = '30000000-0000-4000-8000-000000000002';
const SKILL_DOCKER_ID = '30000000-0000-4000-8000-000000000003';
const TOPIC_HTTP_ID = '40000000-0000-4000-8000-000000000001';
const TOPIC_SQL_ID = '40000000-0000-4000-8000-000000000002';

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
    dailyPlans: new Map(), // roadmapId -> DailyPlanResponseDTO
    merges: new Map(), // roadmapId -> MergeProposalDTO[]
    versions: new Map(), // roadmapId -> RoadmapVersionDTO[]
    quizzes: new Map(), // attemptId -> { attempt, result, planItemId, roadmapId }
    practiceReviews: new Map(), // reviewId -> PracticeFeedbackDTO & { attemptId }
    progressSkills: [],
    progressWeakAreas: [],
    progressHistory: [],
    mentorConversations: [],
    mentorMessages: new Map(), // conversationId -> MessageDTO[]
    mentorClientMsgMap: new Map(), // `${convId}:${clientMsgId}` -> MessageResponseDTO
    ratings: new Map(), // `${targetType}:${targetId}` -> number
    reports: new Set(), // `${targetType}:${targetId}`
    jobs: new Map(),
    idempotency: new Map(),
    calls: {
      epA01: [],
      epA02: [],
      epC01: [],
      epC03: [],
      epC04: [],
      epC05: [],
      epC07: [],
      epR01: [],
      epR05: [],
      epL02: [],
      epL03: [],
      epQ01: [],
      epQ04: [],
      epQ05: [],
      epM01: [],
      epM03: [],
      epJ01: [],
      epT01: [],
    },
    config: {
      /** Suggested level returned by EP-C01 for newly created goals. */
      suggestedLevel: 'junior',
      /** Scripted job behavior: 'succeed' | 'hold_preparing' | 'fail_retryable_once' | 'fail_non_retryable' */
      jobMode: 'succeed',
      /** Number of EP-R01 calls already failed when jobMode === 'fail_retryable_once'. */
      failedOnceCount: 0,
      /** Optional artificial delay (ms) applied to API responses for slow-network testing. */
      delayMs: 0,
      /** Fail next EP-C01 once with 'timeout' | null */
      goalFailOnce: null,
      /** Fail next EP-Q04 autosave once with 503 */
      quizAutosaveFailOnce: false,
      /** Fail next EP-M03 sendMentorMessage once with 504 */
      mentorFailOnce: false,
      /** Optional explicit TodayResponseDTO override */
      todayOverride: null,
      /** Whether EP-C01 returns 'clarifying' on ambiguous goals */
      clarifyAmbiguousGoals: false,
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
  const item2Id = crypto.randomUUID();

  const item1 = {
    id: item1Id,
    item_id: item1Id,
    lineage_id: item1Id,
    topic_id: TOPIC_HTTP_ID,
    skill_id: SKILL_HTTP_ID,
    phase_no: 1,
    phase_title: 'Core Engineering Foundations',
    title: 'HTTP & REST API Design Fundamentals',
    priority: 'core',
    gap_type: 'missing',
    required_depth: `${targetLevel} production fundamentals`,
    estimated_effort_hours: 4,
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

  const item2 = {
    id: item2Id,
    item_id: item2Id,
    lineage_id: item2Id,
    topic_id: TOPIC_SQL_ID,
    skill_id: SKILL_SQL_ID,
    phase_no: 1,
    phase_title: 'Core Engineering Foundations',
    title: 'Relational Indexing & Query Transactions',
    priority: 'supporting',
    gap_type: 'strengthen',
    required_depth: `${targetLevel} transactional queries`,
    estimated_effort_hours: 4,
    sequence_no: 2,
    depends_on: [item1Id],
    depends_on_lineage_ids: [item1Id],
    reason: 'Required for safe database persistence and locking.',
    retired: false,
    sources: [
      {
        publisher: 'PostgreSQL Documentation',
        url: 'https://www.postgresql.org/docs/current/indexes.html',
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
        items: [item1, item2],
      },
    ],
    items: [item1, item2],
    level_outline: [
      {
        career_level: targetLevel,
        outline: ['Core Engineering Foundations', 'Transactional Persistence'],
      },
    ],
    size_guardrail: {
      active_topic_count: 2,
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

  state.versions.set(roadmapId, [
    {
      id: versionId,
      version_no: 1,
      state: 'draft',
      created_by: 'ai',
      target_level: targetLevel,
      base_version_id: null,
      merge_id: null,
      stale: false,
      locked_at: null,
      superseded_at: null,
      created_at: now,
    },
  ]);

  return { detail, summary };
}

function buildDailyPlanForRoadmap(roadmapRecord, hoursPerDay) {
  const existing = state.dailyPlans.get(roadmapRecord.summary.id);
  const planId = existing?.plan_id ?? crypto.randomUUID();
  const activeItems = roadmapRecord.detail.items.filter((it) => !it.retired);
  const completedDaysMap = new Map();
  if (existing) {
    for (const d of existing.days) {
      if (d.status === 'completed') {
        completedDaysMap.set(d.day_no, d);
      }
    }
  }

  const days = activeItems.map((it, index) => {
    const dayNo = index + 1;
    if (completedDaysMap.has(dayNo)) {
      return completedDaysMap.get(dayNo);
    }
    const prevDay = existing?.days.find((d) => d.day_no === dayNo);
    return {
      day_no: dayNo,
      status: prevDay?.status === 'in_progress' ? 'in_progress' : 'pending',
      topics: [
        {
          plan_item_id:
            prevDay?.topics?.[0]?.plan_item_id ??
            `50000000-0000-4000-8000-${String(dayNo).padStart(12, '0')}`,
          topic_id: it.topic_id,
          title: it.title,
        },
      ],
      completed_at: null,
    };
  });

  const completedCount = days.filter((d) => d.status === 'completed').length;
  const nextIncomplete = days.find((d) => d.status !== 'completed');

  const plan = {
    plan_id: planId,
    roadmap_id: roadmapRecord.summary.id,
    is_focus: Boolean(roadmapRecord.summary.is_focus),
    hours_per_day: hoursPerDay,
    roadmap_version_no: roadmapRecord.detail.version_no,
    next_incomplete_day_no: nextIncomplete ? nextIncomplete.day_no : null,
    total_days: days.length,
    completed_days: completedCount,
    days,
  };
  state.dailyPlans.set(roadmapRecord.summary.id, plan);
  roadmapRecord.summary.has_daily_plan = true;
  roadmapRecord.summary.updated_at = new Date().toISOString();

  // Seed initial skill progress for the roadmap if absent
  if (state.progressSkills.length === 0) {
    state.progressSkills = [
      {
        skill_id: SKILL_HTTP_ID,
        name: 'HTTP & REST APIs',
        career_level: roadmapRecord.detail.target_level,
        learning_state: 'learning',
        shared_with_roadmap_ids: [roadmapRecord.summary.id],
        weak_area: false,
        last_evidence_at: null,
        state_reason: 'Active topic in Focus Roadmap Day 1.',
      },
      {
        skill_id: SKILL_SQL_ID,
        name: 'PostgreSQL & SQL',
        career_level: roadmapRecord.detail.target_level,
        learning_state: 'not_started',
        shared_with_roadmap_ids: [roadmapRecord.summary.id],
        weak_area: true,
        last_evidence_at: null,
        state_reason: 'Scheduled next in Phase 1.',
      },
    ];
    state.progressWeakAreas = [
      {
        skill_id: SKILL_SQL_ID,
        name: 'PostgreSQL & SQL',
        reason: 'Needs hands-on indexing and transaction practice.',
      },
    ];
  }

  return plan;
}

function buildTopicDetail(topicId, title, careerLevel = 'junior') {
  return {
    topic_id: topicId,
    title: title || 'HTTP & REST API Design Fundamentals',
    career_level: careerLevel,
    content_version: 1,
    explanation_markdown:
      '### HTTP Request & Response Lifecycle\n\nREST APIs use stateless HTTP methods (`GET`, `POST`, `PATCH`, `DELETE`), explicit status codes (`200`, `201`, `409`, `422`), and idempotency keys (`Idempotency-Key`) for safe retries.\n\n```http\nPOST /api/v1/roadmaps/generate HTTP/1.1\nIdempotency-Key: 550e8400-e29b-41d4-a716-446655440000\n```',
    important_questions: [
      {
        question: 'Why are POST mutations paired with an Idempotency-Key?',
        answer_markdown:
          'So retrying after a dropped mobile connection replays the original result without creating duplicate records.',
      },
      {
        question: 'When should HTTP 422 be returned instead of HTTP 400?',
        answer_markdown:
          'Return `422` when JSON syntax is valid but domain or field validation rules fail.',
      },
    ],
    sources: [
      {
        publisher: 'MDN Web Docs',
        url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP',
        retrieved_at: '2026-11-20T00:00:00.000Z',
      },
    ],
    learning_state: 'learning',
    required_depth: `${careerLevel} production fundamentals`,
    rating_allowed: true,
    report_allowed: true,
  };
}

function computeTodayPayload() {
  if (state.config.todayOverride) {
    return state.config.todayOverride;
  }
  const focusRm = state.roadmaps.find(
    (r) => r.summary.status === 'locked' && r.summary.is_focus,
  );
  if (!focusRm) {
    return {
      status: 'no_focus_roadmap',
      roadmap_id: null,
      plan_id: null,
      plan_day: null,
      topic: null,
      quiz: { attempt_id: null, status: null, can_retry: false },
      job: null,
      requires_learning_hours: false,
    };
  }
  const plan = state.dailyPlans.get(focusRm.summary.id);
  if (!plan) {
    return {
      status: 'no_daily_plan',
      roadmap_id: focusRm.summary.id,
      plan_id: null,
      plan_day: null,
      topic: null,
      quiz: { attempt_id: null, status: null, can_retry: false },
      job: null,
      requires_learning_hours: !state.profile.preferred_daily_hours,
      preferred_daily_hours: state.profile.preferred_daily_hours ?? 2,
    };
  }
  const nextDay = plan.days.find((d) => d.status !== 'completed');
  if (!nextDay) {
    return {
      status: 'plan_completed',
      roadmap_id: focusRm.summary.id,
      plan_id: plan.plan_id,
      plan_day: null,
      topic: null,
      quiz: { attempt_id: null, status: null, can_retry: false },
      job: null,
      requires_learning_hours: false,
    };
  }
  const firstTopic = nextDay.topics[0];
  const existingQuiz = Array.from(state.quizzes.values())
    .reverse()
    .find((q) => q.planItemId === firstTopic.plan_item_id);

  return {
    status: 'ready',
    roadmap_id: focusRm.summary.id,
    plan_id: plan.plan_id,
    plan_day: {
      day_no: nextDay.day_no,
      total_days: plan.total_days,
      plan_item_id: firstTopic.plan_item_id,
    },
    topic: buildTopicDetail(
      firstTopic.topic_id,
      firstTopic.title,
      focusRm.detail.target_level,
    ),
    quiz: existingQuiz
      ? {
          attempt_id: existingQuiz.attempt.attempt_id,
          status: existingQuiz.attempt.status,
          can_retry: existingQuiz.attempt.attempt_no < 2 && existingQuiz.attempt.status === 'feedback_available',
        }
      : { attempt_id: null, status: null, can_retry: false },
    job: null,
    requires_learning_hours: false,
  };
}

function buildQuizAttempt(planItemId, roadmapId, attemptNo = 1) {
  const attemptId = crypto.randomUUID();
  const rm = state.roadmaps.find((r) => r.summary.id === roadmapId);
  const careerLevel = rm?.detail.target_level ?? 'junior';
  const q1Id = '60000000-0000-4000-8000-000000000001';
  const q2Id = '60000000-0000-4000-8000-000000000002';
  const q3Id = '60000000-0000-4000-8000-000000000003';

  const attempt = {
    attempt_id: attemptId,
    status: 'generated',
    attempt_no: attemptNo,
    topic_id: TOPIC_HTTP_ID,
    topic_title: 'HTTP & REST API Design Fundamentals',
    career_level: careerLevel,
    questions: [
      {
        question_id: q1Id,
        type: 'mcq',
        difficulty: 'basic',
        prompt: 'Which HTTP status code indicates a resource was newly created?',
        options: [
          { option_id: 'opt_200', text: '200 OK' },
          { option_id: 'opt_201', text: '201 Created' },
          { option_id: 'opt_204', text: '204 No Content' },
          { option_id: 'opt_409', text: '409 Conflict' },
        ],
        response_hint: null,
        max_length: null,
        allow_i_dont_know: true,
      },
      {
        question_id: q2Id,
        type: 'mcq',
        difficulty: 'application',
        prompt: 'Which header prevents duplicate side effects when retrying a timed-out POST request?',
        options: [
          { option_id: 'opt_accept', text: 'Accept-Language' },
          { option_id: 'opt_idem', text: 'Idempotency-Key' },
          { option_id: 'opt_cache', text: 'Cache-Control' },
          { option_id: 'opt_etag', text: 'ETag' },
        ],
        response_hint: null,
        max_length: null,
        allow_i_dont_know: true,
      },
      {
        question_id: q3Id,
        type: 'free_response',
        difficulty: 'analysis',
        prompt: 'Explain briefly why HTTP PUT is idempotent while POST without an idempotency key is not.',
        options: null,
        response_hint: 'text',
        max_length: 1000,
        allow_i_dont_know: true,
      },
    ],
    saved_answers: [],
    submitted_at: null,
  };

  const record = { attempt, result: null, planItemId, roadmapId };
  state.quizzes.set(attemptId, record);
  return record;
}

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    Date: new Date().toUTCString(),
    'X-Request-Id': `req_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`,
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers':
      'Authorization, Content-Type, Idempotency-Key, If-Match, Accept-Language, Accept, apikey, x-client-info, x-supabase-api-version',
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

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,PUT,DELETE,OPTIONS',
      'Access-Control-Allow-Headers':
        'Authorization, Content-Type, Idempotency-Key, If-Match, Accept-Language, Accept, apikey, x-client-info, x-supabase-api-version',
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
    if (body.user) {
      state.user = { ...state.user, ...body.user };
    }
    if (body.effectiveAccess) {
      state.effectiveAccess = { ...state.effectiveAccess, ...body.effectiveAccess };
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
    if (Array.isArray(body.progressSkills)) {
      state.progressSkills = body.progressSkills;
    }
    if (Array.isArray(body.progressWeakAreas)) {
      state.progressWeakAreas = body.progressWeakAreas;
    }
    if (Array.isArray(body.progressHistory)) {
      state.progressHistory = body.progressHistory;
    }
    if (body.seedActiveWorkspace) {
      state.userMetadata.full_name = body.userMetadata?.full_name || 'Amina Rahman';
      state.profile = {
        ...state.profile,
        current_role: 'Junior Backend Developer',
        education: 'B.Sc. in CSE',
        experience_level: 'junior',
        existing_skills: [
          {
            skill_id: SKILL_DOCKER_ID,
            name: 'Docker',
            alias_resolved: true,
            learning_state: 'practicing',
            source: 'self_reported',
          },
        ],
        existing_skills_none: false,
        learning_preference: 'hands_on',
        preferred_daily_hours: 2,
        timezone: 'Asia/Dhaka',
      };
      const seededGoal = {
        id: '70000000-0000-4000-8000-000000000001',
        goal_text: 'Backend developer with Node.js and PostgreSQL',
        status: 'confirmed',
        clarification_round: 0,
        clarification_question: null,
        proposed_role: CANONICAL_ROLES[0],
        alternative_roles: [{ ...CANONICAL_ROLES[1], rationale: null }],
        suggested_level: 'junior',
        target_level: 'junior',
        roadmap_id: null,
        created_at: new Date().toISOString(),
      };
      state.goals = [seededGoal];
      const built = buildDraftRoadmap(seededGoal);
      const lockedNow = new Date().toISOString();
      built.detail.status = 'locked';
      built.detail.is_focus = true;
      built.detail.version_state = 'locked';
      built.detail.locked_at = lockedNow;
      built.summary.status = 'locked';
      built.summary.is_focus = true;
      built.summary.current_version_id = built.detail.version_id;
      built.summary.current_version_no = 1;
      built.summary.draft_version_no = null;
      built.summary.has_open_draft = false;
      built.summary.locked_at = lockedNow;
      seededGoal.roadmap_id = built.summary.id;
      state.versions.get(built.summary.id)[0].state = 'locked';
      state.versions.get(built.summary.id)[0].locked_at = lockedNow;
      state.roadmaps = [built];
      buildDailyPlanForRoadmap(built, 2);
      state.progressHistory = [
        {
          id: '80000000-0000-4000-8000-000000000001',
          occurred_at: lockedNow,
          skill_id: SKILL_HTTP_ID,
          career_level: 'junior',
          event: 'state_change',
          from_state: 'not_started',
          to_state: 'learning',
          reason: 'Started Day 1 HTTP & REST API Design Fundamentals.',
          source: null,
          source_id: null,
          source_attempt_id: null,
        },
      ];
    }
    updateProfileCompleteness();
    sendJson(res, 200, { ok: true });
    return;
  }

  if (pathname === '/__e2e/config' && method === 'PATCH') {
    const body = await readBody(req);
    state.config = { ...state.config, ...body };
    sendJson(res, 200, { ok: true, config: state.config });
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

  if (state.config.delayMs > 0 && pathname.startsWith('/api/v1/')) {
    await sleep(state.config.delayMs);
  }

  // ─── Minimal Supabase Auth Endpoints ──────────────────────────
  if (pathname === '/auth/v1/user' && method === 'GET') {
    const authHeader = String(req.headers.authorization ?? '');
    if (
      !authHeader ||
      authHeader === 'Bearer e2e-local-anon-key-not-secret'
    ) {
      sendJson(res, 401, { message: 'Auth session missing!' });
      return;
    }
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
    if (body.email === 'existing@example.com') {
      sendJson(res, 409, {
        success: false,
        error: {
          code: 'CONTACT_ALREADY_REGISTERED',
          message: 'This email is already registered.',
        },
      });
      return;
    }
    if (typeof body.email === 'string' && body.email.trim()) {
      state.user.email = body.email.trim().toLowerCase();
      state.userMetadata.contact_email = state.user.email;
    }
    if (typeof body.phone === 'string' && body.phone.trim()) {
      state.user.phone = body.phone.trim();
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

  if (pathname === '/api/v1/auth/resend-verification' && method === 'POST') {
    const body = await readBody(req);
    sendJson(res, 200, {
      success: true,
      data: {
        verification_channel: body.channel === 'phone' ? 'phone' : 'email',
        contact_masked: body.channel === 'phone' ? '+88017***' : 'l***@example.com',
        expires_in_seconds: 600,
        resend_available_at: new Date(Date.now() + 60_000).toISOString(),
      },
    });
    return;
  }

  if (
    (pathname === '/api/v1/auth/verify-email' ||
      pathname === '/api/v1/auth/verify-phone') &&
    method === 'POST'
  ) {
    const body = await readBody(req);
    state.calls.epA02.push(body);
    if (body.code === '000000') {
      sendJson(res, 422, {
        success: false,
        error: {
          code: 'VERIFICATION_CODE_INVALID',
          message: 'Invalid verification code.',
        },
      });
      return;
    }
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
    const body = await readBody(req);
    if (body.identifier === 'locked@example.com') {
      sendJson(
        res,
        423,
        {
          success: false,
          error: {
            code: 'ACCOUNT_LOCKED',
            message: 'Too many failed login attempts. Try again later.',
            retryable: true,
            retryAfterSeconds: 900,
          },
        },
        { 'Retry-After': '900' },
      );
      return;
    }
    if (body.password === 'WrongPass123!') {
      sendJson(res, 401, {
        success: false,
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid credentials.',
        },
      });
      return;
    }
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

  if (pathname === '/api/v1/auth/logout' && method === 'POST') {
    sendJson(res, 200, { success: true, data: { logged_out: true } });
    return;
  }

  if (pathname === '/api/v1/auth/refresh' && method === 'POST') {
    const accessToken = makeTestJwt(state.user.id, state.user.email);
    sendJson(res, 200, {
      success: true,
      data: {
        access_token: accessToken,
        refresh_token: 'e2e-refresh-token-rotated',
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

  if (pathname === '/api/v1/auth/forgot-password' && method === 'POST') {
    sendJson(res, 202, {
      success: true,
      data: { message: 'If the account exists, a code was sent.' },
    });
    return;
  }

  if (pathname === '/api/v1/auth/reset-password' && method === 'POST') {
    sendJson(res, 200, {
      success: true,
      data: { password_reset: true, account_ready_for_signin: true },
    });
    return;
  }

  if (pathname === '/api/v1/auth/me' && method === 'GET') {
    const focusRm = state.roadmaps.find(
      (r) => r.summary.status === 'locked' && r.summary.is_focus,
    );
    sendJson(res, 200, {
      success: true,
      data: {
        user: state.user,
        profile_complete: state.profile.profile_complete,
        focus_roadmap_id: focusRm ? focusRm.summary.id : null,
        effective_access: state.effectiveAccess,
        verified_contact_required: false,
        can_delete_account: true,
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
      state.profile.existing_skills = body.existing_skills.map((item, idx) => {
        const label =
          typeof item === 'string'
            ? item
            : typeof item?.name === 'string'
              ? item.name
              : `Skill ${idx + 1}`;
        return {
          skill_id: `20000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
          name: label,
          alias_resolved: true,
          learning_state: 'learning',
          source: 'self_reported',
        };
      });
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
    const goalText = String(body.goal_text ?? 'Backend developer').trim();
    if (state.config.goalFailOnce === 'timeout') {
      state.config.goalFailOnce = null;
      sendJson(res, 504, {
        success: false,
        error: {
          code: 'AI_TIMEOUT',
          message: 'Goal analysis timed out. Your input has been preserved.',
          retryable: true,
        },
      });
      return;
    }
    if (/\bchef\b/i.test(goalText)) {
      sendJson(res, 422, {
        success: false,
        error: {
          code: 'OUT_OF_SCOPE_GOAL',
          message: 'Only technology career goals are supported in MVP.',
          retryable: false,
        },
      });
      return;
    }
    const isClarifying =
      state.config.clarifyAmbiguousGoals && /something in tech/i.test(goalText);
    const goal = {
      id: crypto.randomUUID(),
      goal_text: goalText,
      status: isClarifying ? 'clarifying' : 'awaiting_confirmation',
      clarification_round: isClarifying ? 1 : 0,
      clarification_question: isClarifying
        ? 'Do you want to focus on backend services or frontend interfaces?'
        : null,
      proposed_role: isClarifying ? null : CANONICAL_ROLES[0],
      alternative_roles: isClarifying
        ? []
        : [
            { ...CANONICAL_ROLES[1], rationale: null },
            { ...CANONICAL_ROLES[2], rationale: null },
          ],
      suggested_level: isClarifying ? null : state.config.suggestedLevel,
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
    /^\/api\/v1\/career\/goals\/([^/]+)\/(?:clarifications|clarify)$/,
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

  if (goalMatch && method === 'DELETE') {
    const goalId = goalMatch[1];
    state.calls.epC07.push({ id: goalId });
    const found = state.goals.find((g) => g.id === goalId);
    if (!found) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Goal not found' },
      });
      return;
    }
    found.status = 'discontinued';
    let archivedRoadmapId = null;
    let newFocusRoadmapId = null;
    if (found.roadmap_id) {
      const rm = state.roadmaps.find((r) => r.summary.id === found.roadmap_id);
      if (rm && rm.summary.status !== 'archived') {
        const wasFocus = rm.summary.is_focus;
        rm.summary.status = 'archived';
        rm.summary.is_focus = false;
        rm.summary.archived_at = new Date().toISOString();
        rm.detail.status = 'archived';
        rm.detail.is_focus = false;
        archivedRoadmapId = rm.summary.id;
        if (wasFocus) {
          const replacement = state.roadmaps.find(
            (r) => r.summary.status === 'locked' && r.summary.id !== rm.summary.id,
          );
          if (replacement) {
            replacement.summary.is_focus = true;
            replacement.detail.is_focus = true;
            newFocusRoadmapId = replacement.summary.id;
          }
        }
      }
    }
    updateProfileCompleteness();
    sendJson(res, 200, {
      success: true,
      data: {
        id: found.id,
        status: 'discontinued',
        archived_roadmap_id: archivedRoadmapId,
        new_focus_roadmap_id: newFocusRoadmapId,
      },
    });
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

  // ─── Roadmaps & Merges (EP-R01..EP-R15) ───────────────────────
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
      } else if (job.polls === 1 && job.kind === 'roadmap_generate') {
        job.status = 'preparing';
      } else {
        if (job.kind === 'roadmap_generate') {
          const goal = state.goals.find((g) => g.id === job.goalId);
          if (goal && !job.result_ref) {
            const built = buildDraftRoadmap(goal);
            goal.roadmap_id = built.summary.id;
            state.roadmaps.push(built);
            job.result_ref = { type: 'roadmap', id: built.summary.id };
          }
        } else if (job.onComplete && !job.result_ref) {
          job.result_ref = job.onComplete();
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

  const roadmapLockMatch = pathname.match(/^\/api\/v1\/roadmaps\/([^/]+)\/lock$/);
  if (roadmapLockMatch && method === 'POST') {
    const roadmapId = roadmapLockMatch[1];
    const body = await readBody(req);
    state.calls.epR05.push({ roadmapId, body });
    const found = state.roadmaps.find((r) => r.detail.id === roadmapId);
    if (!found) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Roadmap not found' },
      });
      return;
    }
    const now = new Date().toISOString();
    const anyExistingFocus = state.roadmaps.some(
      (r) => r.summary.status === 'locked' && r.summary.is_focus,
    );
    const becomeFocus = !anyExistingFocus;
    found.detail.status = 'locked';
    found.detail.version_state = 'locked';
    found.detail.is_focus = becomeFocus;
    found.detail.locked_at = now;
    found.summary.status = 'locked';
    found.summary.is_focus = becomeFocus;
    found.summary.current_version_id = found.detail.version_id;
    found.summary.current_version_no = found.detail.version_no;
    found.summary.draft_version_no = null;
    found.summary.has_open_draft = false;
    found.summary.locked_at = now;
    found.summary.updated_at = now;

    const vers = state.versions.get(roadmapId) ?? [];
    if (vers[0]) {
      vers[0].state = 'locked';
      vers[0].locked_at = now;
    }

    sendJson(res, 200, {
      success: true,
      data: {
        roadmap_id: roadmapId,
        status: 'locked',
        version_no: found.detail.version_no,
        current_version_id: found.detail.version_id,
        is_focus: becomeFocus,
        locked_at: now,
        next_step: 'confirm_learning_hours',
        preferred_daily_hours: state.profile.preferred_daily_hours ?? 2,
        size_guardrail: found.detail.size_guardrail,
      },
    });
    return;
  }

  const roadmapRevisionMatch = pathname.match(
    /^\/api\/v1\/roadmaps\/([^/]+)\/revision$/,
  );
  if (roadmapRevisionMatch && method === 'POST') {
    const roadmapId = roadmapRevisionMatch[1];
    const found = state.roadmaps.find((r) => r.detail.id === roadmapId);
    if (!found) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Roadmap not found' },
      });
      return;
    }
    const jobId = crypto.randomUUID();
    state.jobs.set(jobId, {
      job_id: jobId,
      kind: 'roadmap_revision',
      status: 'queued',
      polls: 0,
      held: false,
      failMode: null,
      result_ref: null,
      error: null,
      retryable: false,
      created_at: new Date().toISOString(),
      finished_at: null,
      onComplete: () => {
        found.detail.version_no += 1;
        found.summary.draft_version_no = found.detail.version_no;
        return { type: 'roadmap', id: roadmapId };
      },
    });
    sendJson(res, 202, {
      success: true,
      data: {
        job_id: jobId,
        kind: 'roadmap_revision',
        status: 'queued',
        poll_url: `/api/v1/jobs/${jobId}`,
        retry_after_seconds: 1,
      },
    });
    return;
  }

  const roadmapFocusMatch = pathname.match(
    /^\/api\/v1\/roadmaps\/([^/]+)\/focus$/,
  );
  if (roadmapFocusMatch && method === 'POST') {
    const roadmapId = roadmapFocusMatch[1];
    const found = state.roadmaps.find((r) => r.detail.id === roadmapId);
    if (!found) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Roadmap not found' },
      });
      return;
    }
    for (const r of state.roadmaps) {
      const isTarget = r.summary.id === roadmapId;
      r.summary.is_focus = isTarget;
      r.detail.is_focus = isTarget;
      const plan = state.dailyPlans.get(r.summary.id);
      if (plan) plan.is_focus = isTarget;
    }
    const existingPlan = state.dailyPlans.get(roadmapId);
    sendJson(res, 200, {
      success: true,
      data: {
        focus_roadmap_id: roadmapId,
        daily_plan: existingPlan
          ? {
              state: 'existing',
              plan_id: existingPlan.plan_id,
              requires_learning_hours: false,
            }
          : {
              state: 'missing',
              plan_id: null,
              requires_learning_hours: !state.profile.preferred_daily_hours,
            },
      },
    });
    return;
  }

  const roadmapArchiveMatch = pathname.match(
    /^\/api\/v1\/roadmaps\/([^/]+)\/archive$/,
  );
  if (roadmapArchiveMatch && method === 'POST') {
    const roadmapId = roadmapArchiveMatch[1];
    const found = state.roadmaps.find((r) => r.detail.id === roadmapId);
    if (!found) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Roadmap not found' },
      });
      return;
    }
    const wasFocus = found.summary.is_focus;
    found.summary.status = 'archived';
    found.summary.is_focus = false;
    found.summary.archived_at = new Date().toISOString();
    found.detail.status = 'archived';
    found.detail.is_focus = false;
    let newFocusId = null;
    if (wasFocus) {
      const nextFocus = state.roadmaps.find(
        (r) => r.summary.status === 'locked' && r.summary.id !== roadmapId,
      );
      if (nextFocus) {
        nextFocus.summary.is_focus = true;
        nextFocus.detail.is_focus = true;
        newFocusId = nextFocus.summary.id;
      }
    }
    sendJson(res, 200, {
      success: true,
      data: {
        archived_roadmap_id: roadmapId,
        status: 'archived',
        new_focus_roadmap_id: newFocusId,
      },
    });
    return;
  }

  const roadmapVersionsMatch = pathname.match(
    /^\/api\/v1\/roadmaps\/([^/]+)\/versions$/,
  );
  if (roadmapVersionsMatch && method === 'GET') {
    const roadmapId = roadmapVersionsMatch[1];
    const items = state.versions.get(roadmapId) ?? [];
    sendJson(res, 200, {
      success: true,
      data: items,
      meta: { limit: 50, next_cursor: null },
    });
    return;
  }

  const roadmapVersionNoMatch = pathname.match(
    /^\/api\/v1\/roadmaps\/([^/]+)\/versions\/([^/]+)$/,
  );
  if (roadmapVersionNoMatch && method === 'GET') {
    const found = state.roadmaps.find(
      (r) => r.detail.id === roadmapVersionNoMatch[1],
    );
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

  const roadmapMergesMatch = pathname.match(
    /^\/api\/v1\/roadmaps\/([^/]+)\/merges$/,
  );
  if (roadmapMergesMatch && method === 'GET') {
    const roadmapId = roadmapMergesMatch[1];
    const list = state.merges.get(roadmapId) ?? [];
    const statusFilter = url.searchParams.get('status');
    const summaries = list
      .filter((m) => !statusFilter || m.status === statusFilter)
      .map((m) => ({
        id: m.id,
        roadmap_id: m.roadmap_id,
        origin: m.origin,
        status: m.status,
        base_version_no: m.base_version_no,
        target_level: m.target_level,
        reason: m.reason,
        materially_large: m.size_impact.materially_large,
        undo_available: m.undo_available,
        created_at: m.created_at,
        accepted_at: m.accepted_at,
        rejected_at: m.rejected_at,
        undone_at: m.undone_at,
      }));
    sendJson(res, 200, {
      success: true,
      data: summaries,
      meta: { limit: 20, next_cursor: null },
    });
    return;
  }

  if (roadmapMergesMatch && method === 'POST') {
    const roadmapId = roadmapMergesMatch[1];
    const body = await readBody(req);
    const found = state.roadmaps.find((r) => r.detail.id === roadmapId);
    if (!found) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Roadmap not found' },
      });
      return;
    }
    const mergeId = crypto.randomUUID();
    const jobId = crypto.randomUUID();
    state.jobs.set(jobId, {
      job_id: jobId,
      kind: 'roadmap_merge',
      status: 'queued',
      polls: 0,
      held: false,
      failMode: null,
      result_ref: null,
      error: null,
      retryable: false,
      created_at: new Date().toISOString(),
      finished_at: null,
      onComplete: () => {
        const proposal = {
          id: mergeId,
          roadmap_id: roadmapId,
          origin: body.origin ?? 'user_request',
          status: 'proposed',
          base_version_id: found.detail.version_id,
          base_version_no: found.detail.version_no,
          result_version_id: null,
          target_level: body.target_level ?? found.detail.target_level,
          instruction: body.instruction ?? null,
          reason: 'Adds Docker containerization fundamentals requested by learner.',
          operations: [
            {
              id: crypto.randomUUID(),
              sort_order: 1,
              op: 'add_topic',
              item_id: null,
              lineage_id: crypto.randomUUID(),
              topic_id: crypto.randomUUID(),
              skill_id: SKILL_DOCKER_ID,
              title: 'Containerization with Docker',
              priority: 'supporting',
              reason: 'Supports local and staging service reproducibility.',
              payload: { phase_no: 1, estimated_effort_hours: 4 },
            },
          ],
          size_impact: {
            active_topics_before: found.detail.items.length,
            active_topics_after: found.detail.items.length + 1,
            before: found.detail.items.length,
            after: found.detail.items.length + 1,
            delta: 1,
            soft_limit: 45,
            materially_large: false,
            warning: null,
          },
          daily_plan_impact: {
            has_active_plan: state.dailyPlans.has(roadmapId),
            completed_days_unchanged: 0,
            future_days_affected: 1,
          },
          undo_available: false,
          created_at: new Date().toISOString(),
          accepted_at: null,
          rejected_at: null,
          undone_at: null,
          undo_window_closed_at: null,
        };
        const existing = state.merges.get(roadmapId) ?? [];
        existing.unshift(proposal);
        state.merges.set(roadmapId, existing);
        found.summary.has_open_merge = true;
        return { type: 'roadmap_merge', id: mergeId };
      },
    });
    sendJson(res, 202, {
      success: true,
      data: {
        job_id: jobId,
        kind: 'roadmap_merge',
        status: 'queued',
        poll_url: `/api/v1/jobs/${jobId}`,
        retry_after_seconds: 1,
      },
    });
    return;
  }

  const mergeUndoMatch = pathname.match(
    /^\/api\/v1\/roadmaps\/([^/]+)\/merges\/undo$/,
  );
  if (mergeUndoMatch && method === 'POST') {
    const roadmapId = mergeUndoMatch[1];
    const found = state.roadmaps.find((r) => r.detail.id === roadmapId);
    const list = state.merges.get(roadmapId) ?? [];
    const target = list.find((m) => m.status === 'accepted' && m.undo_available);
    if (!found || !target) {
      sendJson(res, 409, {
        success: false,
        error: { code: 'UNDO_NOT_AVAILABLE', message: 'Undo is not available.' },
      });
      return;
    }
    target.status = 'undone';
    target.undo_available = false;
    target.undone_at = new Date().toISOString();
    found.detail.version_no = target.base_version_no;
    found.summary.current_version_no = target.base_version_no;
    sendJson(res, 200, {
      success: true,
      data: {
        restored_version_no: target.base_version_no,
        merge_id: target.id,
        status: 'undone',
      },
    });
    return;
  }

  const mergeDetailMatch = pathname.match(
    /^\/api\/v1\/roadmaps\/([^/]+)\/merges\/([^/]+)$/,
  );
  if (mergeDetailMatch && method === 'GET') {
    const list = state.merges.get(mergeDetailMatch[1]) ?? [];
    const found = list.find((m) => m.id === mergeDetailMatch[2]);
    if (!found) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Merge not found' },
      });
      return;
    }
    sendJson(res, 200, { success: true, data: found });
    return;
  }

  const mergeAcceptMatch = pathname.match(
    /^\/api\/v1\/roadmaps\/([^/]+)\/merges\/([^/]+)\/accept$/,
  );
  if (mergeAcceptMatch && method === 'POST') {
    const roadmapId = mergeAcceptMatch[1];
    const mergeId = mergeAcceptMatch[2];
    const found = state.roadmaps.find((r) => r.detail.id === roadmapId);
    const list = state.merges.get(roadmapId) ?? [];
    const merge = list.find((m) => m.id === mergeId);
    if (!found || !merge) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Merge not found' },
      });
      return;
    }
    const now = new Date().toISOString();
    const newVersionNo = found.detail.version_no + 1;
    const newVersionId = crypto.randomUUID();
    merge.status = 'accepted';
    merge.accepted_at = now;
    merge.undo_available = true;
    merge.result_version_id = newVersionId;
    found.detail.version_no = newVersionNo;
    found.detail.version_id = newVersionId;
    found.summary.current_version_no = newVersionNo;
    found.summary.current_version_id = newVersionId;
    found.summary.has_open_merge = false;
    const vers = state.versions.get(roadmapId) ?? [];
    vers.unshift({
      id: newVersionId,
      version_no: newVersionNo,
      state: 'locked',
      created_by: 'merge',
      target_level: merge.target_level ?? found.detail.target_level,
      base_version_id: merge.base_version_id,
      merge_id: merge.id,
      stale: false,
      locked_at: now,
      superseded_at: null,
      created_at: now,
    });
    state.versions.set(roadmapId, vers);
    sendJson(res, 200, {
      success: true,
      data: {
        roadmap_id: roadmapId,
        merge_id: mergeId,
        new_version_no: newVersionNo,
        undo_available: true,
        daily_plan_reconciled: state.dailyPlans.has(roadmapId),
      },
    });
    return;
  }

  const mergeRejectMatch = pathname.match(
    /^\/api\/v1\/roadmaps\/([^/]+)\/merges\/([^/]+)\/reject$/,
  );
  if (mergeRejectMatch && method === 'POST') {
    const list = state.merges.get(mergeRejectMatch[1]) ?? [];
    const merge = list.find((m) => m.id === mergeRejectMatch[2]);
    if (!merge) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Merge not found' },
      });
      return;
    }
    const now = new Date().toISOString();
    merge.status = 'rejected';
    merge.rejected_at = now;
    sendJson(res, 200, {
      success: true,
      data: { merge_id: merge.id, status: 'rejected', rejected_at: now },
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

  // ─── Learning, Daily Plans & Today (EP-L01..EP-L07) ───────────
  if (pathname === '/api/v1/learning/daily-plan' && method === 'GET') {
    const requestedRoadmapId = url.searchParams.get('roadmap_id');
    const targetRm = requestedRoadmapId
      ? state.roadmaps.find((r) => r.summary.id === requestedRoadmapId)
      : state.roadmaps.find(
          (r) => r.summary.status === 'locked' && r.summary.is_focus,
        );
    if (!targetRm) {
      sendJson(res, 404, {
        success: false,
        error: {
          code: requestedRoadmapId ? 'RESOURCE_NOT_FOUND' : 'NO_FOCUS_ROADMAP',
          message: 'No focus roadmap selected.',
        },
      });
      return;
    }
    const plan = state.dailyPlans.get(targetRm.summary.id);
    if (!plan) {
      sendJson(res, 404, {
        success: false,
        error: {
          code: 'DAILY_PLAN_NOT_FOUND',
          message: 'Daily plan has not been created for this roadmap yet.',
        },
      });
      return;
    }
    sendJson(res, 200, {
      success: true,
      data: plan,
      meta: { limit: 20, next_cursor: null },
    });
    return;
  }

  if (pathname === '/api/v1/learning/daily-plans' && method === 'POST') {
    const body = await readBody(req);
    state.calls.epL02.push(body);
    const found = state.roadmaps.find((r) => r.summary.id === body.roadmap_id);
    if (!found) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Roadmap not found' },
      });
      return;
    }
    const hours = Number(body.hours_per_day);
    if (!Number.isFinite(hours) || hours < 0.5 || hours > 12 || !Number.isInteger(hours * 2)) {
      sendJson(res, 422, {
        success: false,
        error: {
          code: 'LEARNING_HOURS_REQUIRED',
          message: 'hours_per_day must be between 0.5 and 12 in 0.5-hour increments',
          details: [
            {
              field: 'hours_per_day',
              code: 'LEARNING_HOURS_REQUIRED',
              message: 'hours_per_day must be between 0.5 and 12 in 0.5-hour increments',
            },
          ],
        },
      });
      return;
    }
    state.profile.preferred_daily_hours = hours;
    const plan = buildDailyPlanForRoadmap(found, hours);
    sendJson(res, 201, { success: true, data: plan });
    return;
  }

  const planRebuildMatch = pathname.match(
    /^\/api\/v1\/learning\/daily-plans\/([^/]+)\/rebuild$/,
  );
  if (planRebuildMatch && method === 'POST') {
    const planId = planRebuildMatch[1];
    const body = await readBody(req);
    state.calls.epL03.push({ planId, body });
    const entry = Array.from(state.dailyPlans.entries()).find(
      ([, p]) => p.plan_id === planId,
    );
    if (!entry) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'DAILY_PLAN_NOT_FOUND', message: 'Plan not found' },
      });
      return;
    }
    const hours = Number(body.hours_per_day);
    if (!Number.isFinite(hours) || hours < 0.5 || hours > 12 || !Number.isInteger(hours * 2)) {
      sendJson(res, 422, {
        success: false,
        error: {
          code: 'LEARNING_HOURS_REQUIRED',
          message: 'hours_per_day must be between 0.5 and 12 in 0.5-hour increments',
        },
      });
      return;
    }
    const rm = state.roadmaps.find((r) => r.summary.id === entry[0]);
    state.profile.preferred_daily_hours = hours;
    const updated = buildDailyPlanForRoadmap(rm, hours);
    sendJson(res, 200, { success: true, data: updated });
    return;
  }

  if (pathname === '/api/v1/learning/today' && method === 'GET') {
    sendJson(res, 200, {
      success: true,
      data: computeTodayPayload(),
    });
    return;
  }

  if (pathname === '/api/v1/learning/topics' && method === 'GET') {
    sendJson(res, 200, {
      success: true,
      data: [
        {
          topic_id: TOPIC_HTTP_ID,
          title: 'HTTP & REST API Design Fundamentals',
          skill_id: SKILL_HTTP_ID,
          priority: 'core',
          career_level: 'junior',
          learning_state: 'learning',
          plan_day_no: 1,
        },
      ],
      meta: { limit: 20, next_cursor: null },
    });
    return;
  }

  const topicDetailMatch = pathname.match(/^\/api\/v1\/learning\/topics\/([^/]+)$/);
  if (topicDetailMatch && method === 'GET') {
    sendJson(res, 200, {
      success: true,
      data: buildTopicDetail(topicDetailMatch[1], 'HTTP & REST API Design Fundamentals'),
    });
    return;
  }

  if (pathname === '/api/v1/learning/resources' && method === 'GET') {
    sendJson(res, 200, {
      success: true,
      data: [
        {
          id: '90000000-0000-4000-8000-000000000001',
          title: 'HTTP Overview — MDN Web Docs',
          publisher: 'MDN Web Docs',
          url: 'https://developer.mozilla.org/en-US/docs/Web/HTTP/Overview',
          resource_type: 'official_docs',
          retrieved_at: '2026-11-20T00:00:00.000Z',
        },
        {
          id: '90000000-0000-4000-8000-000000000002',
          title: 'RFC 9110 — HTTP Semantics',
          publisher: 'IETF',
          url: 'https://www.rfc-editor.org/rfc/rfc9110',
          resource_type: 'standard',
          retrieved_at: '2026-11-20T00:00:00.000Z',
        },
      ],
      meta: { limit: 20, next_cursor: null },
    });
    return;
  }

  // ─── Quiz & Practice Review (EP-Q01..EP-Q07, EP-PR01..EP-PR03) ─
  if (pathname === '/api/v1/quiz/generate' && method === 'POST') {
    const body = await readBody(req);
    state.calls.epQ01.push(body);
    const focusRm = state.roadmaps.find(
      (r) => r.summary.status === 'locked' && r.summary.is_focus,
    );
    const roadmapId = focusRm?.summary.id ?? state.roadmaps[0]?.summary.id ?? null;
    const record = buildQuizAttempt(body.daily_plan_item_id, roadmapId, 1);
    sendJson(res, 201, { success: true, data: record.attempt });
    return;
  }

  const quizStartMatch = pathname.match(/^\/api\/v1\/quiz\/([^/]+)\/start$/);
  if (quizStartMatch && method === 'POST') {
    const record = state.quizzes.get(quizStartMatch[1]);
    if (!record) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Quiz attempt not found' },
      });
      return;
    }
    if (record.attempt.status === 'generated') {
      record.attempt.status = 'started';
    }
    // Starting a quiz closes open merge undo windows on that roadmap (PRD §21)
    if (record.roadmapId) {
      const merges = state.merges.get(record.roadmapId) ?? [];
      for (const m of merges) {
        if (m.undo_available) {
          m.undo_available = false;
          m.undo_window_closed_at = new Date().toISOString();
        }
      }
      const plan = state.dailyPlans.get(record.roadmapId);
      if (plan) {
        for (const d of plan.days) {
          if (
            d.status === 'pending' &&
            d.topics.some((t) => t.plan_item_id === record.planItemId)
          ) {
            d.status = 'in_progress';
          }
        }
      }
    }
    sendJson(res, 200, { success: true, data: record.attempt });
    return;
  }

  const quizAnswersMatch = pathname.match(/^\/api\/v1\/quiz\/([^/]+)\/answers$/);
  if (quizAnswersMatch && method === 'PATCH') {
    const record = state.quizzes.get(quizAnswersMatch[1]);
    const body = await readBody(req);
    state.calls.epQ04.push({ attemptId: quizAnswersMatch[1], body });
    if (state.config.quizAutosaveFailOnce) {
      state.config.quizAutosaveFailOnce = false;
      sendJson(res, 503, {
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Temporary network interruption while saving draft.',
          retryable: true,
        },
      });
      return;
    }
    if (!record) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Quiz attempt not found' },
      });
      return;
    }
    const incoming = Array.isArray(body.answers) ? body.answers : [];
    const byId = new Map(
      record.attempt.saved_answers.map((a) => [a.question_id, a]),
    );
    for (const ans of incoming) {
      if (ans.clear) {
        byId.delete(ans.question_id);
      } else {
        byId.set(ans.question_id, {
          question_id: ans.question_id,
          selected_option_id: ans.selected_option_id ?? null,
          text: ans.text ?? null,
          i_dont_know: Boolean(ans.i_dont_know),
        });
      }
    }
    record.attempt.saved_answers = Array.from(byId.values());
    sendJson(res, 200, {
      success: true,
      data: {
        saved: incoming.length,
        saved_at: new Date().toISOString(),
      },
    });
    return;
  }

  const quizSubmitMatch = pathname.match(/^\/api\/v1\/quiz\/([^/]+)\/submit$/);
  if (quizSubmitMatch && method === 'POST') {
    const record = state.quizzes.get(quizSubmitMatch[1]);
    const body = await readBody(req);
    state.calls.epQ05.push({ attemptId: quizSubmitMatch[1], body });
    if (!record) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Quiz attempt not found' },
      });
      return;
    }
    const byId = new Map(
      record.attempt.saved_answers.map((a) => [a.question_id, a]),
    );
    if (Array.isArray(body.answers)) {
      for (const ans of body.answers) {
        byId.set(ans.question_id, {
          question_id: ans.question_id,
          selected_option_id: ans.selected_option_id ?? null,
          text: ans.text ?? null,
          i_dont_know: Boolean(ans.i_dont_know),
        });
      }
      record.attempt.saved_answers = Array.from(byId.values());
    }
    const answeredCount = record.attempt.questions.filter((q) => {
      const a = byId.get(q.question_id);
      if (!a) return false;
      return Boolean(
        a.i_dont_know ||
          (a.selected_option_id && a.selected_option_id.trim()) ||
          (a.text && a.text.trim()),
      );
    }).length;
    if (answeredCount === 0) {
      sendJson(res, 422, {
        success: false,
        error: {
          code: 'NO_ANSWERS_SUBMITTED',
          message: 'Please answer at least one question before submitting.',
        },
      });
      return;
    }
    if (
      answeredCount < record.attempt.questions.length &&
      body.confirm_unanswered !== true
    ) {
      sendJson(res, 422, {
        success: false,
        error: {
          code: 'UNANSWERED_CONFIRMATION_REQUIRED',
          message: 'Confirm submission with unanswered questions.',
        },
      });
      return;
    }

    const now = new Date().toISOString();
    record.attempt.status = 'feedback_available';
    record.attempt.submitted_at = now;

    const correctMap = {
      '60000000-0000-4000-8000-000000000001': 'opt_201',
      '60000000-0000-4000-8000-000000000002': 'opt_idem',
    };
    let correctCount = 0;
    let mcqTotal = 0;
    const reviewId = crypto.randomUUID();
    const resultQuestions = record.attempt.questions.map((q) => {
      const ans = byId.get(q.question_id);
      if (q.type === 'mcq') {
        mcqTotal += 1;
        const correctOpt = correctMap[q.question_id];
        const chosen = ans?.i_dont_know ? null : (ans?.selected_option_id ?? null);
        const isCorrect = chosen === correctOpt;
        if (isCorrect) correctCount += 1;
        return {
          question_id: q.question_id,
          type: 'mcq',
          your_answer: chosen,
          correct_answer: correctOpt,
          is_correct: isCorrect,
          explanation:
            q.question_id.endsWith('1')
              ? '201 Created indicates a new resource was created by the request.'
              : 'Idempotency-Key allows safe client retries without duplicate mutations.',
          reportable: true,
        };
      }
      return {
        question_id: q.question_id,
        type: 'free_response',
        user_answer: ans?.i_dont_know ? null : (ans?.text ?? ''),
        explanation:
          'PUT replaces the target resource state idempotently, whereas unkeyed POST may append new state on each call.',
        practice_review_id: reviewId,
        review_status: 'reviewed',
        reportable: true,
      };
    });

    state.practiceReviews.set(reviewId, {
      id: reviewId,
      attemptId: record.attempt.attempt_id,
      question_id: '60000000-0000-4000-8000-000000000003',
      review_status: 'reviewed',
      performance_level: 'good',
      dimensions: {
        correctness: 'good',
        understanding: 'good',
        reasoning: 'partial',
      },
      strengths: ['Clearly contrasted PUT replacement semantics with POST creation.'],
      mistakes: [],
      weaknesses: ['Could mention how server-stored idempotency keys make POST safe on retry.'],
      improvement_recommendations: [
        'Compare RFC 9110 idempotent methods with application-layer Idempotency-Key headers.',
      ],
      evidence_eligible: true,
      reportable: true,
    });

    // Unlock next Daily Plan day
    let planDayUnlocked = false;
    let nextPlanDayNo = null;
    if (record.roadmapId) {
      const plan = state.dailyPlans.get(record.roadmapId);
      if (plan) {
        for (const d of plan.days) {
          if (
            d.status !== 'completed' &&
            d.topics.some((t) => t.plan_item_id === record.planItemId)
          ) {
            d.status = 'completed';
            d.completed_at = now;
            planDayUnlocked = true;
          }
        }
        plan.completed_days = plan.days.filter((d) => d.status === 'completed').length;
        const nextDay = plan.days.find((d) => d.status !== 'completed');
        plan.next_incomplete_day_no = nextDay ? nextDay.day_no : null;
        nextPlanDayNo = plan.next_incomplete_day_no;
      }
    }

    // Advance skill state learning -> practicing
    const httpSkill = state.progressSkills.find((s) => s.skill_id === SKILL_HTTP_ID);
    if (httpSkill) {
      httpSkill.learning_state = 'practicing';
      httpSkill.last_evidence_at = now;
      httpSkill.state_reason =
        'Demonstrated solid HTTP status and idempotency understanding in Day 1 practice.';
    }
    state.progressHistory.unshift({
      id: crypto.randomUUID(),
      occurred_at: now,
      skill_id: SKILL_HTTP_ID,
      career_level: record.attempt.career_level,
      event: 'state_change',
      from_state: 'learning',
      to_state: 'practicing',
      reason: 'Completed Day 1 practice quiz and AI Practice Review.',
      source: 'quiz_attempt',
      source_id: record.attempt.attempt_id,
      source_attempt_id: record.attempt.attempt_id,
    });

    record.result = {
      attempt_id: record.attempt.attempt_id,
      status: 'feedback_available',
      attempt_no: record.attempt.attempt_no,
      topic_title: record.attempt.topic_title,
      mcq_score: { correct: correctCount, total: mcqTotal },
      performance_level: 'good',
      questions: resultQuestions,
      improvement_recommendations: [
        'Review RFC 9110 idempotency guarantees before starting Day 2.',
      ],
      progress_change: {
        skill_id: SKILL_HTTP_ID,
        career_level: record.attempt.career_level,
        from: 'learning',
        to: 'practicing',
        reason: 'Completed Day 1 practice quiz and AI Practice Review.',
      },
      retry_available: record.attempt.attempt_no < 2,
    };

    sendJson(res, 200, {
      success: true,
      data: {
        attempt_id: record.attempt.attempt_id,
        status: 'feedback_available',
        mcq_score: { correct: correctCount, total: mcqTotal },
        plan_day_unlocked: planDayUnlocked,
        next_plan_day_no: nextPlanDayNo,
        review_job_id: null,
      },
    });
    return;
  }

  const quizResultMatch = pathname.match(/^\/api\/v1\/quiz\/([^/]+)\/result$/);
  if (quizResultMatch && method === 'GET') {
    const record = state.quizzes.get(quizResultMatch[1]);
    if (!record || !record.result) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Result not found' },
      });
      return;
    }
    sendJson(res, 200, { success: true, data: record.result });
    return;
  }

  const quizRetryMatch = pathname.match(/^\/api\/v1\/quiz\/([^/]+)\/retry$/);
  if (quizRetryMatch && method === 'POST') {
    const prior = state.quizzes.get(quizRetryMatch[1]);
    if (!prior) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Quiz attempt not found' },
      });
      return;
    }
    if (prior.attempt.attempt_no >= 2) {
      sendJson(res, 409, {
        success: false,
        error: {
          code: 'RETRY_LIMIT_REACHED',
          message: 'Only one retry is allowed per daily plan item.',
        },
      });
      return;
    }
    const nextRecord = buildQuizAttempt(prior.planItemId, prior.roadmapId, 2);
    sendJson(res, 201, { success: true, data: nextRecord.attempt });
    return;
  }

  const quizGetMatch = pathname.match(/^\/api\/v1\/quiz\/([^/]+)$/);
  if (quizGetMatch && method === 'GET') {
    const record = state.quizzes.get(quizGetMatch[1]);
    if (!record) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Quiz attempt not found' },
      });
      return;
    }
    sendJson(res, 200, { success: true, data: record.attempt });
    return;
  }

  if (pathname === '/api/v1/practice-review' && method === 'GET') {
    const attemptId = url.searchParams.get('quiz_attempt_id');
    const items = Array.from(state.practiceReviews.values())
      .filter((r) => !attemptId || r.attemptId === attemptId)
      .map((r) => ({
        id: r.id,
        question_id: r.question_id,
        review_status: r.review_status,
        performance_level: r.performance_level,
      }));
    sendJson(res, 200, { success: true, data: items });
    return;
  }

  const prFeedbackMatch = pathname.match(
    /^\/api\/v1\/practice-review\/([^/]+)\/feedback$/,
  );
  if (prFeedbackMatch && method === 'GET') {
    const found = state.practiceReviews.get(prFeedbackMatch[1]);
    if (!found) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Review not found' },
      });
      return;
    }
    const { attemptId: _omit, ...dto } = found;
    void _omit;
    sendJson(res, 200, { success: true, data: dto });
    return;
  }

  const prRetryMatch = pathname.match(
    /^\/api\/v1\/practice-review\/([^/]+)\/review$/,
  );
  if (prRetryMatch && method === 'POST') {
    const found = state.practiceReviews.get(prRetryMatch[1]);
    if (!found) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Review not found' },
      });
      return;
    }
    found.review_status = 'reviewed';
    const { attemptId: _omit, ...dto } = found;
    void _omit;
    sendJson(res, 200, { success: true, data: dto });
    return;
  }

  // ─── Progress (EP-G01..EP-G03) ────────────────────────────────
  if (pathname === '/api/v1/progress' && method === 'GET') {
    const roadmapFilter = url.searchParams.get('roadmap_id');
    const levelFilter = url.searchParams.get('career_level');
    const stateFilter = url.searchParams.get('learning_state');
    const focusRm = state.roadmaps.find(
      (r) => r.summary.status === 'locked' && r.summary.is_focus,
    );
    const activeRmId = roadmapFilter || focusRm?.summary.id || null;
    const plan = activeRmId ? state.dailyPlans.get(activeRmId) : null;
    const filteredSkills = state.progressSkills.filter((s) => {
      if (
        roadmapFilter &&
        !s.shared_with_roadmap_ids.includes(roadmapFilter)
      ) {
        return false;
      }
      if (levelFilter && s.career_level !== levelFilter) return false;
      if (stateFilter && s.learning_state !== stateFilter) return false;
      return true;
    });

    sendJson(res, 200, {
      success: true,
      data: {
        roadmap_id: activeRmId,
        career_level:
          levelFilter || focusRm?.detail.target_level || 'junior',
        roadmap_progress: {
          items_total: plan ? plan.total_days : 0,
          items_completed: plan ? plan.completed_days : 0,
        },
        skills: filteredSkills,
        weak_areas: state.progressWeakAreas,
      },
      meta: { limit: 20, next_cursor: null },
    });
    return;
  }

  if (pathname === '/api/v1/progress/history' && method === 'GET') {
    const skillFilter = url.searchParams.get('skill_id');
    const items = state.progressHistory.filter(
      (h) => !skillFilter || h.skill_id === skillFilter,
    );
    sendJson(res, 200, {
      success: true,
      data: items,
      meta: { limit: 20, next_cursor: null },
    });
    return;
  }

  const skillDetailMatch = pathname.match(
    /^\/api\/v1\/progress\/skills\/([^/]+)$/,
  );
  if (skillDetailMatch && method === 'GET') {
    const skillId = skillDetailMatch[1];
    const found = state.progressSkills.find((s) => s.skill_id === skillId);
    if (!found) {
      sendJson(res, 404, {
        success: false,
        error: { code: 'RESOURCE_NOT_FOUND', message: 'Skill not found' },
      });
      return;
    }
    sendJson(res, 200, {
      success: true,
      data: {
        skill_id: found.skill_id,
        name: found.name,
        levels: [
          {
            career_level: found.career_level,
            learning_state: found.learning_state,
            state_reason: found.state_reason,
            last_evidence_at: found.last_evidence_at,
            evidence_summary: {
              count: found.last_evidence_at ? 2 : 0,
              quiz_attempts: found.last_evidence_at ? 1 : 0,
              practice_reviews: found.last_evidence_at ? 1 : 0,
              retry_improved: null,
            },
            roadmap_requirements: found.shared_with_roadmap_ids.map((rmId) => ({
              roadmap_id: rmId,
              required_depth: `${found.career_level} production fundamentals`,
            })),
          },
        ],
      },
    });
    return;
  }

  // ─── AI Mentor (EP-M01..EP-M04) ───────────────────────────────
  if (pathname === '/api/v1/mentor/conversations' && method === 'GET') {
    sendJson(res, 200, {
      success: true,
      data: state.mentorConversations,
      meta: { limit: 20, next_cursor: null },
    });
    return;
  }

  if (pathname === '/api/v1/mentor/conversations' && method === 'POST') {
    const body = await readBody(req);
    state.calls.epM01.push(body);
    const focusRm = state.roadmaps.find(
      (r) => r.summary.status === 'locked' && r.summary.is_focus,
    );
    const contextType = body.context_type ?? 'general';
    const conv = {
      id: crypto.randomUUID(),
      context_type: contextType,
      roadmap_id: contextType === 'focus_roadmap' ? (focusRm?.summary.id ?? null) : null,
      topic_id: contextType === 'topic' ? (body.topic_id ?? TOPIC_HTTP_ID) : null,
      title:
        contextType === 'focus_roadmap'
          ? `${focusRm?.summary.role_name ?? 'Backend Development'} Guidance`
          : contextType === 'topic'
            ? 'HTTP & REST API Design Q&A'
            : 'Career Mentor Chat',
      created_at: new Date().toISOString(),
    };
    state.mentorConversations.unshift(conv);
    state.mentorMessages.set(conv.id, []);
    sendJson(res, 201, { success: true, data: conv });
    return;
  }

  if (pathname === '/api/v1/mentor/history' && method === 'GET') {
    const convId = url.searchParams.get('conversation_id') ?? '';
    const msgs = state.mentorMessages.get(convId) ?? [];
    sendJson(res, 200, {
      success: true,
      data: msgs,
      meta: { limit: 20, next_cursor: null },
    });
    return;
  }

  if (pathname === '/api/v1/mentor/messages' && method === 'POST') {
    const body = await readBody(req);
    state.calls.epM03.push(body);
    if (state.config.mentorFailOnce) {
      state.config.mentorFailOnce = false;
      sendJson(res, 504, {
        success: false,
        error: {
          code: 'AI_TIMEOUT',
          message: 'AI Mentor timed out. Your message can be retried safely.',
          retryable: true,
        },
      });
      return;
    }
    const convId = String(body.conversation_id ?? '');
    const clientMsgId = String(body.client_message_id ?? '');
    const replayKey = `${convId}:${clientMsgId}`;
    if (state.mentorClientMsgMap.has(replayKey)) {
      sendJson(res, 201, {
        success: true,
        data: state.mentorClientMsgMap.get(replayKey),
      });
      return;
    }
    const content = String(body.content ?? '').trim();
    const now = new Date().toISOString();
    const userMsg = {
      id: crypto.randomUUID(),
      role: 'user',
      content,
      language: /[\u0980-\u09FF]/.test(content) ? 'bn' : 'en',
      created_at: now,
    };
    const isClaim = /\bi studied\b|পড়েছি|শিখেছি/i.test(content);
    const isDistress = /\bhopeless\b|i want to give up on life/i.test(content);
    const assistantMsg = {
      id: crypto.randomUUID(),
      role: 'assistant',
      content: isDistress
        ? 'আপনি একা নন। অনুগ্রহ করে একজন বিশ্বস্ত মানুষ বা মানসিক স্বাস্থ্য সহায়তা সেবার সাথে কথা বলুন। (You are not alone — please reach out to trusted support.)'
        : /[\u0980-\u09FF]/.test(content)
          ? 'HTTP `Idempotency-Key` ব্যবহার করলে ধীরগতির নেটওয়ার্কে পুনরায় রিকোয়েস্ট পাঠালেও ডুপ্লিকেট ডেটা তৈরি হয় না।'
          : 'Using an `Idempotency-Key` header ensures that retrying a request over a slow connection safely replays the original outcome without duplicating data.',
      language: /[\u0980-\u09FF]/.test(content) ? 'bn' : 'en',
      created_at: new Date(Date.now() + 50).toISOString(),
    };
    const list = state.mentorMessages.get(convId) ?? [];
    list.push(userMsg, assistantMsg);
    state.mentorMessages.set(convId, list);
    const responsePayload = {
      user_message_id: userMsg.id,
      assistant_message: assistantMsg,
      safety_mode: isDistress,
      learning_claim_recorded: isClaim,
    };
    state.mentorClientMsgMap.set(replayKey, responsePayload);
    sendJson(res, 201, { success: true, data: responsePayload });
    return;
  }

  // ─── Technology Updates (EP-T01) & Feedback (EP-F01..EP-F02) ──
  if (pathname === '/api/v1/technology-updates' && method === 'GET') {
    state.calls.epT01.push({ at: Date.now() });
    if (!state.effectiveAccess.technology_update) {
      sendJson(res, 403, {
        success: false,
        error: {
          code: 'FEATURE_DISABLED',
          message: 'Daily technology updates are disabled for this account.',
        },
      });
      return;
    }
    sendJson(res, 200, {
      success: true,
      data: {
        today_state: 'no_important_changes',
        generation_pending: false,
        items: [],
      },
      meta: { limit: 20, next_cursor: null },
    });
    return;
  }

  if (pathname === '/api/v1/ratings' && method === 'POST') {
    const body = await readBody(req);
    const targetType = String(body.target_type ?? '');
    const targetId = String(body.target_id ?? '');
    const score = Number(body.score ?? 5);
    state.ratings.set(`${targetType}:${targetId}`, score);
    sendJson(res, 200, {
      success: true,
      data: {
        target_type: targetType,
        target_id: targetId,
        score,
      },
    });
    return;
  }

  if (pathname === '/api/v1/reports' && method === 'POST') {
    const body = await readBody(req);
    const key = `${body.target_type}:${body.target_id}`;
    if (state.reports.has(key)) {
      sendJson(res, 409, {
        success: false,
        error: {
          code: 'REPORT_ALREADY_SUBMITTED',
          message: 'You have already submitted a report for this item.',
        },
      });
      return;
    }
    state.reports.add(key);
    sendJson(res, 201, {
      success: true,
      data: {
        report_id: crypto.randomUUID(),
        status: 'received',
      },
    });
    return;
  }

  if (pathname === '/api/v1/account/deletion-requests/current' && method === 'GET') {
    sendJson(res, 404, {
      success: false,
      error: {
        code: 'DELETION_REQUEST_NOT_FOUND',
        message: 'No active account deletion request found.',
      },
    });
    return;
  }

  // ─── Admin Console Synthetic C05 Fixtures (EP-AD01..EP-AD08) ──
  if (pathname === '/api/v1/admin/usage' && method === 'GET') {
    const todayIso = new Date().toISOString().slice(0, 10);
    const groupBy = url.searchParams.get('group_by') || 'day';
    const byDay = [
      {
        day: todayIso,
        requests: 42,
        failures: 1,
        fallbacks_used: 0,
        input_units: 18400,
        output_units: 9200,
        estimated_cost_usd: 0.14,
      },
    ];
    const byFeature = [
      { feature_key: 'roadmap_generator', requests: 18, estimated_cost_usd: 0.08 },
      { feature_key: 'ai_mentor', requests: 24, estimated_cost_usd: 0.06 },
    ];
    const byProvider = [
      { provider_id: 'gemini', requests: 42, estimated_cost_usd: 0.14 },
    ];
    const buckets =
      groupBy === 'feature'
        ? byFeature.map((f) => ({
            key: f.feature_key,
            requests: f.requests,
            estimated_cost_usd: f.estimated_cost_usd,
            failures: null,
            fallbacks_used: null,
            input_units: null,
            output_units: null,
          }))
        : groupBy === 'provider'
          ? byProvider.map((p) => ({
              key: p.provider_id,
              requests: p.requests,
              estimated_cost_usd: p.estimated_cost_usd,
              failures: null,
              fallbacks_used: null,
              input_units: null,
              output_units: null,
            }))
          : byDay.map((d) => ({
              key: d.day,
              requests: d.requests,
              estimated_cost_usd: d.estimated_cost_usd,
              failures: d.failures,
              fallbacks_used: d.fallbacks_used,
              input_units: d.input_units,
              output_units: d.output_units,
            }));
    sendJson(res, 200, {
      success: true,
      data: {
        range: { from: todayIso, to: todayIso },
        series: { group_by: groupBy, buckets },
        users: { total: 128, active_last_7_days: 47 },
        counts: {
          roadmaps_locked: 64,
          quizzes_submitted: 215,
          mentor_messages: 412,
          technology_updates_generated: 0,
        },
        ai: {
          requests: 42,
          failures: 1,
          fallbacks_used: 0,
          usage_units: { input: 18400, output: 9200 },
          estimated_cost_usd: 0.14,
          by_day: byDay,
          by_feature: byFeature,
          by_provider: byProvider,
        },
      },
    });
    return;
  }

  if (pathname === '/api/v1/admin/users' && method === 'GET') {
    const nowIso = new Date().toISOString();
    sendJson(res, 200, {
      success: true,
      data: {
        items: [
          {
            id: USER_ID,
            email: 'learner@example.com',
            phone: null,
            contact_masked: 'l*****r@example.com',
            status: 'active',
            created_at: nowIso,
            last_active_at: nowIso,
            roadmap_count: 1,
            technology_update_enabled: false,
          },
          {
            id: 'bbbbbbbb-2222-4222-8222-222222222222',
            email: 'suspended@example.com',
            phone: null,
            contact_masked: 's*******d@example.com',
            status: 'suspended',
            created_at: nowIso,
            last_active_at: null,
            roadmap_count: 0,
            technology_update_enabled: false,
          },
        ],
        meta: { limit: 20, next_cursor: null },
      },
      meta: { limit: 20, next_cursor: null },
    });
    return;
  }

  if (pathname.startsWith('/api/v1/admin/users/') && method === 'GET') {
    const targetId = pathname.split('/')[5] || USER_ID;
    const nowIso = new Date().toISOString();
    const featureKeys = [
      'roadmap_generator',
      'daily_plan',
      'quiz_practice',
      'ai_practice_review',
      'progress_tracking',
      'ai_mentor',
      'technology_update',
    ];
    sendJson(res, 200, {
      success: true,
      data: {
        id: targetId,
        email: targetId === USER_ID ? 'learner@example.com' : 'suspended@example.com',
        phone: null,
        contact_masked: targetId === USER_ID ? 'l*****r@example.com' : 's*******d@example.com',
        status: targetId === USER_ID ? 'active' : 'suspended',
        created_at: nowIso,
        last_active_at: nowIso,
        roadmap_count: 1,
        technology_update_enabled: false,
        counts: {
          roadmaps: 1,
          quizzes_submitted: 4,
          mentor_messages: 12,
          ai_requests: 19,
        },
        feature_access: featureKeys.map((k) => ({
          feature_key: k,
          global_enabled: k !== 'technology_update',
          user_override: null,
          effective: k !== 'technology_update',
        })),
      },
    });
    return;
  }

  if (pathname === '/api/v1/admin/features' && method === 'GET') {
    const nowIso = new Date().toISOString();
    const featureKeys = [
      'roadmap_generator',
      'daily_plan',
      'quiz_practice',
      'ai_practice_review',
      'progress_tracking',
      'ai_mentor',
      'technology_update',
    ];
    sendJson(res, 200, {
      success: true,
      data: featureKeys.map((k) => ({
        feature_key: k,
        enabled: k !== 'technology_update',
        updated_at: nowIso,
        updated_by: '99999999-9999-4999-8999-999999999999',
      })),
    });
    return;
  }

  if (pathname === '/api/v1/admin/audit-logs' && method === 'GET') {
    const nowIso = new Date().toISOString();
    sendJson(res, 200, {
      success: true,
      data: {
        items: [
          {
            id: '88888888-8888-4888-8888-888888888881',
            actor_id: '99999999-9999-4999-8999-999999999999',
            action: 'feature_control.updated',
            target_type: 'feature_control',
            target_id: 'technology_update',
            before: { enabled: false },
            after: { enabled: false },
            request_id: 'req_audit_001',
            created_at: nowIso,
          },
        ],
        meta: { limit: 20, next_cursor: null },
      },
      meta: { limit: 20, next_cursor: null },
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
