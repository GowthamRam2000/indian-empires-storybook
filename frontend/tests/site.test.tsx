import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { readFile } from "node:fs/promises";
import { createElement, useState, type ComponentPropsWithoutRef, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import AboutPage from "../app/about/page";
import DisclaimerPage from "../app/disclaimer/page";
import { GET } from "../app/favicon.ico/route";
import RootLayout, { metadata } from "../app/layout";
import PrivacyPage from "../app/privacy/page";
import TermsPage from "../app/terms/page";
import Footer from "../components/layout/Footer";
import PageTransition from "../components/providers/PageTransition";
import AchievementToaster from "../components/ui/AchievementToaster";
import { Button } from "../components/ui/button";
import NavigationProgress, {
  useNavigationProgress, useTrackQuery,
} from "../components/ui/NavigationProgress";
import { SpeechBubble } from "../components/ui/SpeechBubble";
import { cn } from "../lib/utils";
import nextConfig from "../next.config";
import { useUiStore } from "../stores/uiStore";

// Keep the Node module resolver while supplying a browser DOM to React.
const browser = await vi.hoisted(async () => {
  const { builtinEnvironments } = await import("vitest/environments");
  return builtinEnvironments.jsdom.setup(globalThis, {});
});

const boundary = vi.hoisted(() => ({
  pathname: "/",
  custom: vi.fn<(renderToast: (toast: { id: string; visible: boolean }) => ReactNode) => string>(),
  dismiss: vi.fn(),
}));

// Resolve Next.js aliases to the real modules in Vitest's default runner.
vi.mock("@/components/icons/StoryOwl", () => import("../components/icons/StoryOwl"));
vi.mock("@/components/legal/AboutContent", () => import("../components/legal/AboutContent"));
vi.mock("@/components/legal/DisclaimerContent", () => import("../components/legal/DisclaimerContent"));
vi.mock("@/components/legal/PrivacyContent", () => import("../components/legal/PrivacyContent"));
vi.mock("@/components/legal/TermsContent", () => import("../components/legal/TermsContent"));
vi.mock("@/components/ui/Badge", () => import("../components/ui/Badge"));
vi.mock("@/lib/utils", () => import("../lib/utils"));
vi.mock("@/stores/uiStore", () => import("../stores/uiStore"));

vi.mock("@/components/providers/ClientProviders", () => ({
  default: ({ children }: { children: ReactNode }) =>
    createElement("div", { "data-client-provider": "" }, children),
}));
vi.mock("../app/globals.css", () => ({}));
vi.mock("next/font/google", () => ({
  Noto_Serif: () => ({ variable: "fixture-serif" }),
  Noto_Sans: () => ({ variable: "fixture-sans" }),
  Kalam: () => ({ variable: "fixture-kalam" }),
  Baloo_2: () => ({ variable: "fixture-baloo" }),
}));
vi.mock("next/navigation", () => ({ usePathname: () => boundary.pathname }));
vi.mock("next/link", () => ({
  default: (props: ComponentPropsWithoutRef<"a">) => createElement("a", props),
}));
vi.mock("react-hot-toast", () => ({ default: { custom: boundary.custom, dismiss: boundary.dismiss } }));

vi.mock("framer-motion", async () => {
  const { createElement } = await import("react");
  const ignored = new Set([
    "initial", "animate", "exit", "transition", "whileInView", "whileTap", "viewport",
  ]);
  const elements = new Map<string, (props: Record<string, unknown>) => ReactNode>();
  return {
    AnimatePresence: ({ children }: { children: ReactNode }) => children,
    useReducedMotion: () => false,
    motion: new Proxy({}, {
      get(_target, tag: string) {
        if (!elements.has(tag)) {
          elements.set(tag, (props) => createElement(tag, Object.fromEntries(
            Object.entries(props).filter(([key]) => !ignored.has(key)),
          )));
        }
        return elements.get(tag);
      },
    }),
  };
});

afterEach(() => {
  cleanup();
  boundary.pathname = "/";
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

afterAll(async () => {
  await act(async () => {});
  await new Promise<void>((resolve) => setImmediate(resolve));
  await browser.teardown(globalThis);
});

it("publishes the favicon as a cacheable SVG with the same artwork as the app icon", async () => {
  const response = await GET();
  expect(response.status).toBe(200);
  expect(Object.fromEntries(response.headers)).toEqual({
    "cache-control": "public, max-age=86400",
    "content-type": "image/svg+xml",
  });
  const body = await response.text();
  const publicIcon = await readFile(new URL("../app/icon.svg", import.meta.url), "utf8");
  expect(body).toBe(publicIcon.trimEnd());
  const { data } = await sharp(Buffer.from(body)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  expect(Array.from(data.subarray(0, 4))).toEqual([0, 0, 0, 0]);
  const background = (16 * 64 + 16) * 4;
  expect(Array.from(data.subarray(background, background + 4))).toEqual([255, 153, 51, 255]);
});

it("exposes a local catalog image and configures Next's optimized image formats and hosts", async () => {
  expect(await nextConfig.redirects?.()).toEqual([]);
  expect(nextConfig.trailingSlash).toBe(true);
  expect(nextConfig.images?.formats).toEqual(["image/avif", "image/webp"]);
  expect(nextConfig.images?.remotePatterns).toEqual([
    { protocol: "https", hostname: "lh3.googleusercontent.com" },
    { protocol: "https", hostname: "firebasestorage.googleapis.com" },
    { protocol: "https", hostname: "storage.googleapis.com" },
  ]);

  const asset = await readFile(new URL("../public/images/empires/chola-empire.jpg", import.meta.url));
  const { format, width, height, space, channels } = await sharp(asset).metadata();
  expect({ format, width, height, space, channels }).toEqual({
    format: "jpeg", width: 1280, height: 720, space: "srgb", channels: 3,
  });
});

it("wraps page content in the English site document and exposes its title and icon metadata", () => {
  const documentHtml = renderToStaticMarkup(<RootLayout><main>Library contents</main></RootLayout>);
  const parsed = new DOMParser().parseFromString(documentHtml, "text/html");
  expect(parsed.documentElement.lang).toBe("en-IN");
  expect(parsed.documentElement.className).toBe("fixture-serif fixture-sans fixture-kalam fixture-baloo font-sans");
  expect(parsed.body.innerHTML).toBe('<div data-client-provider=""><main>Library contents</main></div>');
  expect(metadata.title).toEqual({ default: "Indian Empires Story Book", template: "%s | Indian Empires" });
  expect(metadata.icons).toEqual({ icon: "/icon.svg", shortcut: "/icon.svg" });
});

it.each([
  {
    Page: AboutPage,
    title: "About Us",
    headings: ["Why This Exists", "Who It's For", "How Stories Are Made", "Who Built This", "Important Information"],
    routes: ["/terms/", "/privacy/", "/disclaimer/", "/empires/"],
  },
  {
    Page: DisclaimerPage,
    title: "Disclaimer",
    headings: [
      "1. AI-Generated Fiction", "2. Not Historical Fact", "3. Religious & Political Neutrality",
      "4. Educational Doorway Only", "5. AI Limitations & Hallucinations", "6. Limitation of Liability",
      "7. Content Complaints", "8. Related Policies",
    ],
    routes: ["/terms/", "/terms/", "/privacy/", "/about/"],
  },
  {
    Page: TermsPage,
    title: "Terms & Conditions",
    headings: [
      "1. Definitions", "2. Nature of the Platform & Absolute Disclaimer of Liability",
      "3. No Endorsement of Views", "4. User Eligibility & Parental Consent",
      "5. Intellectual Property & Limited Licence", "6. User-Generated Data and Consent to Processing",
      "7. AI Transparency", "8. Third-Party Services & No Warranty",
      "9. Limitation of Liability & Indemnification", "10. Dispute Resolution, Governing Law & Forum",
      "11. Grievance Officer & Contact", "12. Severability & Entire Agreement", "13. Modifications",
    ],
    routes: ["/disclaimer/"],
  },
  {
    Page: PrivacyPage,
    title: "Privacy Policy",
    headings: [
      "1. Definitions", "2. Data Fiduciary & Legal Basis", "3. Personal Data Collected",
      "4. Purpose & Legality of Processing", "5. Parental Consent (Option 2 — DPDP Rules, 2025)",
      "6. Data Principal Rights under DPDP Act, 2023", "7. Data Retention & Deletion",
      "8. Data Storage, Security & Third-Party Processors", "9. Cross-Border Data Transfers",
      "10. Cookies & Tracking Technologies", "11. AI Data Processing Disclosure",
      "12. Limitation of Liability", "13. Grievance Officer", "14. Changes to this Policy", "15. Contact",
    ],
    routes: ["/disclaimer/"],
  },
])("renders the $title sections and internal policy links", ({ Page, title, headings, routes }) => {
  render(<Page />);
  const main = within(screen.getByRole("main"));
  expect(main.getByRole("heading", { level: 1 }).textContent).toBe(title);
  expect(main.getAllByRole("heading", { level: 2 }).map((element) => element.textContent?.trim())).toEqual(headings);
  expect(main.getAllByRole("link").map((element) => element.getAttribute("href"))
    .filter((path) => path?.startsWith("/"))).toEqual(routes);
});

it("shows the site footer and its legal destinations", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }));
  render(<Footer />);
  const footer = within(screen.getByRole("contentinfo"));
  expect(footer.getAllByRole("heading").map((element) => element.textContent)).toEqual([
    "Indian Empires", "Legal", "Contact",
  ]);
  expect(footer.getAllByRole("link").map((element) => [element.textContent, element.getAttribute("href")])).toEqual([
    ["About", "/about/"], ["Disclaimer", "/disclaimer/"], ["Terms & Conditions", "/terms/"],
    ["Privacy Policy", "/privacy/"],
  ]);
});

it("remounts page content only when the pathname changes", () => {
  function Counter() {
    const [count, setCount] = useState(0);
    return <button onClick={() => setCount(count + 1)}>{count}</button>;
  }
  const tree = <PageTransition><Counter /></PageTransition>;
  const { rerender } = render(tree);
  fireEvent.click(screen.getByRole("button", { name: "0" }));
  rerender(<PageTransition><Counter /></PageTransition>);
  expect(screen.getByRole("button", { name: "1" }).textContent).toBe("1");
  boundary.pathname = "/next/";
  rerender(<PageTransition><Counter /></PageTransition>);
  expect(screen.getByRole("button", { name: "0" }).textContent).toBe("0");
});

it("tracks unique navigation queries and clears the bar after resolution or unmount", () => {
  function Query({ id, pending }: { id: string; pending: boolean }) {
    useTrackQuery(id, pending);
    return null;
  }
  const { container, rerender } = render(<><NavigationProgress /><Query id="catalog" pending /></>);
  const active = () => useNavigationProgress.getState().active;
  const bar = () => container.querySelector("[aria-hidden=true]");
  expect(active()).toBe(1);
  expect(bar()).not.toBeNull();
  act(() => {
    useNavigationProgress.getState().start("catalog");
    useNavigationProgress.getState().done("unknown");
  });
  expect(active()).toBe(1);
  rerender(<><NavigationProgress /><Query id="catalog" pending /><Query id="profile" pending /></>);
  expect(active()).toBe(2);
  rerender(<><NavigationProgress /><Query id="catalog" pending={false} /><Query id="profile" pending /></>);
  expect(active()).toBe(1);
  expect(bar()).not.toBeNull();
  rerender(<NavigationProgress />);
  expect(active()).toBe(0);
  expect(bar()).toBeNull();
});

it("toasts a newly earned badge once and lets the user dismiss the notification", () => {
  useUiStore.setState({ achievements: [{ id: "first-bookmark", unlockedAt: 1 }] });
  render(<AchievementToaster />);
  expect(boundary.custom).not.toHaveBeenCalled();
  act(() => { useUiStore.getState().unlockAchievement("first-question-asked"); });
  expect(boundary.custom).toHaveBeenCalledTimes(1);
  act(() => { useUiStore.getState().unlockAchievement("first-question-asked"); });
  expect(boundary.custom).toHaveBeenCalledTimes(1);
  const [toaster] = boundary.custom.mock.calls[0];
  render(<>{toaster({ id: "toast-fixture", visible: true })}</>);
  expect(screen.getByText("Curious Mind").textContent).toBe("Curious Mind");
  expect(screen.getByText("Achievement unlocked!").textContent).toBe("Achievement unlocked!");
  expect(screen.getByText("Nice work, reader!").textContent).toBe("Nice work, reader!");
  fireEvent.click(screen.getByRole("button", { name: "Dismiss achievement notification" }));
  expect(boundary.dismiss.mock.calls).toEqual([["toast-fixture"]]);
});

it("renders a dismissible speech note and delegates dismissal to its caller", () => {
  const dismiss = vi.fn();
  const { rerender } = render(<SpeechBubble>Turn the page</SpeechBubble>);
  expect(screen.getByRole("note").textContent).toBe("Turn the page");
  expect(screen.queryByRole("button", { name: "Dismiss" })).toBeNull();
  rerender(<SpeechBubble color="mint" tail="right" dismissible onDismiss={dismiss}>Turn the page</SpeechBubble>);
  const note = screen.getByRole("note");
  expect(note.classList.contains("bg-mint-soft")).toBe(true);
  expect(note.querySelector(".-right-2")).not.toBeNull();
  fireEvent.click(within(note).getByRole("button", { name: "Dismiss" }));
  expect(dismiss.mock.calls).toEqual([[expect.objectContaining({ type: "click" })]]);
});

it("merges class conflicts and delegates enabled button clicks", () => {
  expect(cn("p-2", { hidden: false, block: true }, ["text-sm", "p-6"])).toBe("block text-sm p-6");
  const click = vi.fn();
  const { rerender } = render(<Button variant="outline" size="sm" className="h-12" disabled onClick={click}>Read</Button>);
  const button = screen.getByRole<HTMLButtonElement>("button", { name: "Read" });
  expect(button.dataset.slot).toBe("button");
  expect(button.disabled).toBe(true);
  expect([...button.classList].filter((value) => value.startsWith("h-"))).toEqual(["h-12"]);
  expect(button.classList.contains("border-border")).toBe(true);
  button.click();
  expect(click).not.toHaveBeenCalled();
  rerender(<Button onClick={click}>Read</Button>);
  expect(button.disabled).toBe(false);
  button.click();
  expect(click).toHaveBeenCalledTimes(1);
});
