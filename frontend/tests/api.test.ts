import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getFirebaseAuth } = vi.hoisted(() => ({ getFirebaseAuth: vi.fn() }));
vi.mock("@/lib/firebase", () => ({ getFirebaseAuth }));

import { api } from "../lib/api";

// Keep the Node module resolver while supplying a browser DOM to React.
const browser = await vi.hoisted(async () => {
  const { builtinEnvironments } = await import("vitest/environments");
  return builtinEnvironments.jsdom.setup(globalThis, {});
});
afterAll(async () => { await browser.teardown(globalThis); });

// Resolve Next.js aliases to the real modules in Vitest's default runner.
vi.mock("@/lib/backend-url", () => import("../lib/backend-url"));

const base = "https://backend.example.test/api/v1";
const fetchStub = vi.fn<typeof fetch>();

type Exchange = {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | null;
};

const exchange = (
  route: string,
  method = "GET",
  body: unknown = null,
  token?: string,
): Exchange => ({
  url: base + route,
  method,
  headers: {
    "content-type": "application/json",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  },
  body: body === null ? null : JSON.stringify(body),
});

function requests(): Exchange[] {
  return fetchStub.mock.calls.map(([input, init]) => ({
    url: String(input),
    method: init?.method ?? "GET",
    headers: Object.fromEntries(new Headers(init?.headers).entries()),
    body: typeof init?.body === "string" ? init.body : null,
  }));
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  localStorage.clear();
  getFirebaseAuth.mockReset().mockReturnValue({ currentUser: null });
  fetchStub.mockReset().mockImplementation(async () => {
    throw new Error("Unexpected request");
  });
  vi.stubGlobal("fetch", fetchStub);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("frontend HTTP client", () => {
  let client: typeof api;

  beforeEach(async () => {
    vi.stubEnv("NEXT_PUBLIC_BACKEND_URL", "https://backend.example.test/");
    vi.resetModules();
    client = (await import("../lib/api")).api;
  });

  const story = { id: "tale-1", title: "The Lantern", paragraphs: ["On the river."] };
  const qa = {
    question: "Who found the lantern?",
    empireId: "river",
    storyTitle: "The Lantern",
    storyText: "On the river.",
    pageNumber: 2,
    conversation: [{ role: "assistant" as const, content: "Ask about the story." }],
  };

  const examples: [string, (client: typeof api) => Promise<unknown>, Exchange, unknown][] = [
    ["default catalog", (c) => c.getEmpires(), exchange("/empires?limit=200&offset=0"),
      { items: [{ id: "river", name: "River Kingdom" }], total: 1 }],
    ["paginated catalog", (c) => c.getEmpires(5, 10), exchange("/empires?limit=5&offset=10"),
      { items: [], total: 1 }],
    ["empire", (c) => c.getEmpire("river"), exchange("/empires/river"),
      { id: "river", name: "River Kingdom" }],
    ["empire stories", (c) => c.getStories("river"), exchange("/empires/river/stories"),
      { items: [story], total: 1 }],
    ["story", (c) => c.getStory("tale-1"), exchange("/stories/tale-1"), story],
    ["reader question", (c) => c.askReaderQuestion("tale-1", qa),
      exchange("/stories/tale-1/reader-qa", "POST", qa),
      { answer: "A boat keeper.", remaining: 2 }],
    ["reading progress", (c) => c.getProgress("tale-1"), exchange("/me/progress/tale-1"),
      { storyId: "tale-1", lastPageRead: 1, isCompleted: false }],
    ["saved progress", (c) => c.saveProgress("tale-1", 4, true),
      exchange("/me/progress/tale-1", "PATCH", { lastPageRead: 4, isCompleted: true }),
      { storyId: "tale-1", lastPageRead: 4, isCompleted: true }],
    ["token verification", (c) => c.verifyToken("submitted-fixture"),
      exchange("/auth/verify", "POST", { idToken: "submitted-fixture" }),
      { uid: "reader-1", email: "reader@example.test", verified: true }],
  ];

  it.each(examples)("%s sends the complete request and returns the whole JSON response",
    async (_name, call, request, result) => {
      fetchStub.mockResolvedValueOnce(json(result));
      await expect(call(client)).resolves.toEqual(result);
      expect(requests()).toEqual([request]);
      expect(localStorage.getItem("id_token")).toBeNull();
    });

  it("uses and retains the stored token when Firebase has no current user", async () => {
    localStorage.setItem("id_token", "cache-fixture");
    fetchStub.mockResolvedValueOnce(json(story));
    await expect(client.getStory("tale-1")).resolves.toEqual(story);
    expect(requests()).toEqual([exchange("/stories/tale-1", "GET", null, "cache-fixture")]);
    expect(localStorage.getItem("id_token")).toBe("cache-fixture");
  });

  it("stores an active user's token, then refreshes it once on 401 and repeats the whole write", async () => {
    const getIdToken = vi.fn()
      .mockResolvedValueOnce("expired-fixture")
      .mockResolvedValueOnce("renewed-fixture")
      .mockResolvedValueOnce("renewed-fixture");
    getFirebaseAuth.mockReturnValue({ currentUser: { getIdToken } });
    localStorage.setItem("id_token", "cache-fixture");
    const write = { lastPageRead: 4, isCompleted: true };
    const saved = { storyId: "tale-1", ...write };
    fetchStub.mockResolvedValueOnce(json({ detail: "Expired session" }, 401)).mockResolvedValueOnce(json(saved));

    await expect(client.saveProgress("tale-1", 4, true)).resolves.toEqual(saved);
    expect(getIdToken.mock.calls).toEqual([[false], [true], [false]]);
    expect(requests()).toEqual([
      exchange("/me/progress/tale-1", "PATCH", write, "expired-fixture"),
      exchange("/me/progress/tale-1", "PATCH", write, "renewed-fixture"),
    ]);
    expect(localStorage.getItem("id_token")).toBe("renewed-fixture");
  });

  it("reports the second 401 without refreshing again", async () => {
    const getIdToken = vi.fn()
      .mockResolvedValueOnce("before-fixture")
      .mockResolvedValueOnce("after-fixture")
      .mockResolvedValueOnce("after-fixture");
    getFirebaseAuth.mockReturnValue({ currentUser: { getIdToken } });
    fetchStub.mockResolvedValueOnce(json({ detail: "First rejection" }, 401))
      .mockResolvedValueOnce(json({ detail: "Second rejection" }, 401));
    await expect(client.getStory("tale-1")).rejects.toEqual(new Error("Second rejection"));
    expect(requests()).toEqual([
      exchange("/stories/tale-1", "GET", null, "before-fixture"),
      exchange("/stories/tale-1", "GET", null, "after-fixture"),
    ]);
    expect(getIdToken.mock.calls).toEqual([[false], [true], [false]]);
    expect(localStorage.getItem("id_token")).toBe("after-fixture");
  });

  it.each([null, "same-fixture"])("reports a rejected token when refresh leaves the credential at %s",
    async (token) => {
      const getIdToken = vi.fn().mockResolvedValue(token);
      if (token) getFirebaseAuth.mockReturnValue({ currentUser: { getIdToken } });
      fetchStub.mockResolvedValueOnce(json({ detail: "Token rejected" }, 401));
      await expect(client.verifyToken("invalid-fixture")).rejects.toEqual(new Error("Token rejected"));
      expect(requests()).toEqual([
        exchange("/auth/verify", "POST", { idToken: "invalid-fixture" }, token ?? undefined),
      ]);
      expect(getIdToken.mock.calls).toEqual(token ? [[false], [true]] : []);
      expect(localStorage.getItem("id_token")).toBe(token);
    });

  it("keeps the cached token when Firebase's token read fails", async () => {
    const failure = new Error("Offline identity provider");
    const getIdToken = vi.fn().mockRejectedValue(failure);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    getFirebaseAuth.mockReturnValue({ currentUser: { getIdToken } });
    localStorage.setItem("id_token", "cache-fixture");
    fetchStub.mockResolvedValueOnce(json(story));
    await expect(client.getStory("tale-1")).resolves.toEqual(story);
    expect(requests()).toEqual([exchange("/stories/tale-1", "GET", null, "cache-fixture")]);
    expect(log.mock.calls).toEqual([["Failed to refresh Firebase token", failure]]);
    expect(localStorage.getItem("id_token")).toBe("cache-fixture");
  });

  it("reports the status when the backend sends a non-JSON error", async () => {
    fetchStub.mockResolvedValueOnce(new Response("Unavailable", { status: 503 }));
    await expect(client.getStory("tale-1")).rejects.toEqual(new Error("API error: 503"));
    expect(requests()).toEqual([exchange("/stories/tale-1")]);
  });

  it("propagates an unavailable transport", async () => {
    const unavailable = new TypeError("Offline fixture");
    fetchStub.mockRejectedValueOnce(unavailable);
    await expect(client.getStory("tale-1")).rejects.toBe(unavailable);
    expect(requests()).toEqual([exchange("/stories/tale-1")]);
  });
});

describe("backend URL configuration", () => {
  it.each([
    ["", "http://localhost:8000/api/v1"],
    ["https://backend.example.test", base],
    ["https://backend.example.test/", base],
    ["https://backend.example.test/api/v1", base],
    ["https://backend.example.test/api/v1/", `${base}/api/v1`],
  ])("uses the current API base for configuration %j", async (configured, expected) => {
    vi.stubEnv("NEXT_PUBLIC_BACKEND_URL", configured);
    vi.resetModules();
    const { API_BASE, apiUrl } = await import("../lib/backend-url");
    expect(API_BASE).toBe(expected);
    expect([apiUrl("empires?limit=2"), apiUrl("/stories/one")]).toEqual([
      `${expected}/empires?limit=2`,
      `${expected}/stories/one`,
    ]);
  });
});
