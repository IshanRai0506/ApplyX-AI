import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  buildDeterministicApplicationAnswer,
  buildDeterministicCoverLetter,
  buildDeterministicInterviewFeedback,
  buildDeterministicInterviewQuestions,
  buildDeterministicJobAnalysis,
} from "@/services/ai/fallbacks";
import { redactCandidateProfileForAi, redactTextPii } from "@/services/ai/pii-redaction";
import {
  AI_CONSENT_COOKIE,
  AI_CONSENT_POLICY_VERSION,
  getUserAiConsentState,
  hasExternalAiConsent,
} from "@/lib/ai-consent";
import {
  careerInsightsOutputSchema,
  jobMatchInsightSchema,
} from "@/lib/validations/ai";
import type { NextRequest } from "next/server";

const mockEnv = {
  GEMINI_API_KEY: "",
  GEMINI_MODEL: "gemini-3.1-flash-lite-preview",
  AI_PROVIDER: "gemini" as const,
  AI_DAILY_REQUEST_LIMIT: 50,
  AI_DAILY_TOKEN_LIMIT: 100000,
};

let mockAggregateUsage = { _count: { _all: 0 }, _sum: { totalTokens: 0 } };

vi.mock("@/lib/env", () => ({
  getEnv: () => mockEnv,
  isConfiguredSecret: (val?: string) =>
    Boolean(val && val.trim().length > 0 && !val.startsWith("sk-your-")),
}));

vi.mock("@/lib/prisma", () => ({
  withUserDb: async (_userId: string, fn: (tx: unknown) => Promise<unknown>) =>
    fn({
      aiUsageLog: {
        create: vi.fn().mockResolvedValue({ id: "log-1" }),
        aggregate: vi.fn().mockImplementation(async () => mockAggregateUsage),
      },
    }),
}));

const sampleSchema = z.object({
  greeting: z.string(),
});

describe("Gemini-only AI client", () => {
  beforeEach(() => {
    mockEnv.GEMINI_API_KEY = "";
    mockEnv.GEMINI_MODEL = "gemini-3.1-flash-lite-preview";
    mockEnv.AI_PROVIDER = "gemini";
    mockEnv.AI_DAILY_REQUEST_LIMIT = 50;
    mockEnv.AI_DAILY_TOKEN_LIMIT = 100000;
    mockAggregateUsage = { _count: { _all: 0 }, _sum: { totalTokens: 0 } };
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("throws AiNotConfiguredError when GEMINI_API_KEY is missing", async () => {
    const { runStructuredAi, AiNotConfiguredError, getConfiguredAiProviders } = await import(
      "@/services/ai/client"
    );
    expect(getConfiguredAiProviders()).toEqual([]);
    await expect(
      runStructuredAi({
        userId: "user-1",
        service: "test",
        systemPrompt: "sys",
        userPrompt: "usr",
        schema: sampleSchema,
      })
    ).rejects.toThrow(AiNotConfiguredError);
  });

  it("uses Gemini when configured and returns provider metadata", async () => {
    mockEnv.GEMINI_API_KEY = "gemini-fake-test-key-000";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: '{"greeting":"hello gemini"}' }] } }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5, totalTokenCount: 15 },
      }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const { runStructuredAi, getConfiguredAiProviders } = await import("@/services/ai/client");
    expect(getConfiguredAiProviders()).toEqual(["gemini"]);

    const result = await runStructuredAi({
      userId: "user-1",
      service: "test",
      systemPrompt: "sys",
      userPrompt: "usr",
      schema: sampleSchema,
    });

    expect(result.provider).toBe("gemini");
    expect(result.data.greeting).toBe("hello gemini");
    expect(result.totalTokens).toBe(15);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const calledUrl = String(fetchMock.mock.calls[0]?.[0]);
    const calledInit = fetchMock.mock.calls[0]?.[1] as { headers?: Record<string, string> };
    expect(calledUrl).toContain("generativelanguage.googleapis.com");
    expect(calledUrl).not.toContain("key=");
    expect(calledInit?.headers?.["x-goog-api-key"]).toBe("gemini-fake-test-key-000");
  });

  it("does not fall back to OpenAI or Groq on Gemini 401, malformed JSON, or timeout", async () => {
    mockEnv.GEMINI_API_KEY = "gemini-fake-test-key-000";
    const fetchMock = vi.fn().mockResolvedValueOnce({ ok: false, status: 401 });
    vi.stubGlobal("fetch", fetchMock);

    const { runStructuredAi, AiNotConfiguredError, AiServiceError } = await import(
      "@/services/ai/client"
    );

    // 401 fails fast without retry or external fallback
    await expect(
      runStructuredAi({
        userId: "user-1",
        service: "test",
        systemPrompt: "sys",
        userPrompt: "usr",
        schema: sampleSchema,
      })
    ).rejects.toThrow(AiNotConfiguredError);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Malformed JSON fails fast with MALFORMED_RESPONSE
    fetchMock.mockReset();
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: "{not valid json" }] } }],
      }),
    });
    await expect(
      runStructuredAi({
        userId: "user-1",
        service: "test",
        systemPrompt: "sys",
        userPrompt: "usr",
        schema: sampleSchema,
      })
    ).rejects.toMatchObject({
      name: AiServiceError.name,
      category: "MALFORMED_RESPONSE",
      provider: "gemini",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Timeout retries once against Gemini only, then throws TIMEOUT
    const abortErr = new Error("The operation was aborted");
    abortErr.name = "AbortError";
    fetchMock.mockReset();
    fetchMock.mockRejectedValueOnce(abortErr).mockRejectedValueOnce(abortErr);
    await expect(
      runStructuredAi({
        userId: "user-1",
        service: "test",
        systemPrompt: "sys",
        userPrompt: "usr",
        schema: sampleSchema,
      })
    ).rejects.toMatchObject({
      name: AiServiceError.name,
      category: "TIMEOUT",
      provider: "gemini",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const call of fetchMock.mock.calls) {
      expect(String(call[0])).toContain("generativelanguage.googleapis.com");
    }
  });

  it("retries alternate Gemini model on 404 MODEL_NOT_FOUND", async () => {
    mockEnv.GEMINI_API_KEY = "gemini-fake-test-key-000";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 404, text: async () => "not found" })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: '{"greeting":"fallback gemini model"}' }] } }],
          usageMetadata: { totalTokenCount: 12 },
        }),
      });
    vi.stubGlobal("fetch", fetchMock);

    const { runStructuredAi } = await import("@/services/ai/client");
    const result = await runStructuredAi({
      userId: "user-1",
      service: "test",
      systemPrompt: "sys",
      userPrompt: "usr",
      schema: sampleSchema,
    });
    expect(result.provider).toBe("gemini");
    expect(result.data.greeting).toBe("fallback gemini model");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("throws AiServiceError with QUOTA_EXHAUSTED vs RATE_LIMIT classification", async () => {
    mockEnv.GEMINI_API_KEY = "gemini-fake-test-key-000";
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 429,
      text: async () => "RESOURCE_EXHAUSTED: insufficient_quota",
    });
    vi.stubGlobal("fetch", fetchMock);

    const { runStructuredAi, AiServiceError } = await import("@/services/ai/client");
    await expect(
      runStructuredAi({
        userId: "user-1",
        service: "test",
        systemPrompt: "sys",
        userPrompt: "usr",
        schema: sampleSchema,
      })
    ).rejects.toMatchObject({
      name: AiServiceError.name,
      category: "QUOTA_EXHAUSTED",
      provider: "gemini",
    });
  });

  it("enforces configurable per-user daily AI request and token limits", async () => {
    mockEnv.GEMINI_API_KEY = "gemini-fake-test-key-000";
    mockEnv.AI_DAILY_REQUEST_LIMIT = 10;
    mockAggregateUsage = { _count: { _all: 10 }, _sum: { totalTokens: 5000 } };

    const { runStructuredAi, AiQuotaLimitError } = await import("@/services/ai/client");
    await expect(
      runStructuredAi({
        userId: "user-1",
        service: "test",
        systemPrompt: "sys",
        userPrompt: "usr",
        schema: sampleSchema,
      })
    ).rejects.toThrow(AiQuotaLimitError);
  });

  it("performs lightweight live health check and classifies network/auth errors", async () => {
    const { checkAiProviderHealth } = await import("@/services/ai/client");

    const unconfigured = await checkAiProviderHealth();
    expect(unconfigured.ok).toBe(false);
    expect(unconfigured.errorCategory).toBe("NOT_CONFIGURED");

    mockEnv.GEMINI_API_KEY = "gemini-fake-test-key-000";
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: '{"ok":true}' }] } }],
        }),
      })
      .mockRejectedValueOnce(new TypeError("fetch failed"));
    vi.stubGlobal("fetch", fetchMock);

    const healthy = await checkAiProviderHealth("gemini");
    expect(healthy.ok).toBe(true);
    expect(healthy.provider).toBe("gemini");

    const networkErr = await checkAiProviderHealth("gemini");
    expect(networkErr.ok).toBe(false);
    expect(networkErr.errorCategory).toBe("NETWORK_ERROR");
  });
});

describe("PII redaction and explicit AI consent", () => {
  it("redacts emails, phone numbers, and candidate identity before external AI requests", () => {
    const scrubbed = redactTextPii(
      "Contact me at ada@example.com or +1 (555) 234-5678 regarding v2.0.1."
    );
    expect(scrubbed).not.toContain("ada@example.com");
    expect(scrubbed).not.toContain("234-5678");
    expect(scrubbed).toContain("[REDACTED_EMAIL]");
    expect(scrubbed).toContain("[REDACTED_PHONE]");
    expect(scrubbed).toContain("v2.0.1");

    const redactedProfile = redactCandidateProfileForAi({
      summary: "Email me at ada@example.com",
      skills: [{ name: "TypeScript" }],
      experiences: [{ title: "Engineer", company: "Acme", highlights: ["Call 555-123-4567"] }],
    });
    expect(redactedProfile.candidateLabel).toBe("[CANDIDATE]");
    expect(redactedProfile.summary).toBe("Email me at [REDACTED_EMAIL]");
    expect(redactedProfile.experiences[0]?.highlights[0]).toBe("Call [REDACTED_PHONE]");
  });

  it("requires explicit consent, persists policy version per user, and enforces cross-user isolation", () => {
    const reqWithoutCookie = {
      cookies: { get: () => undefined },
    } as unknown as NextRequest;

    const userA = {
      id: "user-a",
      user_metadata: {
        aiConsent: {
          granted: true,
          policyVersion: AI_CONSENT_POLICY_VERSION,
          updatedAt: "2026-12-14T10:00:00.000Z",
        },
      },
    };
    const userB = { id: "user-b", user_metadata: {} };

    const stateA = getUserAiConsentState(reqWithoutCookie, userA);
    expect(stateA.granted).toBe(true);
    expect(stateA.needsPrompt).toBe(false);
    expect(stateA.policyVersion).toBe(AI_CONSENT_POLICY_VERSION);
    expect(hasExternalAiConsent(reqWithoutCookie, undefined, userA)).toBe(true);

    const stateB = getUserAiConsentState(reqWithoutCookie, userB);
    expect(stateB.granted).toBe(false);
    expect(stateB.needsPrompt).toBe(true);
    expect(hasExternalAiConsent(reqWithoutCookie, undefined, userB)).toBe(false);

    const reqWithUserACookie = {
      cookies: {
        get: (name: string) =>
          name === AI_CONSENT_COOKIE
            ? {
                value: JSON.stringify({
                  userId: "user-a",
                  granted: true,
                  policyVersion: AI_CONSENT_POLICY_VERSION,
                  updatedAt: "2026-12-14T10:00:00.000Z",
                }),
              }
            : undefined,
      },
    } as unknown as NextRequest;
    expect(hasExternalAiConsent(reqWithUserACookie, undefined, userB)).toBe(false);

    const revokedUserA = {
      id: "user-a",
      user_metadata: {
        aiConsent: {
          granted: false,
          policyVersion: AI_CONSENT_POLICY_VERSION,
          updatedAt: "2026-12-14T10:05:00.000Z",
        },
      },
    };
    const revokedState = getUserAiConsentState(reqWithoutCookie, revokedUserA);
    expect(revokedState.granted).toBe(false);
    expect(revokedState.declined).toBe(true);
    expect(hasExternalAiConsent(reqWithoutCookie, undefined, revokedUserA)).toBe(false);
  });

  it("validates jobMatchInsightSchema and careerInsightsOutputSchema", () => {
    const matchParsed = jobMatchInsightSchema.safeParse({
      explanation: "Strong backend match with TypeScript and PostgreSQL.",
      skillGaps: ["Kubernetes"],
      learningAreas: null,
    });
    expect(matchParsed.success).toBe(true);
    if (matchParsed.success) {
      expect(matchParsed.data.learningAreas).toEqual([]);
    }

    const careerParsed = careerInsightsOutputSchema.safeParse({
      targetRoles: ["Backend Engineer"],
      strengths: ["TypeScript"],
      skillGaps: ["Docker"],
      actionPlan: ["Build containerized service"],
      jobRecommendations: [
        {
          jobId: "job-1",
          title: "Backend Engineer",
          company: "Razorpay",
          fitReason: "Strong TypeScript match",
          priority: "high",
        },
      ],
    });
    expect(careerParsed.success).toBe(true);
    if (careerParsed.success) {
      expect(careerParsed.data.jobRecommendations[0]?.priority).toBe("HIGH");
    }
  });
});

describe("Deterministic profile-grounded AI fallbacks", () => {
  const profile = {
    fullName: "Ada Lovelace",
    summary: "Backend engineer focused on distributed systems.",
    skills: [{ name: "TypeScript" }, { name: "PostgreSQL" }],
    experiences: [
      {
        title: "Software Engineer",
        company: "Analytical Engines",
        highlights: ["Built fault-tolerant job queues"],
      },
    ],
    projects: [{ name: "CompilerKit", technologies: ["Rust", "LLVM"] }],
    educations: [{ degree: "B.S. Computer Science", institution: "University of London" }],
  };

  it("builds deterministic application answer grounded in profile", () => {
    const out = buildDeterministicApplicationAnswer({
      question: "Why are you a fit?",
      tone: "PROFESSIONAL",
      action: "GENERATE",
      profile,
      job: { title: "Backend Engineer", company: "Stripe" },
    });
    expect(out.answer).toContain("Analytical Engines");
    expect(out.groundedFactsUsed.length).toBeGreaterThan(0);
  });

  it("builds deterministic cover letter without inventing facts", () => {
    const out = buildDeterministicCoverLetter({
      profile,
      company: "Stripe",
      roleTitle: "Backend Engineer",
      tone: "PROFESSIONAL",
    });
    expect(out.content).toContain("Ada Lovelace");
    expect(out.content).toContain("Stripe");
    expect(out.content).toContain("TypeScript");
  });

  it("builds deterministic interview questions and rubric feedback", () => {
    const qs = buildDeterministicInterviewQuestions({
      roleTitle: "Backend Engineer",
      company: "Stripe",
      interviewType: "MIXED",
      profile,
    });
    expect(qs.questions.length).toBe(6);

    const fb = buildDeterministicInterviewFeedback({
      question: qs.questions[0]!.question,
      framework: "STAR",
      userAnswer:
        "When I worked at my previous team, I designed and implemented a caching layer that reduced latency and improved reliability.",
    });
    expect(fb.score).toBeGreaterThanOrEqual(3);
    expect(fb.score).toBeLessThanOrEqual(10);
  });

  it("extracts deterministic job analysis skills and metadata", () => {
    const analysis = buildDeterministicJobAnalysis({
      title: "Full Stack Engineer",
      company: "Acme",
      description:
        "We are seeking a Remote Full Stack Engineer with 3+ years of experience in TypeScript, React, PostgreSQL, and Docker. Bachelor's degree preferred.",
    });
    expect(analysis.technicalSkills).toContain("TypeScript");
    expect(analysis.technicalSkills).toContain("PostgreSQL");
    expect(analysis.extractedLocation).toBe("Remote");
  });
});
