import { act, cleanup, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, type JSX, type ReactNode } from "react";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HomePage from "../app/page";
import EmpiresPage from "../app/empires/page";
import EmpireDetailPage from "../app/empires/[empireId]/page";
import { empireIconMap } from "../components/icons/EmpireIcons";
import { StoryOwl } from "../components/icons/StoryOwl";
import { LoadingDuel } from "../components/ui/LoadingDuel";
import { useNavigationProgress } from "../components/ui/NavigationProgress";
import {
  BookmarkListSkeleton,
  ChatBubbleSkeleton,
  ChatSkeleton,
  EmpireCardSkeleton,
  EmpireGridSkeleton,
  Skeleton,
  StatsSkeleton,
  StoryCardSkeleton,
  StoryListSkeleton,
  StoryReaderSkeleton,
} from "../components/ui/Skeleton";
import { useLiveEmpires } from "../hooks/useLiveEmpires";
import { useAuthStore } from "../stores/authStore";
import { useEmpireStore } from "../stores/empireStore";

// Keep the Node module resolver while supplying a browser DOM to React.
const browser = await vi.hoisted(async () => {
  const { builtinEnvironments } = await import("vitest/environments");
  return builtinEnvironments.jsdom.setup(globalThis, {});
});
afterAll(async () => {
  await act(async () => {});
  await new Promise<void>((resolve) => setImmediate(resolve));
  await browser.teardown(globalThis);
});

// Resolve Next.js aliases to the real modules in Vitest's default runner.
vi.mock("@/components/icons/EmpireIcons", () => import("../components/icons/EmpireIcons"));
vi.mock("@/components/icons/StoryOwl", () => import("../components/icons/StoryOwl"));
vi.mock("@/components/ui/LoadingDuel", () => import("../components/ui/LoadingDuel"));
vi.mock("@/components/ui/NavigationProgress", () => import("../components/ui/NavigationProgress"));
vi.mock("@/components/ui/Skeleton", () => import("../components/ui/Skeleton"));
vi.mock("@/components/ui/SpeechBubble", () => import("../components/ui/SpeechBubble"));
vi.mock("@/hooks/useLiveEmpires", () => import("../hooks/useLiveEmpires"));
vi.mock("@/lib/api", () => import("../lib/api"));
vi.mock("@/lib/backend-url", () => import("../lib/backend-url"));
vi.mock("@/lib/empires", () => import("../lib/empires"));
vi.mock("@/lib/utils", () => import("../lib/utils"));
vi.mock("@/stores/authStore", () => import("../stores/authStore"));

const route = vi.hoisted(() => ({ empireId: "chola-empire" }));
vi.mock("next/navigation", () => ({ useParams: () => route }));
vi.mock("next/link", () => ({
  default: (props: ComponentProps<"a">) => <a {...props} />,
}));
vi.mock("@/lib/firebase", () => ({
  getFirebaseAuth: () => ({ currentUser: null }),
}));

// Render the content independently of frame playback and viewport animation.
vi.mock("framer-motion", async () => {
  const { createElement } = await import("react");
  const elements = new Map<string, (props: Record<string, unknown>) => ReactNode>();
  const motionProps = new Set([
    "animate", "exit", "initial", "layout", "transition", "variants",
    "viewport", "whileHover", "whileInView", "whileTap",
  ]);
  const motion = new Proxy({}, {
    get(_, tag: string) {
      if (!elements.has(tag)) {
        elements.set(tag, (props) => {
          const elementProps = Object.fromEntries(
            Object.entries(props).filter(([key]) => !motionProps.has(key)),
          );
          return createElement(tag as keyof JSX.IntrinsicElements, elementProps);
        });
      }
      return elements.get(tag);
    },
  });
  return {
    motion,
    AnimatePresence: ({ children }: { children: ReactNode }) => children,
    useScroll: () => ({ scrollY: 0 }),
    useTransform: () => undefined,
  };
});

const cacheKey = "live-empires-v1";
const fetchOffline = vi.fn<typeof fetch>();
const sampleUser = { uid: "fixture-reader", email: null, displayName: "Reader", photoURL: null };
const catalog = [
  ["chola-empire", "Chola Empire"],
  ["maurya-empire", "Maurya Empire"],
  ["gupta-empire", "Gupta Empire"],
  ["mughal-empire", "Mughal Empire"],
  ["vijayanagara-empire", "Vijayanagara Empire"],
  ["maratha-empire", "Maratha Empire"],
  ["sikh-empire", "Sikh Empire"],
  ["pallava-empire", "Pallava Empire"],
  ["ahom-kingdom", "Ahom Kingdom"],
  ["chera-dynasty", "Chera Dynasty"],
  ["delhi-sultanate", "Delhi Sultanate"],
  ["hoysala-empire", "Hoysala Empire"],
  ["kakatiya-dynasty", "Kakatiya Dynasty"],
  ["mysore-kingdom", "Mysore Kingdom"],
  ["pandya-dynasty", "Pandya Dynasty"],
  ["rajput-mewar", "Rajput Kingdoms (Mewar)"],
  ["rashtrakuta-empire", "Rashtrakuta Empire"],
  ["satavahana-empire", "Satavahana Empire"],
] as const;

function allowPointer({ coarse = false, reduced = false } = {}) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query === "(pointer: coarse)" ? coarse : reduced,
  }));
}

beforeEach(() => {
  route.empireId = "chola-empire";
  localStorage.clear();
  useEmpireStore.setState(useEmpireStore.getInitialState());
  useAuthStore.setState({ initialized: false, user: null });
  fetchOffline.mockReset();
  fetchOffline.mockRejectedValue(new Error("Unexpected request in an offline test"));
  vi.stubGlobal("fetch", fetchOffline);
  allowPointer();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function pendingResponse() {
  let resolve!: (value: Response) => void;
  const pending = new Promise<Response>((accept) => { resolve = accept; });
  fetchOffline.mockReturnValueOnce(pending);
  return async (data: unknown, status = 200) => {
    await act(async () => resolve(Response.json(data, { status })));
  };
}

function apiRequests() {
  return fetchOffline.mock.calls.map(([request]) => {
    const url = new URL(String(request));
    return url.pathname + url.search;
  });
}

function expectedCards(
  rows: ReadonlyArray<readonly [string, string]>,
  live: string[] = [],
) {
  return rows.map(([id, name]) => ({
    name,
    label: name + (live.includes(id) ? " is live" : " is coming soon"),
    href: `/empires/${id}/`,
  }));
}

function catalogCards() {
  return screen.getAllByRole("link", { name: / is (live|coming soon)$/ }).map((a) => ({
    name: within(a).getByRole("heading", { level: 3 }).textContent,
    label: a.getAttribute("aria-label"),
    href: a.getAttribute("href"),
  }));
}

describe("the home and library routes", () => {
  it("starts with the curated library and promotes published empires in curated order", async () => {
    const respond = pendingResponse();
    render(<EmpiresPage />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Explore the Empires");
    expect(catalogCards()).toEqual(expectedCards(catalog));
    expect(useNavigationProgress.getState().active).toBe(1);
    await respond({
      items: [
        { id: "satavahana-empire", publishedStoryCount: 1 },
        { id: "gupta-empire", publishedStoryCount: 2 },
        { id: "fixture-unknown", publishedStoryCount: 10 },
      ],
    });
    const ordered = [catalog[2], catalog[17], ...catalog.filter(([id]) =>
      id !== "gupta-empire" && id !== "satavahana-empire")];
    expect(catalogCards()).toEqual(expectedCards(ordered, ["gupta-empire", "satavahana-empire"]));
    expect(apiRequests()).toEqual(["/api/v1/empires?limit=200&offset=0"]);
    expect(useNavigationProgress.getState().active).toBe(0);

    const chola = screen.getByRole("link", { name: "Chola Empire is coming soon" });
    expect(chola.textContent).toBe(
      "Coming soonChola EmpireSouth India, Sri Lanka, Southeast Asia"
      + "Masters of the sea who built temples of bronze and stone across the Indian Ocean."
      + "c. 300 BCE – 1279 CEView stories",
    );
    const image = within(chola).getByRole("img", { name: "Chola Empire" }) as HTMLImageElement;
    expect(image.getAttribute("src")).toBe("/images/empires/chola-empire.jpg");
    fireEvent.error(image);
    expect(image.style.display).toBe("none");
  });

  it("shows the registration action to guests and groups live titles above the rest", async () => {
    const respond = pendingResponse();
    render(<HomePage />);
    expect(screen.getByRole("link", { name: "Open the Library" }).getAttribute("href")).toBe("/empires/");
    expect(screen.getByRole("link", { name: "Start Reading" }).getAttribute("href")).toBe("/auth/register/");
    expect(screen.queryByRole("heading", { name: "Ready to read" })).toBeNull();
    expect(catalogCards()).toEqual(expectedCards(catalog));
    await respond({ items: [{ id: "maurya-empire", publishedStoryCount: 3 }] });
    expect(screen.getByRole("heading", { name: "Ready to read" }).textContent).toBe("Ready to read");
    expect(screen.getByText("1 live").textContent).toBe("1 live");
    expect(screen.getByRole("heading", { name: "Coming soon" }).nextElementSibling?.textContent).toBe("17");
    expect(catalogCards()).toEqual(expectedCards(
      [catalog[1], ...catalog.filter(([id]) => id !== "maurya-empire")],
      ["maurya-empire"],
    ));
    const maurya = screen.getByRole("link", { name: "Maurya Empire is live" });
    expect(maurya.textContent).toBe(
      "LiveMaurya EmpireMost of the Indian subcontinent"
      + "The first pan-Indian empire, where Ashoka turned from conqueror to philosopher-king."
      + "322 – 185 BCEExplore",
    );
    act(() => useAuthStore.getState().setUser(sampleUser));
    expect(screen.queryByRole("link", { name: "Start Reading" })).toBeNull();
    expect(screen.getByRole("link", { name: "Open the Library" }).getAttribute("href")).toBe("/empires/");
  });
});

describe("the saved catalog snapshot", () => {
  const prior = {
    "chola-empire": { id: "chola-empire", name: "A remote override", storyCount: 8, publishedStoryCount: 4 },
  };
  const chola = {
    id: "chola-empire",
    name: "Chola Empire",
    region: "South India, Sri Lanka, Southeast Asia",
    timePeriod: "c. 300 BCE – 1279 CE",
    description: "Masters of the sea who built temples of bronze and stone across the Indian Ocean.",
    color: "#B7410E",
    icon: "chola-empire",
    imageUrl: "/images/empires/chola-empire.jpg",
  };

  it("reads the previous snapshot, overlays counts only, and replaces the persisted snapshot", async () => {
    localStorage.setItem(cacheKey, JSON.stringify(prior));
    const respond = pendingResponse();
    const { result } = renderHook(useLiveEmpires);
    expect(result.current.empires[0]).toEqual({
      ...chola, storyCount: 8, publishedStoryCount: 4, liveStoryCount: 4, status: "live",
    });
    const fresh = { id: "maurya-empire", storyCount: 2, publishedStoryCount: 0 };
    await respond({ items: [fresh] });
    expect(result.current.empires[0]).toEqual({
      ...chola, storyCount: undefined, publishedStoryCount: 0, liveStoryCount: 0, status: "soon",
    });
    expect(JSON.parse(localStorage.getItem(cacheKey)!)).toEqual({ "maurya-empire": fresh });
  });

  it("keeps the cached catalog when the request fails", async () => {
    localStorage.setItem(cacheKey, JSON.stringify(prior));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const failure = new Error("Offline fixture");
    fetchOffline.mockRejectedValueOnce(failure);
    const { result } = renderHook(useLiveEmpires);
    await waitFor(() => expect(useNavigationProgress.getState().active).toBe(0));
    expect(consoleError.mock.calls).toEqual([["Failed to fetch live empire status", failure]]);
    expect(result.current.empires[0]).toEqual({
      ...chola, storyCount: 8, publishedStoryCount: 4, liveStoryCount: 4, status: "live",
    });
    expect(localStorage.getItem(cacheKey)).toBe(JSON.stringify(prior));
  });

  it("ignores malformed local data and accepts responses with no item list", async () => {
    localStorage.setItem(cacheKey, "{malformed");
    const respond = pendingResponse();
    const { result } = renderHook(useLiveEmpires);
    const noLiveTitles = catalog.map(([id]) => [id, 0, "soon"]);
    const status = () => result.current.empires.map((empire) => [
      empire.id, empire.liveStoryCount, empire.status,
    ]);
    expect(status()).toEqual(noLiveTitles);
    await respond({});
    expect(status()).toEqual(noLiveTitles);
    expect(localStorage.getItem(cacheKey)).toBe("{}");
  });

  it("shows fresh data even when persistence fails", async () => {
    const respond = pendingResponse();
    const { result } = renderHook(useLiveEmpires);
    const storage = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("Fixture quota", "QuotaExceededError");
    });
    await respond({ items: [{ id: "chola-empire", storyCount: 2, publishedStoryCount: "2" }] });
    expect(result.current.empires[0]).toEqual({
      ...chola, storyCount: 2, publishedStoryCount: 2, liveStoryCount: 2, status: "live",
    });
    expect(storage).toHaveBeenCalledOnce();
    expect(localStorage.getItem(cacheKey)).toBeNull();
    expect(useNavigationProgress.getState().active).toBe(0);
  });

  it("discards responses delivered after a caller leaves the catalog", async () => {
    const respond = pendingResponse();
    const { unmount } = renderHook(useLiveEmpires);
    expect(useNavigationProgress.getState().active).toBe(1);
    unmount();
    expect(useNavigationProgress.getState().active).toBe(0);
    await respond({ items: [{ id: "chola-empire", publishedStoryCount: 9 }] });
    expect(localStorage.getItem(cacheKey)).toBeNull();
  });
});

describe("the empire detail route", () => {
  it("links back to the catalog for an unknown empire", () => {
    route.empireId = "fixture-unknown";
    render(<EmpireDetailPage />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Empire not found");
    expect(screen.getByRole("link", { name: "Back to all empires" }).getAttribute("href")).toBe("/empires/");
    expect(apiRequests()).toEqual([]);
  });

  it("waits for account initialization, then refuses to load a guest's story list", () => {
    render(<EmpireDetailPage />);
    expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual(["Chola Empire", "Stories"]);
    expect(screen.getByText("Checking your reader account...").textContent).toBe("Checking your reader account...");
    expect(apiRequests()).toEqual([]);
    act(() => useAuthStore.getState().setInitialized());
    expect(screen.queryByText("Checking your reader account...")).toBeNull();
    expect(screen.getByRole("heading", { name: "Sign in to read stories" }).textContent).toBe("Sign in to read stories");
    const login = screen.getByRole("link", { name: "Sign in" });
    const register = screen.getByRole("link", { name: "Create account" });
    expect([login.getAttribute("href"), register.getAttribute("href")]).toEqual([
      "/auth/login/?redirect=%2Fempires%2Fchola-empire%2F",
      "/auth/register/?redirect=%2Fempires%2Fchola-empire%2F",
    ]);
    expect(apiRequests()).toEqual([]);
  });

  it("loads signed-in stories, displays both thumbnail forms, and hides the list after sign-out", async () => {
    const respond = pendingResponse();
    useAuthStore.setState({ initialized: true, user: null });
    render(<EmpireDetailPage />);
    act(() => useAuthStore.getState().setUser(sampleUser));
    expect(screen.getByRole("status", { name: "Loading stories" }).getAttribute("aria-live")).toBe("polite");
    expect(useNavigationProgress.getState().active).toBe(1);
    await respond({
      items: [
        { id: "fixture-letter", title: "Harbor Letters", subtitle: "A reader's tale", summary: "A letter reaches port.", pages: [{}] },
        { id: "fixture-picture", title: "The Carved Door", imageUrls: ["/fixtures/door.jpg"], pages: [{}, {}] },
      ],
    });
    expect(apiRequests()).toEqual(["/api/v1/empires/chola-empire/stories"]);
    expect(useNavigationProgress.getState().active).toBe(0);
    expect(screen.queryByRole("status", { name: "Loading stories" })).toBeNull();
    expect(screen.getByText("2 stories").textContent).toBe("2 stories");
    const letter = screen.getByRole("link", { name: /Harbor Letters/ });
    const picture = screen.getByRole("link", { name: /The Carved Door/ });
    expect([letter, picture].map((link) => [link.getAttribute("href"), link.textContent])).toEqual([
      ["/empires/chola-empire/story/fixture-letter/", "H1 pagesHarbor LettersA reader's taleA letter reaches port.1 pagesRead me!"],
      ["/empires/chola-empire/story/fixture-picture/", "2 pagesThe Carved Door2 pagesRead me!"],
    ]);
    expect(within(letter).queryByRole("img")).toBeNull();
    const thumbnail = within(picture).getByRole("img", { name: "The Carved Door" }) as HTMLImageElement;
    expect(thumbnail.getAttribute("src")).toBe("/fixtures/door.jpg");
    fireEvent.error(thumbnail);
    expect(thumbnail.style.display).toBe("none");
    act(() => useAuthStore.getState().logout());
    expect(screen.queryByText("2 stories")).toBeNull();
    expect(screen.queryByRole("link", { name: /Harbor Letters/ })).toBeNull();
    expect(screen.getByRole("heading", { name: "Sign in to read stories" }).textContent).toBe("Sign in to read stories");
    expect(apiRequests()).toEqual(["/api/v1/empires/chola-empire/stories"]);
  });

  it("accepts the older stories response and uses a singular count", async () => {
    const respond = pendingResponse();
    useAuthStore.setState({ initialized: true, user: sampleUser });
    render(<EmpireDetailPage />);
    await respond({ stories: [{ id: "fixture-legacy", title: "Old Edition" }] });
    expect(screen.getByText("1 story").textContent).toBe("1 story");
    expect(screen.getByRole("link", { name: /Old Edition/ }).textContent).toBe("O0 pagesOld Edition0 pagesRead me!");
  });

  it("shows the empty library message when a successful response has no stories", async () => {
    const respond = pendingResponse();
    useAuthStore.setState({ initialized: true, user: sampleUser });
    render(<EmpireDetailPage />);
    await respond({});
    expect(screen.getByText("0 stories").textContent).toBe("0 stories");
    expect(screen.getByRole("heading", { name: "No stories yet" }).textContent).toBe("No stories yet");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("offers to retry after an unsuccessful response", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const respond = pendingResponse();
    useAuthStore.setState({ initialized: true, user: sampleUser });
    render(<EmpireDetailPage />);
    await respond({ detail: "Fixture failure" }, 503);
    expect(screen.getByText("Hmm, the stories got lost in the archives.").textContent).toBe(
      "Hmm, the stories got lost in the archives.",
    );
    expect(screen.getByRole("button", { name: "Try again" }).textContent).toBe("Try again");
    expect(screen.queryByRole("heading", { name: "No stories yet" })).toBeNull();
    expect(useNavigationProgress.getState().active).toBe(0);
  });

  it("ignores a previous empire's response after moving to a different empire", async () => {
    const oldResponse = pendingResponse();
    const newResponse = pendingResponse();
    useAuthStore.setState({ initialized: true, user: sampleUser });
    const view = render(<EmpireDetailPage />);
    route.empireId = "gupta-empire";
    view.rerender(<EmpireDetailPage />);
    await oldResponse({ items: [{ id: "fixture-old", title: "Old Empire Story" }] });
    expect(screen.queryByText("Old Empire Story")).toBeNull();
    expect(screen.getByRole("status", { name: "Loading stories" }).getAttribute("aria-live")).toBe("polite");
    await newResponse({ items: [{ id: "fixture-current", title: "Current Empire Story" }] });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Gupta Empire");
    expect(screen.getByRole("link", { name: /Current Empire Story/ }).getAttribute("href")).toBe(
      "/empires/gupta-empire/story/fixture-current/",
    );
    expect(apiRequests()).toEqual([
      "/api/v1/empires/chola-empire/stories",
      "/api/v1/empires/gupta-empire/stories",
    ]);
  });
});

it("sets and clears the selected empire, query and region independently", () => {
  const values = () => {
    const { selectedEmpireId, searchQuery, selectedRegion } = useEmpireStore.getState();
    return { selectedEmpireId, searchQuery, selectedRegion };
  };
  const store = useEmpireStore.getState();
  expect(values()).toEqual({ selectedEmpireId: null, searchQuery: "", selectedRegion: null });
  store.setSelectedEmpire("chola-empire");
  expect(values()).toEqual({ selectedEmpireId: "chola-empire", searchQuery: "", selectedRegion: null });
  store.setSearchQuery("sea");
  expect(values()).toEqual({ selectedEmpireId: "chola-empire", searchQuery: "sea", selectedRegion: null });
  store.setSelectedRegion("South India");
  expect(values()).toEqual({ selectedEmpireId: "chola-empire", searchQuery: "sea", selectedRegion: "South India" });
  store.setSelectedEmpire(null);
  expect(values()).toEqual({ selectedEmpireId: null, searchQuery: "sea", selectedRegion: "South India" });
  store.setSearchQuery("");
  expect(values()).toEqual({ selectedEmpireId: null, searchQuery: "", selectedRegion: "South India" });
  store.setSelectedRegion(null);
  expect(values()).toEqual({ selectedEmpireId: null, searchQuery: "", selectedRegion: null });
});

const symbolShapes = [
  ["chola-empire", 11, 1, 0],
  ["maurya-empire", 7, 2, 0],
  ["gupta-empire", 2, 1, 0],
  ["mughal-empire", 11, 0, 0],
  ["vijayanagara-empire", 14, 3, 0],
  ["maratha-empire", 9, 0, 0],
  ["sikh-empire", 5, 2, 0],
  ["pallava-empire", 13, 0, 0],
  ["ahom-kingdom", 8, 1, 0],
  ["chera-dynasty", 7, 0, 0],
  ["delhi-sultanate", 10, 0, 0],
  ["hoysala-empire", 10, 1, 0],
  ["kakatiya-dynasty", 15, 0, 1],
  ["mysore-kingdom", 12, 0, 0],
  ["pandya-dynasty", 6, 1, 0],
  ["rajput-mewar", 21, 0, 0],
  ["rashtrakuta-empire", 11, 1, 0],
  ["satavahana-empire", 16, 1, 0],
] as const;

it.each(symbolShapes)("renders the %s icon at the requested size", (id, paths, circles, ellipses) => {
  const Icon = empireIconMap[id];
  const { container } = render(<Icon size={37} className="fixture-icon" />);
  const svg = container.querySelector("svg");
  expect(svg).not.toBeNull();
  expect(["width", "height", "viewBox", "class", "stroke"].map((attribute) => svg?.getAttribute(attribute))).toEqual([
    "37", "37", "0 0 24 24", "fixture-icon", "currentColor",
  ]);
  expect(["path", "circle", "ellipse"].map((tag) => svg?.querySelectorAll(tag).length)).toEqual([
    paths, circles, ellipses,
  ]);
});

describe("the story owl", () => {
  it.each([
    ["idle", "", null],
    ["think", "?", null],
    ["sleep", "zZ", "M20 24 Q25 27 30 24"],
    ["read", "", "M12 0 L12 14"],
    ["oops", "", "M0 1 L12 1 M0 3 L12 3 M0 2.5 L2 2.5 M12 2.5 L10 2.5"],
  ] as const)("renders its %s pose", (pose, content, extraPath) => {
    const { container } = render(<StoryOwl pose={pose} crown={false} size={36} />);
    const svg = container.querySelector("svg")!;
    expect([svg.getAttribute("width"), svg.getAttribute("height"), svg.getAttribute("aria-hidden"), svg.textContent]).toEqual([
      "36", "36", "true", content,
    ]);
    expect(svg.querySelector('path[d="M22 8 L26 2 L32 6 L38 2 L42 8 L40 12 L24 12 Z"]')).toBeNull();
    if (extraPath) {
      expect(svg.querySelector(`path[d="${extraPath}"]`)).not.toBeNull();
    }
  });

  it("renders the waving, pointing and celebration accents", () => {
    const view = render(<StoryOwl pose="wave" />);
    expect(view.container.querySelectorAll(".animate-wave-wing")).toHaveLength(1);
    view.rerender(<StoryOwl pose="wave" animate={false} />);
    expect(view.container.querySelector(".animate-wave-wing")).toBeNull();
    view.rerender(<StoryOwl pose="point" />);
    expect(view.container.querySelector('[style*="rotate(15 16 40)"]')).not.toBeNull();
    view.rerender(<StoryOwl pose="celebrate" />);
    expect(view.container.querySelectorAll('circle[r="1.5"]')).toHaveLength(4);
  });

  it("hops only when requested and settles afterward", () => {
    vi.useFakeTimers();
    const view = render(<StoryOwl />);
    const owl = view.container.querySelector("svg")!;
    fireEvent.click(owl);
    expect(owl.classList.contains("animate-hop")).toBe(false);
    view.rerender(<StoryOwl hopOnClick />);
    expect(owl.style.cursor).toBe("pointer");
    fireEvent.click(owl);
    expect(owl.classList.contains("animate-hop")).toBe(true);
    act(() => vi.runAllTimers());
    expect(owl.classList.contains("animate-hop")).toBe(false);
  });

  it("follows mouse movement on the next frame and cancels tracking on unmount", () => {
    const schedule = vi.fn<(callback: FrameRequestCallback) => number>().mockReturnValue(71);
    const cancel = vi.fn();
    vi.stubGlobal("requestAnimationFrame", schedule);
    vi.stubGlobal("cancelAnimationFrame", cancel);
    const { container, unmount } = render(<StoryOwl followCursor />);
    const pupils = container.querySelector<SVGGElement>(".animate-blink")!;
    expect(pupils.style.transform).toBe("");
    fireEvent.mouseMove(window, { clientX: window.innerWidth, clientY: 0 });
    fireEvent.mouseMove(window, { clientX: window.innerWidth, clientY: 0 });
    expect(schedule).toHaveBeenCalledOnce();
    schedule.mock.calls[0][0](0);
    expect(pupils.style.transform).toMatch(/^translate\(0\.\d+px, -0\.\d+px\)$/);
    expect(schedule).toHaveBeenCalledTimes(2);
    unmount();
    expect(cancel.mock.calls).toEqual([[71]]);
    fireEvent.mouseMove(window, { clientX: 0, clientY: window.innerHeight });
    expect(schedule).toHaveBeenCalledTimes(2);
  });

  it.each([
    { coarse: true, reduced: false },
    { coarse: false, reduced: true },
  ])("leaves gaze stationary for pointer preferences %j", (preferences) => {
    allowPointer(preferences);
    const schedule = vi.fn();
    vi.stubGlobal("requestAnimationFrame", schedule);
    const { container } = render(<StoryOwl followCursor />);
    fireEvent.mouseMove(window, { clientX: window.innerWidth, clientY: 0 });
    expect(schedule).not.toHaveBeenCalled();
    expect(container.querySelector<SVGGElement>(".animate-blink")?.style.transform).toBe("");
  });
});

describe("the loading views", () => {
  it("announces loading and renders the two fighters, their blades and the tinted clash", () => {
    const view = render(<LoadingDuel caption="Opening the archives…" tint="#228866" />);
    const status = screen.getByRole("status", { name: "Loading stories" });
    expect(status.getAttribute("aria-live")).toBe("polite");
    expect(status.style.borderColor).toBe("rgba(34, 136, 102, 0.25)");
    expect(view.container.textContent).toBe("Opening the archives…");
    const icons = [...status.querySelectorAll("svg")];
    expect(icons.map((svg) => svg.getAttribute("viewBox"))).toEqual([
      "0 0 48 64", "0 0 20 4", "0 0 14 14", "0 0 48 64", "0 0 20 4",
    ]);
    expect(icons.map((svg) => [
      svg.querySelector("ellipse")?.getAttribute("fill") ?? null,
      svg.querySelectorAll("rect").length,
      svg.querySelector("path")?.getAttribute("fill") ?? null,
    ])).toEqual([
      ["#000080", 0, "#000080"],
      [null, 4, null],
      [null, 0, "#228866"],
      ["#FFFFFF", 0, "none"],
      [null, 4, null],
    ]);
    view.rerender(<LoadingDuel />);
    expect(view.container.textContent).toBe("Gathering the stories…");
  });

  it("renders a plain shimmer and a tinted kids shimmer with supplementary styling", () => {
    const view = render(<Skeleton className="h-4" />);
    expect(view.container.firstElementChild?.getAttribute("class")).toBe("shimmer rounded-lg h-4");
    view.rerender(<Skeleton className="h-6 rounded-xl" kids tint="#228866" />);
    const skeleton = view.container.firstElementChild as HTMLDivElement;
    expect(skeleton.className).toBe("shimmer-kids h-6 rounded-xl");
    expect(skeleton.style.backgroundSize).toBe("200% 100%");
    expect(skeleton.style.background).toContain("#228866");
  });

  it("renders card skeletons and repeats the caller's grid palette without adding cards", () => {
    const view = render(<EmpireCardSkeleton />);
    expect(view.container.querySelectorAll(".shimmer-kids")).toHaveLength(7);
    view.rerender(<EmpireGridSkeleton count={3} tints={["#228866", "#668822"]} />);
    const grid = view.container.firstElementChild!;
    expect(grid.children).toHaveLength(3);
    const tint = (color: string) => {
      const node = document.createElement("div");
      node.style.background = color;
      return node.style.background;
    };
    expect([...grid.children].map((card) => ({
      placeholders: card.querySelectorAll(".shimmer-kids").length,
      tint: (card.firstElementChild as HTMLDivElement).style.background,
    }))).toEqual([
      { placeholders: 7, tint: tint("#2288661A") },
      { placeholders: 7, tint: tint("#6688221A") },
      { placeholders: 7, tint: tint("#2288661A") },
    ]);
    view.rerender(<EmpireGridSkeleton count={0} />);
    expect(view.container.firstElementChild?.children).toHaveLength(0);
  });

  it("renders a story-card layout, a list, and a reader placeholder with a subtitle", () => {
    const view = render(<StoryCardSkeleton />);
    expect(view.container.querySelectorAll(".shimmer-kids")).toHaveLength(6);
    view.rerender(<StoryListSkeleton />);
    expect(view.container.firstElementChild?.children).toHaveLength(4);
    expect(view.container.querySelectorAll(".shimmer-kids")).toHaveLength(24);
    view.rerender(<StoryListSkeleton count={0} />);
    expect(view.container.firstElementChild?.children).toHaveLength(0);
    view.rerender(<StoryReaderSkeleton />);
    expect(view.container.textContent).toBe("Opening the book…");
    expect(view.container.querySelectorAll(".shimmer-kids")).toHaveLength(10);
    view.rerender(<StoryReaderSkeleton subtitle="Reopening chapter…" />);
    expect(view.container.textContent).toBe("Reopening chapter…");
  });

  it("renders the stats, bookmark and paired chat placeholders", () => {
    const view = render(<StatsSkeleton />);
    expect(view.container.firstElementChild?.children).toHaveLength(3);
    expect(view.container.querySelectorAll(".shimmer-kids")).toHaveLength(9);
    view.rerender(<BookmarkListSkeleton />);
    expect(view.container.firstElementChild?.children).toHaveLength(2);
    expect(view.container.querySelectorAll(".shimmer-kids")).toHaveLength(8);
    view.rerender(<ChatBubbleSkeleton />);
    expect(view.container.firstElementChild?.getAttribute("class")).toBe("flex justify-start");
    view.rerender(<ChatBubbleSkeleton role="user" />);
    expect(view.container.firstElementChild?.getAttribute("class")).toBe("flex justify-end");
    view.rerender(<ChatSkeleton />);
    expect([...view.container.firstElementChild!.children].map((bubble) => [
      bubble.getAttribute("class"), bubble.querySelectorAll(".shimmer-kids").length,
    ])).toEqual([
      ["flex justify-start", 2],
      ["flex justify-end", 2],
    ]);
  });
});
