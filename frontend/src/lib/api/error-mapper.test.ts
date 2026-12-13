import { describe, it, expect } from "vitest";
import { ApiError, NetworkError, UnauthorizedError } from "@/lib/api/client";
import {
  localizeMappedError,
  mapActionResult,
  mapApiError,
  mappedApiErrorSource,
  preserveInput,
  rawApiError,
  resolveApiError,
  resolveFieldError,
  toActionFailure,
} from "@/lib/api/error-mapper";
import { bn } from "@/lib/i18n/messages/bn";
import { en } from "@/lib/i18n/messages/en";

describe("M05 curated error codes", () => {
  const cases: Array<[string, number, RegExp, string]> = [
    ["OUT_OF_SCOPE_GOAL", 422, /technology careers only/i, "warning"],
    ["CLARIFICATION_LIMIT_REACHED", 409, /clarification limit/i, "info"],
    ["GOAL_ALREADY_CONFIRMED", 409, /already confirmed/i, "warning"],
    ["ROLE_MISMATCH", 422, /not one of the proposed/i, "error"],
    ["ROADMAP_LIMIT_REACHED", 409, /3 active goals/i, "warning"],
    ["SKILL_NOT_FOUND", 404, /could not find that skill/i, "warning"],
    ["FEATURE_DISABLED", 403, /currently unavailable/i, "warning"],
    ["INVALID_STATE_TRANSITION", 409, /different step/i, "warning"],
    ["RESOURCE_NOT_FOUND", 404, /could not find that item/i, "warning"],
  ];

  it.each(cases)("maps %s (%i) to curated safe copy", (code, status, pattern, tone) => {
    const m = mapApiError(new ApiError(status, "RAW gpt-4 stack trace at db.ts:12", code, "req-1"));
    expect(m.message).toMatch(pattern);
    expect(m.message).not.toMatch(/gpt|stack|db\.ts/i);
    expect(m.tone).toBe(tone);
    expect(m.code).toBe(code);
    expect(m.status).toBe(status);
    expect(m.retryable).toBe(false);
  });

  it("keeps field errors for coded failures", () => {
    const m = mapApiError(
      new ApiError(422, "x", "ROLE_MISMATCH", undefined, [
        { field: "canonical_role_id", code: "ROLE_MISMATCH", message: "bad role" },
      ]),
    );
    expect(m.fieldErrors).toEqual({ canonical_role_id: "bad role" });
  });

  it("does not let prototype keys hijack the table", () => {
    const m = mapApiError(new ApiError(409, "plain", "constructor"));
    expect(m.message).toBe("plain");
  });

  it("toActionFailure returns a serializable UI-safe failure", () => {
    const failure = toActionFailure(new ApiError(422, "raw", "OUT_OF_SCOPE_GOAL"));
    expect(failure.ok).toBe(false);
    expect(JSON.parse(JSON.stringify(failure)).error.code).toBe("OUT_OF_SCOPE_GOAL");
    expect(toActionFailure(new NetworkError()).error.tone).toBe("warning");
  });
});

describe("mapApiError", () => {
  it("maps NetworkError to retryable warning", () => {
    const m = mapApiError(new NetworkError());
    expect(m.tone).toBe("warning");
    expect(m.status).toBeNull();
    expect(m.retryable).toBe(true);
  });

  it("maps unknown values to generic error", () => {
    expect(mapApiError("x").message).toMatch(/something went wrong/i);
  });

  it("maps 400/422 details to field errors", () => {
    const m = mapApiError(
      new ApiError(422, "bad", "VALIDATION", "r1", [
        { field: "email", code: "x", message: "Bad email" },
        { field: "email", code: "y", message: "dup ignored" },
        { field: "password", code: "z", message: "Too short" },
      ]),
    );
    expect(m.fieldErrors).toEqual({ email: "Bad email", password: "Too short" });
    expect(m.retryable).toBe(false);
    expect(m.message).toMatch(/highlighted/i);
    expect(mapApiError(new ApiError(400, "Check this")).message).toBe("Check this");
  });

  it("maps 401 and UnauthorizedError to sign-in", () => {
    expect(mapApiError(new ApiError(401, "x")).requiresSignIn).toBe(true);
    expect(
      mapApiError(
        new ApiError(
          401,
          "Invalid credentials. Please try again.",
          "AUTH_INVALID_CREDENTIALS",
        ),
      ).message,
    ).toBe("Please verify your credentials. The password entered is incorrect.");
    expect(mapApiError(new UnauthorizedError()).requiresSignIn).toBe(true);
    const missing401 = mapApiError(
      new ApiError(
        401,
        "No account found with this phone number.",
        "AUTH_REQUIRED",
      ),
    );
    expect(missing401.message).toBe("No account found with this phone number.");
    expect(missing401.requiresSignIn).toBe(false);
    expect(missing401.retryable).toBe(false);
  });

  it("maps 404 account errors without rewriting message", () => {
    const emailErr = mapApiError(
      new ApiError(
        404,
        "No account found with this email address.",
        "AUTH_USER_NOT_FOUND",
      ),
    );
    expect(emailErr.status).toBe(404);
    expect(emailErr.message).toBe("No account found with this email address.");
    expect(emailErr.retryable).toBe(false);

    const phoneErr = mapApiError(
      new ApiError(
        404,
        "No account found with this phone number.",
        "AUTH_USER_NOT_FOUND",
      ),
    );
    expect(phoneErr.status).toBe(404);
    expect(phoneErr.message).toBe("No account found with this phone number.");
    expect(phoneErr.retryable).toBe(false);
  });

  it("maps 403 and 409", () => {
    expect(mapApiError(new ApiError(403, "x")).message).toMatch(/permission/i);
    const c = mapApiError(new ApiError(409, "Account exists"));
    expect(c.message).toBe("Account exists");
    expect(c.tone).toBe("warning");

    const emailDup = mapApiError(
      new ApiError(409, "Contact already registered", "CONTACT_ALREADY_REGISTERED"),
      { channel: "email" },
    );
    expect(emailDup.message).toBe("This email is already registered.");
    expect(emailDup.tone).toBe("warning");

    const phoneDup = mapApiError(
      new ApiError(409, "Contact already registered", "CONTACT_ALREADY_REGISTERED"),
      { channel: "phone" },
    );
    expect(phoneDup.message).toBe("This phone number is already registered.");
    expect(phoneDup.tone).toBe("warning");
  });

  it("preserves retryAfterSeconds on 423/429", () => {
    const a = mapApiError(new ApiError(429, "x", "RATE_LIMITED", undefined, [], true, 42));
    expect(a.retryAfterSeconds).toBe(42);
    expect(a.tone).toBe("warning");
    expect(a.retryable).toBe(true);
    const b = mapApiError(new ApiError(423, "x", "LOCKED", undefined, [], false, 90));
    expect(b.retryAfterSeconds).toBe(90);
  });

  it("includes requestId on 5xx", () => {
    const m = mapApiError(new ApiError(503, "x", undefined, "req-9"));
    expect(m.requestId).toBe("req-9");
    expect(m.message).toContain("req-9");
    expect(mapApiError(new ApiError(500, "x")).message).not.toContain("Reference");
  });

  it("maps all 8 AI and Job error codes to safe copy without leaking provider/model internals", () => {
    const rawInternalLeak = "google-gemini gemini-2.5-pro secret stack trace";
    const cases: Array<{
      status: number;
      code: string;
      tone: "error" | "warning" | "info";
      retryable: boolean;
      match: RegExp;
    }> = [
      {
        status: 504,
        code: "AI_TIMEOUT",
        tone: "warning",
        retryable: true,
        match: /timed out.*saved/i,
      },
      {
        status: 502,
        code: "AI_SERVICE_ERROR",
        tone: "error",
        retryable: true,
        match: /temporarily unavailable.*saved/i,
      },
      {
        status: 502,
        code: "AI_GENERATION_FAILED",
        tone: "error",
        retryable: true,
        match: /couldn't generate.*saved/i,
      },
      {
        status: 502,
        code: "AI_VALIDATION_FAILED",
        tone: "error",
        retryable: true,
        match: /discarded.*saved/i,
      },
      {
        status: 503,
        code: "AI_BUDGET_EXHAUSTED",
        tone: "warning",
        retryable: true,
        match: /capacity.*existing roadmaps/i,
      },
      {
        status: 404,
        code: "JOB_NOT_FOUND",
        tone: "warning",
        retryable: false,
        match: /could not be found/i,
      },
      {
        status: 409,
        code: "IDEMPOTENCY_KEY_REUSED",
        tone: "warning",
        retryable: false,
        match: /already used/i,
      },
      {
        status: 409,
        code: "STALE_JOB_INPUT",
        tone: "warning",
        retryable: false,
        match: /saved data changed/i,
      },
    ];

    for (const c of cases) {
      const mapped = mapApiError(
        new ApiError(c.status, rawInternalLeak, c.code, "req-ai-1"),
      );
      expect(mapped.code).toBe(c.code);
      expect(mapped.tone).toBe(c.tone);
      expect(mapped.retryable).toBe(c.retryable);
      expect(mapped.requestId).toBe("req-ai-1");
      expect(mapped.message).toMatch(c.match);
      expect(mapped.message).not.toContain("gemini");
      expect(mapped.message).not.toContain("stack trace");
    }
  });

  it("maps all M06 roadmap lifecycle error codes cleanly with zero internal leaks", () => {
    const rawInternalLeak = "google-gemini internal postgres detail stack trace";
    const cases: Array<{
      status: number;
      code: string;
      tone: "error" | "warning" | "info";
      retryable: boolean;
      retryAfterSeconds?: number | null;
      match: RegExp;
    }> = [
      {
        status: 409,
        code: "DRAFT_STALE",
        tone: "warning",
        retryable: false,
        match: /refresh.*draft.*locking/i,
      },
      {
        status: 409,
        code: "STALE_VERSION",
        tone: "warning",
        retryable: false,
        match: /newer version.*reload/i,
      },
      {
        status: 422,
        code: "LARGE_ROADMAP_CONFIRMATION_REQUIRED",
        tone: "warning",
        retryable: false,
        match: /45.*confirm/i,
      },
      {
        status: 409,
        code: "RESOURCE_CONFLICT",
        tone: "warning",
        retryable: false,
        match: /already exists.*career goal/i,
      },
      {
        status: 409,
        code: "ROADMAP_LIMIT_REACHED",
        tone: "warning",
        retryable: false,
        match: /maximum of 3/i,
      },
      {
        status: 409,
        code: "INVALID_STATE_TRANSITION",
        tone: "warning",
        retryable: false,
        match: /not allowed.*current state/i,
      },
      {
        status: 409,
        code: "STALE_JOB_INPUT",
        tone: "warning",
        retryable: false,
        match: /saved data changed/i,
      },
      {
        status: 404,
        code: "RESOURCE_NOT_FOUND",
        tone: "warning",
        retryable: false,
        match: /could not be found/i,
      },
      {
        status: 403,
        code: "FEATURE_DISABLED",
        tone: "warning",
        retryable: false,
        match: /currently unavailable.*existing.*roadmaps/i,
      },
      {
        status: 429,
        code: "RATE_LIMIT_EXCEEDED",
        tone: "warning",
        retryable: true,
        retryAfterSeconds: 180,
        match: /limit reached.*wait/i,
      },
    ];

    for (const c of cases) {
      const mapped = mapApiError(
        new ApiError(
          c.status,
          rawInternalLeak,
          c.code,
          "req-r-1",
          [],
          c.retryable,
          c.retryAfterSeconds ?? null,
        ),
      );
      expect(mapped.code).toBe(c.code);
      expect(mapped.status).toBe(c.status);
      expect(mapped.tone).toBe(c.tone);
      expect(mapped.retryable).toBe(c.retryable);
      expect(mapped.retryAfterSeconds).toBe(c.retryAfterSeconds ?? null);
      expect(mapped.message).toMatch(c.match);
      expect(mapped.message).not.toContain("gemini");
      expect(mapped.message).not.toContain("postgres");
      expect(mapped.message).not.toContain("stack trace");
    }
  });

  it("maps all M07 learning error codes cleanly with zero internal leaks", () => {
    const rawInternalLeak = "google-gemini internal postgres detail stack trace";
    const cases: Array<{
      status: number;
      code: string;
      tone: "error" | "warning" | "info";
      match: RegExp;
    }> = [
      {
        status: 404,
        code: "DAILY_PLAN_NOT_FOUND",
        tone: "info",
        match: /no daily plan exists/i,
      },
      {
        status: 404,
        code: "NO_FOCUS_ROADMAP",
        tone: "info",
        match: /no focus roadmap.*selected/i,
      },
      {
        status: 409,
        code: "DAILY_PLAN_EXISTS",
        tone: "warning",
        match: /already exists.*rebuild/i,
      },
      {
        status: 422,
        code: "LEARNING_HOURS_REQUIRED",
        tone: "warning",
        match: /0\.5.*12.*0\.5/i,
      },
      {
        status: 409,
        code: "ROADMAP_NOT_LOCKED",
        tone: "warning",
        match: /roadmap must be locked/i,
      },
      {
        status: 409,
        code: "ROADMAP_ARCHIVED",
        tone: "warning",
        match: /archived.*read-only/i,
      },
    ];

    for (const c of cases) {
      const mapped = mapApiError(
        new ApiError(c.status, rawInternalLeak, c.code, "req-l-1"),
      );
      expect(mapped.code).toBe(c.code);
      expect(mapped.status).toBe(c.status);
      expect(mapped.tone).toBe(c.tone);
      expect(mapped.retryable).toBe(false);
      expect(mapped.message).toMatch(c.match);
      expect(mapped.message).not.toContain("gemini");
      expect(mapped.message).not.toContain("postgres");
      expect(mapped.message).not.toContain("stack trace");
    }
  });

  it("maps all 10 M08 quiz and practice-review error codes cleanly with zero internal leaks", () => {
    const rawInternalLeak = "google-gemini internal postgres detail stack trace";
    const cases: Array<{
      status: number;
      code: string;
      tone: "error" | "warning" | "info";
      match: RegExp;
    }> = [
      {
        status: 409,
        code: "PLAN_ITEM_NOT_AVAILABLE",
        tone: "warning",
        match: /not ready for a practice quiz/i,
      },
      {
        status: 409,
        code: "QUIZ_NOT_STARTED",
        tone: "warning",
        match: /start the practice quiz before/i,
      },
      {
        status: 409,
        code: "QUIZ_NOT_SUBMITTED",
        tone: "info",
        match: /submit this practice quiz first/i,
      },
      {
        status: 409,
        code: "QUIZ_ALREADY_SUBMITTED",
        tone: "info",
        match: /already been submitted/i,
      },
      {
        status: 422,
        code: "NO_ANSWERS_SUBMITTED",
        tone: "warning",
        match: /answer at least one question/i,
      },
      {
        status: 422,
        code: "UNANSWERED_CONFIRMATION_REQUIRED",
        tone: "warning",
        match: /some questions are still unanswered/i,
      },
      {
        status: 422,
        code: "QUESTION_NOT_IN_QUIZ",
        tone: "warning",
        match: /did not match this quiz attempt/i,
      },
      {
        status: 409,
        code: "RETRY_LIMIT_REACHED",
        tone: "info",
        match: /single retry permitted/i,
      },
      {
        status: 409,
        code: "REVIEW_NOT_RETRYABLE",
        tone: "info",
        match: /non-attempt and cannot be retried/i,
      },
      {
        status: 410,
        code: "RAW_RESPONSE_EXPIRED",
        tone: "info",
        match: /90-day privacy retention policy/i,
      },
    ];

    for (const c of cases) {
      const mapped = mapApiError(
        new ApiError(c.status, rawInternalLeak, c.code, "req-q-1"),
      );
      expect(mapped.code).toBe(c.code);
      expect(mapped.status).toBe(c.status);
      expect(mapped.tone).toBe(c.tone);
      expect(mapped.retryable).toBe(false);
      expect(mapped.message).toMatch(c.match);
      expect(mapped.message).not.toContain("gemini");
      expect(mapped.message).not.toContain("postgres");
      expect(mapped.message).not.toContain("stack trace");
    }
  });

  it("maps M09 merge, level-change, and undo error codes cleanly with zero internal leaks", () => {
    const rawInternalLeak = "google-gemini internal postgres detail stack trace";
    const cases: Array<{
      status: number;
      code: string;
      tone: "error" | "warning" | "info";
      match: RegExp;
    }> = [
      {
        status: 409,
        code: "MERGE_ALREADY_PROPOSED",
        tone: "warning",
        match: /merge proposal is already open/i,
      },
      {
        status: 409,
        code: "MERGE_NOT_PENDING",
        tone: "warning",
        match: /no longer pending/i,
      },
      {
        status: 409,
        code: "MERGE_EXPANSION_ACK_REQUIRED",
        tone: "warning",
        match: /above the recommended topic limit.*acknowledgement/i,
      },
      {
        status: 422,
        code: "LEVEL_UNCHANGED",
        tone: "warning",
        match: /different.*target level/i,
      },
      {
        status: 409,
        code: "UNDO_NOT_AVAILABLE",
        tone: "info",
        match: /undo is no longer available/i,
      },
      {
        status: 409,
        code: "STALE_VERSION",
        tone: "warning",
        match: /newer version/i,
      },
      {
        status: 409,
        code: "ROADMAP_NOT_LOCKED",
        tone: "warning",
        match: /roadmap must be locked/i,
      },
      {
        status: 409,
        code: "ROADMAP_ARCHIVED",
        tone: "warning",
        match: /archived.*read-only/i,
      },
    ];

    for (const c of cases) {
      const mapped = mapApiError(
        new ApiError(c.status, rawInternalLeak, c.code, "req-m9-1"),
      );
      expect(mapped.code).toBe(c.code);
      expect(mapped.status).toBe(c.status);
      expect(mapped.tone).toBe(c.tone);
      expect(mapped.retryable).toBe(false);
      expect(mapped.message).toMatch(c.match);
      expect(mapped.message).not.toContain("gemini");
      expect(mapped.message).not.toContain("postgres");
      expect(mapped.message).not.toContain("stack trace");
    }
  });

  it("maps M10 mentor error codes cleanly with context-aware FEATURE_DISABLED copy", () => {
    const rawInternalLeak = "google-gemini internal postgres detail stack trace";

    const notFound = mapApiError(
      new ApiError(404, rawInternalLeak, "CONVERSATION_NOT_FOUND", "req-m10-1"),
      { feature: "mentor" },
    );
    expect(notFound.code).toBe("CONVERSATION_NOT_FOUND");
    expect(notFound.status).toBe(404);
    expect(notFound.tone).toBe("warning");
    expect(notFound.retryable).toBe(false);
    expect(notFound.message).toMatch(/conversation could not be found/i);
    expect(notFound.message).not.toMatch(/gemini|postgres|stack trace/i);

    const unsupportedLang = mapApiError(
      new ApiError(422, rawInternalLeak, "UNSUPPORTED_LANGUAGE", "req-m10-2"),
      { feature: "mentor" },
    );
    expect(unsupportedLang.code).toBe("UNSUPPORTED_LANGUAGE");
    expect(unsupportedLang.status).toBe(422);
    expect(unsupportedLang.tone).toBe("warning");
    expect(unsupportedLang.retryable).toBe(false);
    expect(unsupportedLang.message).toMatch(/Bangla.*English.*Mixed/i);

    const mentorDisabled = mapApiError(
      new ApiError(403, rawInternalLeak, "FEATURE_DISABLED", "req-m10-3"),
      { feature: "mentor" },
    );
    expect(mentorDisabled.code).toBe("FEATURE_DISABLED");
    expect(mentorDisabled.status).toBe(403);
    expect(mentorDisabled.tone).toBe("info");
    expect(mentorDisabled.retryable).toBe(false);
    expect(mentorDisabled.message).toMatch(/AI Mentor.*90-day/i);
    expect(mentorDisabled.message).not.toMatch(/roadmaps and progress/i);
  });

  it("maps M11 technology_update FEATURE_DISABLED and RESOURCE_NOT_FOUND cleanly without roadmap/mentor copy", () => {
    const rawInternalLeak = "google-gemini internal postgres detail stack trace";

    const techDisabled = mapApiError(
      new ApiError(403, rawInternalLeak, "FEATURE_DISABLED", "req-m11-1"),
      { feature: "technology_update" },
    );
    expect(techDisabled.code).toBe("FEATURE_DISABLED");
    expect(techDisabled.status).toBe(403);
    expect(techDisabled.tone).toBe("info");
    expect(techDisabled.retryable).toBe(false);
    expect(techDisabled.message).toMatch(
      /Daily Technology Updates are currently turned off/i,
    );
    expect(techDisabled.message).not.toMatch(/roadmap|mentor/i);

    const techNotFound = mapApiError(
      new ApiError(404, rawInternalLeak, "RESOURCE_NOT_FOUND", "req-m11-2"),
      { feature: "technology_update" },
    );
    expect(techNotFound.code).toBe("RESOURCE_NOT_FOUND");
    expect(techNotFound.status).toBe(404);
    expect(techNotFound.tone).toBe("warning");
    expect(techNotFound.retryable).toBe(false);
    expect(techNotFound.message).toMatch(/technology update could not be found/i);
  });

  it("maps M12 feedback error codes (TARGET_NOT_RATABLE, TARGET_NOT_FOUND, REPORT_ALREADY_SUBMITTED) cleanly without leaking server internals", () => {
    const rawInternalLeak = "postgres 23505 uq_content_reports_user_target threshold=5";

    const notRatable = mapApiError(
      new ApiError(422, rawInternalLeak, "TARGET_NOT_RATABLE", "req-m12-1"),
    );
    expect(notRatable.code).toBe("TARGET_NOT_RATABLE");
    expect(notRatable.status).toBe(422);
    expect(notRatable.tone).toBe("warning");
    expect(notRatable.retryable).toBe(false);
    expect(notRatable.message).toMatch(/cannot be rated with stars/i);
    expect(notRatable.message).not.toMatch(/postgres|23505|threshold/i);

    const notFound = mapApiError(
      new ApiError(404, rawInternalLeak, "TARGET_NOT_FOUND", "req-m12-2"),
    );
    expect(notFound.code).toBe("TARGET_NOT_FOUND");
    expect(notFound.status).toBe(404);
    expect(notFound.tone).toBe("warning");
    expect(notFound.retryable).toBe(false);
    expect(notFound.message).toMatch(/could not be found/i);
    expect(notFound.message).not.toMatch(/postgres|23505|threshold/i);

    const dupReport = mapApiError(
      new ApiError(409, rawInternalLeak, "REPORT_ALREADY_SUBMITTED", "req-m12-3"),
    );
    expect(dupReport.code).toBe("REPORT_ALREADY_SUBMITTED");
    expect(dupReport.status).toBe(409);
    expect(dupReport.tone).toBe("info");
    expect(dupReport.retryable).toBe(false);
    expect(dupReport.message).toMatch(/already submitted a report/i);
    expect(dupReport.message).not.toMatch(/postgres|23505|threshold/i);
  });

  it("maps M13 admin error codes cleanly without echoing raw server internals", () => {
    const rawInternalLeak = "postgres admin_users detail stack trace";
    const cases: Array<{
      status: number;
      code: string;
      tone: "error" | "warning" | "info";
      match: RegExp;
    }> = [
      {
        status: 403,
        code: "ADMIN_REQUIRED",
        tone: "error",
        match: /administrator access is required/i,
      },
      {
        status: 403,
        code: "CANNOT_MODIFY_ADMIN",
        tone: "warning",
        match: /administrator accounts cannot be suspended or modified/i,
      },
      {
        status: 409,
        code: "STATUS_UNCHANGED",
        tone: "info",
        match: /already in the requested status/i,
      },
      {
        status: 422,
        code: "UNKNOWN_FEATURE",
        tone: "warning",
        match: /feature key is not recognized/i,
      },
    ];

    for (const c of cases) {
      const mapped = mapApiError(
        new ApiError(c.status, rawInternalLeak, c.code, "req-m13-1"),
      );
      expect(mapped.code).toBe(c.code);
      expect(mapped.status).toBe(c.status);
      expect(mapped.tone).toBe(c.tone);
      expect(mapped.retryable).toBe(false);
      expect(mapped.message).toMatch(c.match);
      expect(mapped.message).not.toContain("postgres");
      expect(mapped.message).not.toContain("stack trace");
    }
  });
});

describe("mapActionResult", () => {
  it("returns null without error", () => {
    expect(mapActionResult({})).toBeNull();
    expect(mapActionResult(null)).toBeNull();
  });
  it("keeps server copy and carries metadata", () => {
    const m = mapActionResult({ error: "Wait", status: 429, retryAfterSeconds: 30, fieldErrors: { a: "b" } })!;
    expect(m.message).toBe("Wait");
    expect(m.retryAfterSeconds).toBe(30);
    expect(m.tone).toBe("warning");
    expect(m.fieldErrors).toEqual({ a: "b" });
  });
  it("defaults to error tone without status", () => {
    const m = mapActionResult({ error: "Nope" })!;
    expect(m.tone).toBe("error");
    expect(m.status).toBeNull();
  });
  it("flags 401", () => {
    expect(mapActionResult({ error: "x", status: 401 })!.requiresSignIn).toBe(true);
  });
  it("localizes status-mapped server errors (e.g. 503) and known codes to Bangla when locale is 'bn'", () => {
    const mapped503 = mapActionResult(
      {
        error: "Service temporarily unavailable. Please try again.",
        status: 503,
        code: "SERVICE_UNAVAILABLE",
      },
      "bn",
    )!;
    expect(mapped503.message).toBe(bn.errors.serverError);
    expect(mapped503.status).toBe(503);
    expect(mapped503.retryable).toBe(true);

    const mappedCode = mapActionResult(
      {
        error: "Raw English fallback",
        status: 422,
        code: "OUT_OF_SCOPE_GOAL",
      },
      "bn",
    )!;
    expect(mappedCode.message).toBe(bn.errors.m05Codes.OUT_OF_SCOPE_GOAL);
    expect(mappedCode.retryable).toBe(false);
  });
  it("preserves action-specific consumed password-reset code instructions without overwriting with generic 503 retry copy", () => {
    const consumedWarning =
      "Password was updated, but account setup is still finishing. Do not resubmit the reset code; wait a moment or contact support.";
    const mappedBn = mapActionResult(
      {
        error: consumedWarning,
        status: 503,
        otpConsumed: true,
      },
      "bn",
    )!;
    expect(mappedBn.message).toBe(consumedWarning);
    expect(mappedBn.retryable).toBe(false);

    const mappedByText = mapActionResult(
      {
        error:
          "Password was updated, but required sign-in provider mapping sync did not finish yet. Do not resubmit the reset code.",
        status: 503,
      },
      "bn",
    )!;
    expect(mappedByText.message).toContain("Do not resubmit the reset code.");
    expect(mappedByText.retryable).toBe(false);
  });
});

describe("preserveInput", () => {
  it("returns values untouched", () => {
    const v = { email: "a@b.com", password: "secret" };
    expect(preserveInput(v, mapApiError(new ApiError(500, "x")))).toBe(v);
  });
});

describe("reactive ApiErrorSource resolution across locale switches", () => {
  it("re-localizes raw ApiError and NetworkError sources between bn and en using active messages", () => {
    const timeoutSource = rawApiError(
      new ApiError(504, "Upstream timeout", "AI_TIMEOUT"),
    );
    expect(
      resolveApiError(timeoutSource, { locale: "bn", messages: bn })?.message,
    ).toBe(bn.errors.safeCodes.AI_TIMEOUT);
    expect(
      resolveApiError(timeoutSource, { locale: "en", messages: en })?.message,
    ).toBe(en.errors.safeCodes.AI_TIMEOUT);

    const networkSource = rawApiError(new NetworkError());
    expect(
      resolveApiError(networkSource, { locale: "bn", messages: bn })?.message,
    ).toBe(bn.errors.network);
    expect(
      resolveApiError(networkSource, { locale: "en", messages: en })?.message,
    ).toBe(en.errors.network);
  });

  it("preserves feature options when resolving FEATURE_DISABLED across locales", () => {
    const source = rawApiError(
      new ApiError(403, "Disabled", "FEATURE_DISABLED"),
      { feature: "technology_update" },
    );
    expect(
      resolveApiError(source, { locale: "bn", messages: bn })?.message,
    ).toBe(bn.errors.featureOverrides.techUpdateDisabled);
    expect(
      resolveApiError(source, { locale: "en", messages: en })?.message,
    ).toBe(en.errors.featureOverrides.techUpdateDisabled);
  });

  it("re-localizes serialized Server Action MappedError failures between locales", () => {
    const failure = toActionFailure(
      new ApiError(422, "raw", "OUT_OF_SCOPE_GOAL"),
      "bn",
      bn,
    );
    expect(failure.error.message).toBe(bn.errors.m05Codes.OUT_OF_SCOPE_GOAL);

    const source = mappedApiErrorSource(failure.error);
    expect(
      resolveApiError(source, { locale: "en", messages: en })?.message,
    ).toBe(en.errors.m05Codes.OUT_OF_SCOPE_GOAL);
    expect(
      localizeMappedError(failure.error, { locale: "bn", messages: bn })
        .message,
    ).toBe(bn.errors.m05Codes.OUT_OF_SCOPE_GOAL);
  });

  it("re-localizes empty-message 409, 404, 400, and 422 catalog fallbacks from toActionFailure across locale switches", () => {
    const cases: Array<[number, string, string]> = [
      [409, en.errors.conflict, bn.errors.conflict],
      [404, en.errors.notFound, bn.errors.notFound],
      [400, en.errors.checkInput, bn.errors.checkInput],
      [422, en.errors.checkInput, bn.errors.checkInput],
    ];

    for (const [status, expectedEn, expectedBn] of cases) {
      const failure = toActionFailure(new ApiError(status, ""), "en", en);
      expect(failure.error.message).toBe(expectedEn);
      expect(failure.error.messageSource).toBe("catalog");
      expect(failure.error.catalogKey).toBeTruthy();

      // Simulate serialization across the Next.js Server Action boundary.
      const serialized = JSON.parse(JSON.stringify(failure.error));
      const source = mappedApiErrorSource(serialized);

      expect(
        resolveApiError(source, { locale: "bn", messages: bn })?.message,
      ).toBe(expectedBn);
      expect(
        resolveApiError(source, { locale: "en", messages: en })?.message,
      ).toBe(expectedEn);
    }
  });

  it("preserves custom backend messages on 409, 404, and 400 action failures when toggling locales", () => {
    const cases: Array<[number, string]> = [
      [409, "Workspace already has an active goal lock"],
      [404, "Goal record #42 was already archived"],
      [400, "Target level must match an approved track"],
    ];

    for (const [status, backendCopy] of cases) {
      const failure = toActionFailure(
        new ApiError(status, backendCopy),
        "en",
        en,
      );
      expect(failure.error.message).toBe(backendCopy);
      expect(failure.error.messageSource).toBe("backend");
      expect(failure.error.catalogKey).toBeUndefined();

      const serialized = JSON.parse(JSON.stringify(failure.error));
      const source = mappedApiErrorSource(serialized);

      expect(
        resolveApiError(source, { locale: "bn", messages: bn })?.message,
      ).toBe(backendCopy);
      expect(
        resolveApiError(source, { locale: "en", messages: en })?.message,
      ).toBe(backendCopy);
    }
  });

  it("applies channel override for stored CONTACT_ALREADY_REGISTERED catalog errors and keeps stored key without override", () => {
    const emailMapped = mapApiError(
      new ApiError(
        409,
        "Contact already registered",
        "CONTACT_ALREADY_REGISTERED",
      ),
      { channel: "email", locale: "en", messages: en },
    );
    expect(emailMapped.message).toBe(en.errors.emailAlreadyRegistered);
    expect(emailMapped.messageSource).toBe("catalog");
    expect(emailMapped.catalogKey).toBe("errors.emailAlreadyRegistered");

    const source = mappedApiErrorSource(
      JSON.parse(JSON.stringify(emailMapped)),
    );

    // Re-resolving with a phone channel override selects errors.phoneAlreadyRegistered
    const phoneEn = resolveApiError(source, {
      channel: "phone",
      locale: "en",
      messages: en,
    });
    expect(phoneEn?.message).toBe(en.errors.phoneAlreadyRegistered);
    expect(phoneEn?.catalogKey).toBe("errors.phoneAlreadyRegistered");

    const phoneBn = resolveApiError(source, {
      channel: "phone",
      locale: "bn",
      messages: bn,
    });
    expect(phoneBn?.message).toBe(bn.errors.phoneAlreadyRegistered);
    expect(phoneBn?.catalogKey).toBe("errors.phoneAlreadyRegistered");

    // Without a channel override, preserves the originally stored email catalog key
    const preservedBn = resolveApiError(source, {
      locale: "bn",
      messages: bn,
    });
    expect(preservedBn?.message).toBe(bn.errors.emailAlreadyRegistered);
    expect(preservedBn?.catalogKey).toBe("errors.emailAlreadyRegistered");
  });

  it("classifies canonical mapActionResult errors as catalog-sourced so switching en -> bn re-localizes while preserving custom text and consumed-reset instructions", () => {
    const invalidCredsEn = mapActionResult(
      {
        status: 401,
        code: "AUTH_INVALID_CREDENTIALS",
        error: "Invalid credentials",
      },
      "en",
    )!;
    expect(invalidCredsEn.messageSource).toBe("catalog");
    expect(invalidCredsEn.catalogKey).toBe("errors.invalidCredentials");

    const invalidCredsBn = localizeMappedError(invalidCredsEn, {
      locale: "bn",
      messages: bn,
    });
    expect(invalidCredsBn.message).toBe(bn.errors.invalidCredentials);

    const directInvalidCredsBn = mapActionResult(
      {
        status: 401,
        code: "AUTH_INVALID_CREDENTIALS",
        error: "Invalid credentials",
      },
      "bn",
    )!;
    expect(directInvalidCredsBn.message).toBe(bn.errors.invalidCredentials);
    expect(directInvalidCredsBn.messageSource).toBe("catalog");
    expect(directInvalidCredsBn.catalogKey).toBe("errors.invalidCredentials");

    // Genuine custom backend text on 401/400 stays backend-sourced and untouched
    const customAuthEn = mapActionResult(
      {
        status: 401,
        code: "AUTH_INVALID_CREDENTIALS",
        error: "Password expired by workspace policy.",
      },
      "en",
    )!;
    expect(customAuthEn.messageSource).toBe("backend");
    expect(customAuthEn.catalogKey).toBeUndefined();
    expect(
      localizeMappedError(customAuthEn, { locale: "bn", messages: bn }).message,
    ).toBe("Password expired by workspace policy.");

    // Consumed reset instructions remain backend-sourced and untouched
    const consumedResetCopy =
      "Password was updated, but account setup is still finishing. Do not resubmit the reset code; wait a moment or contact support.";
    const consumedEn = mapActionResult(
      {
        status: 503,
        error: consumedResetCopy,
        otpConsumed: true,
      },
      "en",
    )!;
    expect(consumedEn.messageSource).toBe("backend");
    expect(consumedEn.catalogKey).toBeUndefined();
    expect(
      localizeMappedError(consumedEn, { locale: "bn", messages: bn }).message,
    ).toBe(consumedResetCopy);
  });

  it("preserves custom non-Bangla 403/423/429/5xx action errors as backend-sourced through mappedApiErrorSource and resolveApiError", () => {
    const suspendedCopy = "Your account is suspended. Contact support.";
    const mapped403 = mapActionResult(
      { status: 403, error: suspendedCopy },
      "en",
    )!;
    expect(mapped403.message).toBe(suspendedCopy);
    expect(mapped403.messageSource).toBe("backend");
    expect(mapped403.catalogKey).toBeUndefined();

    const source403 = mappedApiErrorSource(mapped403);
    expect(
      resolveApiError(source403, { locale: "en", messages: en })?.message,
    ).toBe(suspendedCopy);
    expect(
      resolveApiError(source403, { locale: "bn", messages: bn })?.message,
    ).toBe(suspendedCopy);

    const otherCases: Array<[number, string]> = [
      [423, "Account temporarily locked by administrator for 30 minutes."],
      [429, "Please wait 30 seconds before trying again."],
      [503, "Scheduled maintenance window until 03:00 UTC."],
    ];
    for (const [status, customCopy] of otherCases) {
      const mapped = mapActionResult({ status, error: customCopy }, "en")!;
      expect(mapped.message).toBe(customCopy);
      expect(mapped.messageSource).toBe("backend");
      expect(mapped.catalogKey).toBeUndefined();
      expect(
        resolveApiError(mappedApiErrorSource(mapped), {
          locale: "en",
          messages: en,
        })?.message,
      ).toBe(customCopy);
    }
  });
});

describe("R40 mapActionResult typed errorKey & bidirectional bn <-> en localization", () => {
  it("resolves valid errorKey symmetrically across bn and en with catalog precedence over fallback error", () => {
    const bnActionResult = {
      error: bn.auth.actions.unableToReachServerLater,
      errorKey: "auth.actions.unableToReachServerLater" as const,
    };

    const inBn = mapActionResult(bnActionResult, "bn", bn)!;
    expect(inBn.message).toBe(bn.auth.actions.unableToReachServerLater);
    expect(inBn.messageSource).toBe("catalog");
    expect(inBn.catalogKey).toBe("auth.actions.unableToReachServerLater");

    // Bengali -> English live switch
    const switchedToEn = mapActionResult(bnActionResult, "en", en)!;
    expect(switchedToEn.message).toBe(en.auth.actions.unableToReachServerLater);
    expect(switchedToEn.messageSource).toBe("catalog");
    expect(switchedToEn.catalogKey).toBe("auth.actions.unableToReachServerLater");

    // English -> Bengali live switch
    const enActionResult = {
      error: en.auth.actions.unableToReachServerLater,
      errorKey: "auth.actions.unableToReachServerLater" as const,
    };
    const switchedToBn = mapActionResult(enActionResult, "bn", bn)!;
    expect(switchedToBn.message).toBe(bn.auth.actions.unableToReachServerLater);
    expect(switchedToBn.messageSource).toBe("catalog");
    expect(switchedToBn.catalogKey).toBe("auth.actions.unableToReachServerLater");

    // Valid errorKey takes precedence over stale/unrelated fallback string
    const precedence = mapActionResult(
      {
        error: "Stale fallback text",
        errorKey: "onboarding.actions.unableToReachServer",
      },
      "en",
      en,
    )!;
    expect(precedence.message).toBe(en.onboarding.actions.unableToReachServer);
    expect(precedence.messageSource).toBe("catalog");
    expect(precedence.catalogKey).toBe("onboarding.actions.unableToReachServer");
  });

  it("safely falls back for unknown or prototype errorKey values without echoing the key", () => {
    const unknownWithFallback = mapActionResult(
      {
        error: "Custom fallback error",
        errorKey: "nonexistent.catalog.key" as never,
      },
      "en",
      en,
    )!;
    expect(unknownWithFallback.message).toBe("Custom fallback error");
    expect(unknownWithFallback.messageSource).toBe("backend");
    expect(unknownWithFallback.catalogKey).toBeUndefined();

    const prototypeKey = mapActionResult(
      {
        errorKey: "__proto__.toString" as never,
      },
      "en",
      en,
    )!;
    expect(prototypeKey.message).toBe(en.errors.generic);
    expect(prototypeKey.message).not.toContain("__proto__");
  });

  it("preserves custom backend messages without key, unknown API codes, known API codes, and consumed reset instructions", () => {
    const customMsg = "Workspace SSO policy requires corporate email.";
    const customEn = mapActionResult({ error: customMsg }, "en", en)!;
    const customBn = mapActionResult({ error: customMsg }, "bn", bn)!;
    expect(customEn.message).toBe(customMsg);
    expect(customEn.messageSource).toBe("backend");
    expect(customBn.message).toBe(customMsg);
    expect(customBn.messageSource).toBe("backend");

    // Unknown API error code preserves safe fallback
    const unknownCode = mapActionResult(
      { error: "Unexpected vendor code", status: 400, code: "VENDOR_XYZ_UNKNOWN" },
      "en",
      en,
    )!;
    expect(unknownCode.message).toBe("Unexpected vendor code");
    expect(unknownCode.messageSource).toBe("backend");

    // Known API error code maps in both en and bn
    const knownCodeBn = mapActionResult(
      { error: "Raw English text", status: 504, code: "AI_TIMEOUT" },
      "bn",
      bn,
    )!;
    const knownCodeEn = mapActionResult(
      { error: bn.errors.safeCodes.AI_TIMEOUT, status: 504, code: "AI_TIMEOUT" },
      "en",
      en,
    )!;
    expect(knownCodeBn.message).toBe(bn.errors.safeCodes.AI_TIMEOUT);
    expect(knownCodeEn.message).toBe(en.errors.safeCodes.AI_TIMEOUT);

    // Consumed reset instruction is preserved even if errorKey is attached
    const consumedWarning =
      "Password was updated, but account setup is still finishing. Do not resubmit the reset code; wait a moment or contact support.";
    const consumed = mapActionResult(
      {
        error: consumedWarning,
        errorKey: "auth.actions.unableToReachServerLater",
        status: 503,
        otpConsumed: true,
      },
      "bn",
      bn,
    )!;
    expect(consumed.message).toBe(consumedWarning);
    expect(consumed.messageSource).toBe("backend");
    expect(consumed.retryable).toBe(false);
  });

  it("resolves field-level error keys (plain and parameterized) across bn <-> en while preserving custom backend field errors", () => {
    expect(
      resolveFieldError(
        bn.errors.emailAlreadyRegistered,
        "errors.emailAlreadyRegistered",
        "en",
        en,
      ),
    ).toBe(en.errors.emailAlreadyRegistered);

    expect(
      resolveFieldError(
        en.errors.emailAlreadyRegistered,
        "errors.emailAlreadyRegistered",
        "bn",
        bn,
      ),
    ).toBe(bn.errors.emailAlreadyRegistered);

    // Parameterized validation key (e.g. passwordMin with { min: 8 })
    expect(
      resolveFieldError(
        "পাসওয়ার্ড কমপক্ষে 8 অক্ষরের হতে হবে।",
        { key: "validation.passwordMin", params: { min: 8 } },
        "en",
        en,
      ),
    ).toBe("Password must be at least 8 characters.");

    expect(
      resolveFieldError(
        "Password must be at least 8 characters.",
        { key: "validation.passwordMin", params: { min: 8 } },
        "bn",
        bn,
      ),
    ).toBe("পাসওয়ার্ড কমপক্ষে 8 অক্ষরের হতে হবে।");

    // Unknown/prototype key falls back safely to rawError without echoing key
    expect(
      resolveFieldError("Custom backend field error", "__proto__.toString" as never, "en", en),
    ).toBe("Custom backend field error");

    // Custom backend field error without key is preserved verbatim
    expect(
      resolveFieldError("Domain not allowed by tenant.", undefined, "bn", bn),
    ).toBe("Domain not allowed by tenant.");
  });
});
