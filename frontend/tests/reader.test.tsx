import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import StoryReaderPage from "../app/empires/[empireId]/story/[storyId]/page";
import BookReader from "../components/reader/BookReader";
import { ConfettiCannon, fireConfetti } from "../components/reader/Confetti";
import { ReaderQaHelp } from "../components/reader/ReaderQaHelp";
import { TypingDots } from "../components/reader/TypingDots";
import { API_BASE } from "../lib/backend-url";
import { renderSafeMarkdown } from "../lib/safe-markdown";
import { useAuthStore } from "../stores/authStore";
import { useReaderStore } from "../stores/readerStore";
import { useUiStore } from "../stores/uiStore";
import type { Story } from "../types";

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
vi.mock("@/components/icons/StoryOwl", () => import("../components/icons/StoryOwl"));
vi.mock("@/components/reader/BookReader", () => import("../components/reader/BookReader"));
vi.mock("@/components/reader/Confetti", () => import("../components/reader/Confetti"));
vi.mock("@/components/reader/ReaderQaHelp", () => import("../components/reader/ReaderQaHelp"));
vi.mock("@/components/ui/NavigationProgress", () => import("../components/ui/NavigationProgress"));
vi.mock("@/components/ui/Skeleton", () => import("../components/ui/Skeleton"));
vi.mock("@/lib/backend-url", () => import("../lib/backend-url"));
vi.mock("@/lib/empires", () => import("../lib/empires"));
vi.mock("@/lib/safe-markdown", () => import("../lib/safe-markdown"));
vi.mock("@/lib/utils", () => import("../lib/utils"));
vi.mock("@/stores/authStore", () => import("../stores/authStore"));
vi.mock("@/stores/readerStore", () => import("../stores/readerStore"));
vi.mock("@/stores/uiStore", () => import("../stores/uiStore"));

const services = vi.hoisted(() => ({
  params: { empireId: "chola-empire", storyId: "lantern" },
  ask: vi.fn(),
}));

vi.mock("next/navigation", () => ({ useParams: () => services.params }));
vi.mock("@/lib/api", () => ({ api: { askReaderQuestion: services.ask } }));

// Keep DOM interactions synchronous while jsdom supplies no layout or animation engine.
vi.mock("framer-motion", async () => {
  const { createElement, useRef } = await import("react");
  const elements: Record<string, React.ComponentType<Record<string, unknown>>> = {};
  return {
    AnimatePresence: ({ children }: React.PropsWithChildren) => children,
    motion: new Proxy(elements, {
      get(cache, tag: string) {
        cache[tag] ??= function MotionElement({
          animate, initial, exit, transition, whileHover, whileTap, whileInView,
          viewport, custom, drag, dragElastic, dragConstraints, onDrag, onDragEnd,
          ...props
        }: Record<string, unknown>) {
          const startX = useRef(0);
          if (drag === "x") {
            props.onPointerDown = (event: React.PointerEvent) => { startX.current = event.clientX; };
            if (typeof onDragEnd === "function") {
              props.onPointerUp = (event: React.PointerEvent) => {
                onDragEnd(event, { offset: { x: event.clientX - startX.current, y: 0 } });
              };
            }
          }
          return createElement(tag, props);
        };
        return cache[tag];
      },
    }),
  };
});

const readerKey = "indian-empires-reader";
const uiKey = "indian-empires-ui";
const user = { uid: "reader", email: null, displayName: "Test Reader", photoURL: null };
const story: Story = {
  id: "lantern",
  empireId: "chola-empire",
  title: "The Little Lantern",
  subtitle: "Tales from the river",
  summary: "A lantern helps two friends find home.",
  pages: [
    {
      number: 1,
      content: "# River bank\n\nThe **little lantern** shone & glowed.",
      imageUrl: "/lantern.png",
      imageDescription: "A paper lantern",
    },
    { number: 2, content: "They **crossed** the river." },
    { number: 3, content: "At last they found home." },
    { number: 4, content: "The end." },
  ],
};

function button(name: string) {
  return screen.getByRole("button", { name }) as HTMLButtonElement;
}

function signIn(cacheToken = true) {
  act(() => useAuthStore.getState().setUser(user));
  if (cacheToken) localStorage.setItem("id_token", "test-token");
}

function storage(key: string) {
  return JSON.parse(localStorage.getItem(key) ?? "null");
}

function page(number: number) {
  return screen.getByRole("region", { name: `Page ${number} of 4` });
}

function openChat() {
  fireEvent.click(button("Open chat helper"));
  return screen.getByRole("dialog", { name: "Story helper chat" });
}

function submitQuestion(value: string) {
  const input = screen.getByRole("textbox", { name: "Ask a question" });
  fireEvent.change(input, { target: { value } });
  fireEvent.submit(input.closest("form")!);
}

function offlineFetch() {
  return vi.fn(() => Promise.reject(new Error("Unexpected reader fetch")));
}

beforeEach(() => {
  useAuthStore.setState(useAuthStore.getInitialState(), true);
  useReaderStore.setState(useReaderStore.getInitialState(), true);
  useUiStore.setState(useUiStore.getInitialState(), true);
  localStorage.clear();
  services.ask.mockReset();
  services.params = { empireId: "chola-empire", storyId: "lantern" };
  vi.stubGlobal("fetch", offlineFetch());
  vi.stubGlobal("matchMedia", vi.fn((media: string) => ({ media, matches: false })));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("story reader route", () => {
  it("shows the loading caption, waits for auth, and links guests back to the requested story", () => {
    render(<StoryReaderPage />);
    expect(screen.getByText("Opening the book…").textContent).toBe("Opening the book…");
    act(() => useAuthStore.getState().setInitialized());
    expect(screen.getByRole("heading", { name: "Sign in to read" }).textContent).toBe("Sign in to read");
    expect(screen.getByRole("main").textContent).toContain("A free account is needed to read full stories.");
    expect(screen.getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")?.replace(/\/(?=\?|$)/g, "")])).toEqual([
      ["About", "/about"],
      ["Terms", "/terms"],
      ["Disclaimer", "/disclaimer"],
      ["Sign in", "/auth/login?redirect=/empires/chola-empire/story/lantern"],
      ["Create free account", "/auth/register?redirect=/empires/chola-empire/story/lantern"],
    ]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("opens the requested story for a signed-in reader", async () => {
    signIn();
    useAuthStore.getState().setInitialized();
    const response = vi.fn().mockResolvedValue(new Response(JSON.stringify(story), { status: 200 }));
    vi.stubGlobal("fetch", response);
    render(<StoryReaderPage />);
    await screen.findByRole("heading", { name: story.title });
    expect(response.mock.calls).toEqual([[`${API_BASE}/stories/lantern`]]);
    expect(page(1).querySelector(".reader-story-prose")?.innerHTML).toBe(
      "<h1>River bank</h1>\n<p>The <strong>little lantern</strong> shone &amp; glowed.</p>\n",
    );
    expect(useUiStore.getState().storiesOpened).toEqual(["lantern"]);
  });

  it.each([404, 503])("renders the same recovery UI for HTTP %s", async (status) => {
    signIn();
    useAuthStore.getState().setInitialized();
    const response = vi.fn().mockResolvedValue(new Response(null, { status }));
    vi.stubGlobal("fetch", response);
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<StoryReaderPage />);
    await screen.findByRole("heading", { name: "This story wandered off" });
    expect(screen.getByText("Could not load the story. Try again later.").textContent)
      .toBe("Could not load the story. Try again later.");
    expect(screen.getByRole("link", { name: "Back to Chola Empire" }).getAttribute("href")?.replace(/\/$/, "")).toBe("/empires/chola-empire");
    expect(response.mock.calls).toEqual([[`${API_BASE}/stories/lantern`]]);
    expect(useUiStore.getState().storiesOpened).toEqual([]);
  });

  it("ignores a story response when the reader route has already unmounted", async () => {
    signIn();
    useAuthStore.getState().setInitialized();
    let reply!: (response: Response) => void;
    const response = vi.fn(() => new Promise<Response>((resolve) => { reply = resolve; }));
    vi.stubGlobal("fetch", response);
    const { unmount } = render(<StoryReaderPage />);
    expect(response.mock.calls).toEqual([[`${API_BASE}/stories/lantern`]]);
    unmount();
    await act(async () => { reply(new Response(JSON.stringify(story))); });
    expect(useUiStore.getState().storiesOpened).toEqual([]);
  });
});

describe("book reader", () => {
  it("renders a title page, hides a failed illustration, and shows page progress", () => {
    render(<BookReader story={story} />);
    const title = page(1);
    expect(within(title).getByText("Title Page").textContent).toBe("Title Page");
    expect(within(title).getByText("1 / 4").textContent).toBe("1 / 4");
    const image = within(title).getByRole("img", { name: "A paper lantern" });
    expect(image.getAttribute("src")).toBe("/lantern.png");
    expect(screen.getByText("25%").textContent).toBe("25%");
    fireEvent.error(image);
    expect(within(title).queryByRole("img")).toBeNull();
    expect(within(title).queryByText("A paper lantern")).toBeNull();
    expect(within(title).getByText("little lantern").textContent).toBe("little lantern");

    fireEvent.click(button("Next page"));
    expect(page(2).querySelector(".reader-story-prose")?.innerHTML).toBe("<p>They <strong>crossed</strong> the river.</p>\n");
    expect(screen.getByText("50%").textContent).toBe("50%");
    expect(screen.getByText("2 pages left").textContent).toBe("2 pages left");
    expect(storage(readerKey).state.currentPage).toBe(1);
  });

  it("shows the empty reader state without a next-page action", () => {
    render(<BookReader story={{ ...story, pages: [] }} />);
    expect(screen.getByText("No pages to display").textContent).toBe("No pages to display");
    expect(screen.queryByRole("button", { name: "Next page" })).toBeNull();
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    expect(useReaderStore.getState().finishedStories).toEqual([]);
  });

  it("respects reader keyboard targets, page choices, and swipe thresholds", () => {
    const { container } = render(<BookReader story={story} />);
    expect(button("Previous page").disabled).toBe(true);
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    expect(page(1)).toBeTruthy();
    const input = document.createElement("input");
    container.appendChild(input);
    fireEvent.keyDown(input, { key: "ArrowRight" });
    expect(page(1)).toBeTruthy();

    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    expect(page(2)).toBeTruthy();
    fireEvent.keyDown(document.body, { key: " " });
    expect(page(3)).toBeTruthy();
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    expect(page(2)).toBeTruthy();

    fireEvent.click(screen.getByText("Page 2 of 4"));
    fireEvent.click(button("Go to page 4"));
    expect(page(4)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Go to page 2" })).toBeNull();
    expect(button("Next page").textContent).toBe("Finish");

    vi.stubGlobal("PointerEvent", MouseEvent);
    const swipe = (offset: number) => {
      const surface = screen.getByRole("region").parentElement!;
      fireEvent.pointerDown(surface, { clientX: 200 });
      fireEvent.pointerUp(surface, { clientX: 200 + offset });
    };
    swipe(80);
    expect(page(4)).toBeTruthy();
    swipe(81);
    expect(page(3)).toBeTruthy();
    swipe(-81);
    expect(page(4)).toBeTruthy();
  });

  it("sorts and removes bookmarks and finishes a book only once in stored progress", () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const onClose = vi.fn();
    render(<BookReader story={story} onClose={onClose} />);
    fireEvent.click(button("Next page"));
    fireEvent.click(button("Bookmark this page"));
    expect(button("Remove bookmark").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(button("Previous page"));
    fireEvent.click(button("Bookmark this page"));
    expect(storage(readerKey).state.bookmarks).toEqual({ lantern: [0, 1] });
    fireEvent.click(button("Remove bookmark"));
    expect(storage(readerKey).state.bookmarks).toEqual({ lantern: [1] });

    fireEvent.click(screen.getByText("Page 1 of 4"));
    fireEvent.click(button("Go to page 4"));
    fireEvent.click(button("Next page"));
    expect(screen.getByRole("heading", { name: "You finished the story!" }).textContent).toBe("You finished the story!");
    expect(storage(readerKey).state).toEqual({
      currentPage: 3,
      fontSize: "md",
      lineHeight: "comfortable",
      theme: "parchment",
      bookmarks: { lantern: [1] },
      finishedStories: ["lantern"],
    });
    expect(useUiStore.getState().storiesFinished).toEqual(["lantern"]);
    expect(useUiStore.getState().achievements.map(({ id }) => id)).toEqual(["first-story-opened", "first-story-finished"]);
    fireEvent.click(button("Read again"));
    expect(page(4)).toBeTruthy();
    fireEvent.click(button("Next page"));
    fireEvent.click(button("Pick another adventure"));
    expect(onClose).toHaveBeenCalledOnce();
    expect(storage(readerKey).state.finishedStories).toEqual(["lantern"]);
    expect(useUiStore.getState().storiesFinished).toEqual(["lantern"]);
  });

  it("changes reading preferences, restores the previous theme, and dismisses menus outside", () => {
    render(<BookReader story={story} />);
    const theme = button("Choose reading theme");
    fireEvent.click(theme);
    expect(screen.getAllByRole("menuitemradio").map((item) => [item.textContent, item.getAttribute("aria-checked")])).toEqual([
      ["Parchment", "true"], ["Day", "false"], ["Night", "false"], ["Kids", "false"],
    ]);
    fireEvent.mouseDown(page(1));
    expect(theme.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(theme);
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Night" }));
    const kids = button("Kids mode — larger text and warmer colors");
    fireEvent.click(kids);
    expect(kids.getAttribute("aria-pressed")).toBe("true");
    expect(storage(readerKey).state.theme).toBe("kids");
    fireEvent.click(kids);
    expect(kids.getAttribute("aria-pressed")).toBe("false");
    expect(storage(readerKey).state.theme).toBe("dark");

    const textSettings = button("Text settings");
    fireEvent.click(textSettings);
    fireEvent.click(button("Large"));
    fireEvent.click(button("Tight"));
    expect(storage(readerKey).state).toMatchObject({ fontSize: "lg", lineHeight: "compact" });
    expect(page(1).querySelector(".reader-story-prose")?.className).toBe("reader-story-prose font-serif text-[20px] leading-[1.65]");
    fireEvent.mouseDown(page(1));
    expect(textSettings.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: "Large" })).toBeNull();
  });

  it("switches to the narrow layout on resize and hides and restores controls on interaction", () => {
    vi.useFakeTimers();
    vi.stubGlobal("innerWidth", 1000);
    const { container } = render(<BookReader story={story} />);
    expect(container.querySelector(".max-w-5xl")?.contains(page(1))).toBe(true);
    vi.stubGlobal("innerWidth", 600);
    fireEvent(window, new Event("resize"));
    expect(container.querySelector(".max-w-lg")?.contains(page(1))).toBe(true);
    fireEvent.mouseMove(page(1));
    act(() => vi.runOnlyPendingTimers());
    expect(screen.queryByRole("button", { name: "Text settings" })).toBeNull();
    fireEvent.mouseMove(page(1));
    expect(button("Text settings").getAttribute("aria-expanded")).toBe("false");
    act(() => vi.runOnlyPendingTimers());
  });

  it("requests or exits fullscreen and places the chat in the fullscreen surface", () => {
    const { container } = render(<BookReader story={story} />);
    const surface = container.firstElementChild as HTMLElement;
    const request = vi.fn().mockResolvedValue(undefined);
    const exit = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(surface, "requestFullscreen", { configurable: true, value: request });
    Object.defineProperty(document, "exitFullscreen", { configurable: true, value: exit });
    let fullscreen: Element | null = null;
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => fullscreen });
    try {
      fireEvent.click(button("Toggle fullscreen"));
      expect(request.mock.calls).toEqual([[]]);
      fullscreen = surface;
      fireEvent(document, new Event("fullscreenchange"));
      expect(surface.contains(button("Open chat helper"))).toBe(true);
      fireEvent.click(button("Toggle fullscreen"));
      expect(exit.mock.calls).toEqual([[]]);
      fullscreen = null;
      fireEvent(document, new Event("fullscreenchange"));
      expect(surface.contains(button("Open chat helper"))).toBe(false);
      expect(document.body.contains(button("Open chat helper"))).toBe(true);
    } finally {
      Reflect.deleteProperty(document, "exitFullscreen");
      Reflect.deleteProperty(document, "fullscreenElement");
    }
  });
});

describe("reading preferences and library history", () => {
  it("rehydrates a saved reader record and round-trips changed preferences", async () => {
    const existing = {
      currentPage: 2,
      fontSize: "sm",
      lineHeight: "normal",
      theme: "white",
      bookmarks: { lantern: [0, 2], river: [] },
      finishedStories: ["river"],
    };
    localStorage.setItem(readerKey, JSON.stringify({ state: existing, version: 0 }));
    await useReaderStore.persist.rehydrate();
    expect(useReaderStore.getState()).toMatchObject(existing);
    const reader = useReaderStore.getState();
    reader.setPage(5);
    reader.setFontSize("lg");
    reader.setLineHeight("compact");
    reader.setTheme("dark");
    reader.toggleBookmark("lantern", 2);
    reader.markFinished("river");
    reader.markFinished("lantern");
    expect(storage(readerKey)).toEqual({
      version: 0,
      state: {
        currentPage: 5,
        fontSize: "lg",
        lineHeight: "compact",
        theme: "dark",
        bookmarks: { lantern: [0], river: [] },
        finishedStories: ["river", "lantern"],
      },
    });
  });

  it("records unique story IDs, unlocks awards at their thresholds, and deletes one conversation", async () => {
    const priorMessages = [{ role: "user", content: "A saved question" }];
    const saved = {
      kidsMode: false,
      achievements: [{ id: "first-story-opened", unlockedAt: 1 }],
      chatHistory: { lantern: priorMessages, river: [] },
      storiesOpened: ["lantern"],
      storiesFinished: [],
    };
    localStorage.setItem(uiKey, JSON.stringify({ state: saved, version: 0 }));
    await useUiStore.persist.rehydrate();
    expect(useUiStore.getState()).toMatchObject(saved);

    const ui = useUiStore.getState();
    expect(ui.unlockAchievement("first-bookmark")).toBe(true);
    expect(ui.unlockAchievement("first-bookmark")).toBe(false);
    ui.recordStoryOpened("lantern");
    ui.recordStoryOpened("river");
    ui.recordStoryFinished("lantern");
    ui.recordStoryFinished("lantern");
    ui.recordStoryFinished("river");
    expect(useUiStore.getState().achievements.map(({ id }) => id)).toEqual([
      "first-story-opened", "first-bookmark", "first-story-finished",
    ]);
    ui.recordStoryFinished("forest");
    ui.setKidsMode(true);
    ui.setChatHistory("river", [{ role: "assistant", content: "A saved answer" }]);
    ui.clearChatHistory("lantern");
    ui.clearChatHistory("missing");
    const stored = storage(uiKey);
    expect({
      ...stored,
      state: {
        ...stored.state,
        achievements: stored.state.achievements.map(({ id }: { id: string }) => id),
      },
    }).toEqual({
      version: 0,
      state: {
        kidsMode: true,
        achievements: ["first-story-opened", "first-bookmark", "first-story-finished", "read-three-stories"],
        chatHistory: { river: [{ role: "assistant", content: "A saved answer" }] },
        storiesOpened: ["lantern", "river"],
        storiesFinished: ["lantern", "river", "forest"],
      },
    });
  });
});

describe("Story Helper", () => {
  it("produces no chat portal during server rendering", () => {
    expect(renderToString(<ReaderQaHelp story={story} currentPageNumber={1} theme="parchment" />)).toBe("");
  });

  it.each([
    ["A true piece of history.", ["Was this person real?", "Fun fact", "What happened next?"]],
    ["Behind the curtains.", ["Tell me more", "Is this real history?", "Why did that happen?"]],
  ])("offers contextual follow-ups for the stored answer %s", (content, chips) => {
    useUiStore.getState().setChatHistory(story.id, [{ role: "assistant", content }]);
    render(<ReaderQaHelp story={story} currentPageNumber={1} theme="parchment" />);
    const dialog = openChat();
    const choices = within(dialog).getAllByRole("button").filter((item) => item.textContent && item.textContent !== "Listen");
    expect(choices.map((item) => item.textContent)).toEqual(chips);
  });

  it("refuses blank questions and requires both the signed-in user and cached token", () => {
    render(<ReaderQaHelp story={story} currentPageNumber={2} theme="parchment" />);
    openChat();
    expect(button("Send question").disabled).toBe(true);
    submitQuestion("  ");
    expect(services.ask).not.toHaveBeenCalled();
    expect(screen.queryByText("Please sign in to ask questions.")).toBeNull();

    submitQuestion("Where are they?");
    expect(screen.getByText("Please sign in to ask questions.").textContent).toBe("Please sign in to ask questions.");
    expect(services.ask).not.toHaveBeenCalled();
    signIn(false);
    submitQuestion("Where are they?");
    expect(screen.getByText("Please sign in to ask questions.").textContent).toBe("Please sign in to ask questions.");
    expect(storage(uiKey).state.chatHistory).toEqual({ lantern: [] });
  });

  it("sends trimmed questions with nearby pages and six recent messages, then persists the answer", async () => {
    signIn();
    const history = [
      { role: "user", content: "Question 1" },
      { role: "assistant", content: "Answer 1" },
      { role: "user", content: "Question 2" },
      { role: "assistant", content: "Answer 2" },
      { role: "user", content: "Question 3" },
      { role: "assistant", content: "Answer 3" },
      { role: "user", content: "Question 4" },
      { role: "assistant", content: "Answer 4" },
    ] as const;
    useUiStore.getState().setChatHistory("lantern", [...history]);
    let reply!: (response: unknown) => void;
    services.ask.mockImplementationOnce(() => new Promise((resolve) => { reply = resolve; }));
    render(<ReaderQaHelp story={story} currentPageNumber={2} theme="kids" />);
    openChat();
    expect(screen.getByText("Page 2 of 4").textContent).toBe("Page 2 of 4");
    submitQuestion("  What is a lantern?  ");
    expect(services.ask.mock.calls).toEqual([["lantern", {
      question: "What is a lantern?",
      empireId: "chola-empire",
      storyTitle: "The Little Lantern",
      storyText: "Story summary\n\nA lantern helps two friends find home.\n\n---\n\nPage 1\n\n# River bank\n\nThe **little lantern** shone & glowed.\n\n---\n\nPage 2\n\nThey **crossed** the river.\n\n---\n\nPage 3\n\nAt last they found home.",
      pageNumber: 2,
      conversation: history.slice(-6),
    }]]);
    expect(screen.getByRole("status", { name: "Assistant is thinking" }).children).toHaveLength(3);
    expect(button("Send question").disabled).toBe(true);
    submitQuestion("Duplicate while loading");
    expect(services.ask).toHaveBeenCalledTimes(1);

    const answer = "The **word** lantern means a lamp. <i>Literal</i>";
    await act(async () => { reply({ answer, model: "example", dailyLimit: 5, dailyRemaining: 2 }); });
    expect(screen.getByText("2 questions left today ✨").textContent).toBe("2 questions left today ✨");
    const rendered = screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "The word lantern means a lamp. <i>Literal</i>");
    expect(rendered.innerHTML).toBe("The <strong>word</strong> lantern means a lamp. &lt;i&gt;Literal&lt;/i&gt;");
    expect(screen.getAllByRole("button").map((item) => item.textContent)).toEqual([
      "", "", "Listen", "Listen", "Listen", "Listen", "Listen",
      "Give an example", "Is this real history?", "Tell me more", "", "", "Close",
    ]);
    expect(storage(uiKey).state.chatHistory).toEqual({
      lantern: [
        ...history,
        { role: "user", content: "What is a lantern?" },
        { role: "assistant", content: answer },
      ],
    });
    expect(useUiStore.getState().achievements.map(({ id }) => id)).toEqual(["first-story-opened", "first-question-asked"]);
  });

  it("removes failed questions and keeps the current retry behavior when there is no input or history", async () => {
    signIn();
    services.ask.mockRejectedValueOnce(new Error("Service unavailable"));
    render(<ReaderQaHelp story={story} currentPageNumber={4} theme="dark" />);
    const dialog = openChat();
    fireEvent.click(button("What does *empire* mean?"));
    await screen.findByText("Service unavailable");
    expect(services.ask.mock.calls[0][1].question).toBe("What does empire mean?");
    expect(within(dialog).getByText("Hmm, I couldn't answer that.").textContent).toBe("Hmm, I couldn't answer that.");
    expect(within(dialog).queryByText("What does empire mean?")).toBeNull();
    expect(storage(uiKey).state.chatHistory).toEqual({ lantern: [] });
    fireEvent.click(button("Try again"));
    expect(services.ask).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(dialog, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows exhausted quota, refuses further requests, and clears the conversation", async () => {
    signIn();
    services.ask.mockResolvedValueOnce({ answer: "It was a trade route.", dailyRemaining: 0, dailyLimit: 1 });
    render(<ReaderQaHelp story={story} currentPageNumber={1} theme="parchment" />);
    openChat();
    submitQuestion("How did they travel?");
    await screen.findByText("Come back tomorrow for more ✨");
    fireEvent.click(button("What did they trade?"));
    expect(services.ask).toHaveBeenCalledTimes(1);
    expect(screen.getByText("It was a trade route.").textContent).toBe("It was a trade route.");
    fireEvent.click(button("Clear chat"));
    expect(screen.getByText("I'm resting for today!").textContent).toBe("I'm resting for today!");
    expect(screen.queryByText("It was a trade route.")).toBeNull();
    expect(storage(uiKey).state.chatHistory).toEqual({ lantern: [] });
  });

  it("offers a return-to-latest action when the conversation is scrolled away from the bottom", () => {
    render(<ReaderQaHelp story={story} currentPageNumber={1} theme="parchment" />);
    openChat();
    const log = screen.getByRole("log");
    const scrollTo = vi.fn();
    Object.defineProperties(log, {
      scrollTo: { value: scrollTo },
      scrollHeight: { value: 400 },
      clientHeight: { value: 100 },
    });
    log.scrollTop = 20;
    fireEvent.scroll(log);
    fireEvent.click(button("Scroll to latest message"));
    expect(scrollTo.mock.calls).toEqual([[{ top: 400, behavior: "smooth" }]]);
    log.scrollTop = 300;
    fireEvent.scroll(log);
    expect(screen.queryByRole("button", { name: "Scroll to latest message" })).toBeNull();
  });

  it("speaks the stored answer and cancels speech when stopped", () => {
    const speak = vi.fn();
    const cancel = vi.fn();
    class Utterance {
      rate = 0;
      pitch = 0;
      constructor(public text: string) {}
    }
    vi.stubGlobal("speechSynthesis", { speak, cancel });
    vi.stubGlobal("SpeechSynthesisUtterance", Utterance);
    useUiStore.getState().setChatHistory(story.id, [{ role: "assistant", content: "Read **these words**." }]);
    render(<ReaderQaHelp story={story} currentPageNumber={1} theme="parchment" />);
    openChat();
    fireEvent.click(button("Read answer aloud"));
    expect(speak).toHaveBeenCalledOnce();
    expect(speak.mock.calls[0][0]).toMatchObject({ text: "Read **these words**.", pitch: 1.05, rate: 0.95 });
    fireEvent.click(button("Stop reading aloud"));
    expect(cancel.mock.calls).toEqual([[], []]);
    expect(button("Read answer aloud").textContent).toBe("Listen");
  });

  it("reports unsupported voice input and otherwise appends recognized words and stops on close", () => {
    render(<ReaderQaHelp story={story} currentPageNumber={1} theme="parchment" />);
    const dialog = openChat();
    fireEvent.click(button("Start voice input"));
    expect(screen.getByText("Voice input isn't supported on this browser. Try Chrome.").textContent)
      .toBe("Voice input isn't supported on this browser. Try Chrome.");

    const attempts: Recognition[] = [];
    class Recognition {
      lang = "";
      continuous = true;
      interimResults = true;
      maxAlternatives = 0;
      start = vi.fn();
      stop = vi.fn();
      onresult?: (event: { results: { transcript: string }[][] }) => void;
      constructor() { attempts.push(this); }
    }
    vi.stubGlobal("SpeechRecognition", Recognition);
    const input = screen.getByRole("textbox", { name: "Ask a question" }) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: "Where" } });
    fireEvent.click(button("Start voice input"));
    expect(attempts[0]).toMatchObject({ lang: "en-IN", continuous: false, interimResults: false, maxAlternatives: 1 });
    expect(attempts[0].start.mock.calls).toEqual([[]]);
    expect(button("Stop voice input").title).toBe("Voice input");
    act(() => attempts[0].onresult?.({ results: [[{ transcript: "did they go?" }]] }));
    expect(input.value).toBe("Where did they go?");
    expect(attempts[0].stop.mock.calls).toEqual([[]]);

    fireEvent.click(button("Start voice input"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Close chat" }));
    expect(attempts[1].stop.mock.calls).toEqual([[]]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("reader rendering and celebration", () => {
  it("renders markdown and shows literal HTML and ampersands as text", () => {
    expect(renderSafeMarkdown("# Lantern\n\n**Light** & glow\nnext line\n\n<b>Plain</b>\n\n~~old~~")).toBe(
      "<h1>Lantern</h1>\n<p><strong>Light</strong> &amp; glow\nnext line</p>\n<p>&lt;b&gt;Plain&lt;/b&gt;</p>\n<p><del>old</del></p>\n",
    );
  });

  it("renders a named typing status containing three dots", () => {
    render(<TypingDots className="test-typing" color="red" />);
    const status = screen.getByRole("status", { name: "Assistant is typing" });
    expect(status.classList.contains("test-typing")).toBe(true);
    expect(Array.from(status.children, (dot) => (dot as HTMLElement).style.backgroundColor)).toEqual(["red", "red", "red"]);
  });

  it("draws confetti on a temporary canvas and removes it after the configured animation", () => {
    vi.useFakeTimers();
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal("requestAnimationFrame", vi.fn((frame: FrameRequestCallback) => frames.push(frame)));
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
    vi.spyOn(performance, "now").mockReturnValue(0);
    const context = {
      clearRect: vi.fn(),
      save: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      restore: vi.fn(),
    };
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
    fireConfetti({ count: 2, durationMs: 100, colors: ["orange"] });
    const canvas = document.querySelector("canvas")!;
    expect([canvas.width, canvas.height, canvas.style.pointerEvents]).toEqual([window.innerWidth, window.innerHeight, "none"]);
    expect(frames).toHaveLength(1);
    frames[0](35);
    expect(context.clearRect.mock.calls).toEqual([[0, 0, window.innerWidth, window.innerHeight]]);
    expect(context.fillRect.mock.calls.length + context.fill.mock.calls.length).toBe(2);
    expect(document.body.contains(canvas)).toBe(true);
    expect(frames).toHaveLength(2);
    frames[1](101);
    expect(document.querySelector("canvas")).toBeNull();
    vi.runOnlyPendingTimers();
  });

  it("celebrates on a new positive trigger and declines zero particles in reduced motion", () => {
    const getContext = vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const { rerender } = render(<ConfettiCannon trigger={0} />);
    expect(getContext).not.toHaveBeenCalled();
    rerender(<ConfettiCannon trigger={1} />);
    rerender(<ConfettiCannon trigger={0} />);
    rerender(<ConfettiCannon trigger={1} />);
    expect(getContext.mock.calls).toEqual([["2d"]]);
    rerender(<ConfettiCannon trigger={2} />);
    expect(getContext.mock.calls).toEqual([["2d"], ["2d"]]);
    vi.stubGlobal("matchMedia", vi.fn(() => ({ matches: true })));
    fireConfetti({ count: 0 });
    expect(getContext.mock.calls).toEqual([["2d"], ["2d"]]);
    expect(document.querySelector("canvas")).toBeNull();
  });
});
