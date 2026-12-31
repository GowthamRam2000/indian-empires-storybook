import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createElement, type ComponentPropsWithoutRef } from "react";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LoginPage from "../app/auth/login/page";
import RegisterPage from "../app/auth/register/page";
import ProfilePage from "../app/profile/page";
import Navbar from "../components/layout/Navbar";
import FirstLoginFictionNotice from "../components/legal/FirstLoginFictionNotice";
import ClientProviders from "../components/providers/ClientProviders";
import { getFirebaseAuth, getFirebaseDb, getFirebaseStorage } from "../lib/firebase";
import {
  acknowledgeCurrentFictionNotice,
  getUserConsentProfile,
  hasAcknowledgedCurrentFictionNotice,
  maskEmail,
  saveUserConsentProfile,
} from "../lib/user-consent";
import { useAuthStore } from "../stores/authStore";
import { useReaderStore } from "../stores/readerStore";
import { useUiStore } from "../stores/uiStore";
import type { UserConsentProfile } from "../types/user-consent";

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
vi.mock("@/components/auth/AuthCard", () => import("../components/auth/AuthCard"));
vi.mock("@/components/auth/LoginForm", () => import("../components/auth/LoginForm"));
vi.mock("@/components/auth/RegisterForm", () => import("../components/auth/RegisterForm"));
vi.mock("@/components/icons/StoryOwl", () => import("../components/icons/StoryOwl"));
vi.mock("@/components/layout/Footer", () => import("../components/layout/Footer"));
vi.mock("@/components/layout/Navbar", () => import("../components/layout/Navbar"));
vi.mock("@/components/legal/FirstLoginFictionNotice", () => import("../components/legal/FirstLoginFictionNotice"));
vi.mock("@/components/providers/PageTransition", () => import("../components/providers/PageTransition"));
vi.mock("@/components/ui/AchievementToaster", () => import("../components/ui/AchievementToaster"));
vi.mock("@/components/ui/Badge", () => import("../components/ui/Badge"));
vi.mock("@/components/ui/NavigationProgress", () => import("../components/ui/NavigationProgress"));
vi.mock("@/components/ui/Skeleton", () => import("../components/ui/Skeleton"));
vi.mock("@/components/ui/SpeechBubble", () => import("../components/ui/SpeechBubble"));
vi.mock("@/lib/backend-url", () => import("../lib/backend-url"));
vi.mock("@/lib/empires", () => import("../lib/empires"));
vi.mock("@/lib/firebase", () => import("../lib/firebase"));
vi.mock("@/lib/user-consent", () => import("../lib/user-consent"));
vi.mock("@/lib/utils", () => import("../lib/utils"));
vi.mock("@/stores/authStore", () => import("../stores/authStore"));
vi.mock("@/stores/readerStore", () => import("../stores/readerStore"));
vi.mock("@/stores/uiStore", () => import("../stores/uiStore"));

const sdk = vi.hoisted(() => {
  const env = {
    NEXT_PUBLIC_FIREBASE_API_KEY: "fake-fixture-api-key",
    NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "auth.example.invalid",
    NEXT_PUBLIC_FIREBASE_PROJECT_ID: "offline-fixture",
    NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET: "bucket.example.invalid",
    NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID: "fixture-sender",
    NEXT_PUBLIC_FIREBASE_APP_ID: "fixture-app",
  };
  for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
  vi.stubEnv("NEXT_PUBLIC_FIRESTORE_DATABASE_ID", "");
  const app = { name: "fixture" };
  return {
    env, app, auth: {}, database: {}, storage: {},
    getApps: vi.fn(() => [app]),
    getApp: vi.fn(() => app),
    initializeApp: vi.fn(() => app),
    getAuth: vi.fn(), getFirestore: vi.fn(), getStorage: vi.fn(),
    signInWithEmailAndPassword: vi.fn(), signInWithPopup: vi.fn(),
    createUserWithEmailAndPassword: vi.fn(), updateProfile: vi.fn(), signOut: vi.fn(),
    onIdTokenChanged: vi.fn(), getDoc: vi.fn(), setDoc: vi.fn(), doc: vi.fn(),
  };
});

const navigation = vi.hoisted(() => ({
  push: vi.fn(),
  pathname: "/",
  query: "",
}));

vi.mock("firebase/app", () => ({
  getApps: sdk.getApps, getApp: sdk.getApp, initializeApp: sdk.initializeApp,
}));

vi.mock("firebase/auth", () => ({
  getAuth: sdk.getAuth,
  onIdTokenChanged: sdk.onIdTokenChanged,
  signInWithEmailAndPassword: sdk.signInWithEmailAndPassword,
  signInWithPopup: sdk.signInWithPopup,
  createUserWithEmailAndPassword: sdk.createUserWithEmailAndPassword,
  updateProfile: sdk.updateProfile,
  signOut: sdk.signOut,
  GoogleAuthProvider: class { providerId = "google.com"; },
}));

vi.mock("firebase/firestore", () => ({
  getFirestore: sdk.getFirestore, doc: sdk.doc, getDoc: sdk.getDoc, setDoc: sdk.setDoc,
}));
vi.mock("firebase/storage", () => ({ getStorage: sdk.getStorage }));

vi.mock("next/navigation", () => {
  const router = { push: navigation.push };
  return {
    useRouter: () => router,
    usePathname: () => navigation.pathname,
    useSearchParams: () => new URLSearchParams(navigation.query),
  };
});

vi.mock("next/link", () => ({
  default: (props: ComponentPropsWithoutRef<"a">) => createElement("a", props),
}));

// Keep DOM events and attributes while omitting motion timing in the simulated browser.
vi.mock("framer-motion", () => {
  const components = new Map();
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
    useReducedMotion: () => false,
    motion: new Proxy({}, {
      get(_, tag: string) {
        if (!components.has(tag)) {
          components.set(tag, (props: Record<string, unknown>) => {
            const domProps = { ...props };
            for (const key of [
              "initial", "animate", "exit", "transition", "whileTap", "whileHover",
              "whileInView", "viewport", "layout",
            ]) delete domProps[key];
            return createElement(tag, domProps);
          });
        }
        return components.get(tag);
      },
    }),
  };
});

const person = {
  uid: "reader-fixture",
  displayName: "Asha Example",
  email: "asha@example.invalid",
  photoURL: null,
};
const fixturePassword = "unused-test-password";
const fixtureToken = "opaque-not-a-real-token";
const mockUser = () => ({ ...person, getIdToken: vi.fn().mockResolvedValue(fixtureToken) });
const profiles = new Map<string, UserConsentProfile>();
const authStorageKey = "indian-empires-auth";
const noticeStorageKey = "indian-empires-fiction-notice:reader-fixture:2026-07";
const session = () => JSON.parse(localStorage.getItem(authStorageKey) ?? "null");
const push = () => navigation.push.mock.calls;
const documentPath = "users/reader-fixture";
const select = (element: HTMLElement, value: string) => fireEvent.change(element, { target: { value } });
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const submit = (name: string | RegExp) => {
  const form = screen.getByRole<HTMLButtonElement>("button", { name }).form;
  if (!form) throw new Error("Expected the account action in a form");
  fireEvent.submit(form);
};

function startSession() {
  useAuthStore.getState().setUser(person);
  useAuthStore.getState().setInitialized();
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));
  localStorage.clear();
  window.history.replaceState(null, "", "/");
  navigation.pathname = "/";
  navigation.query = "redirect=%23after-auth";
  profiles.clear();
  sdk.getApps.mockReturnValue([sdk.app]);
  sdk.getAuth.mockReturnValue(sdk.auth);
  sdk.getFirestore.mockReturnValue(sdk.database);
  sdk.getStorage.mockReturnValue(sdk.storage);
  sdk.doc.mockImplementation((database, ...segments: string[]) => {
    expect(database).toBe(sdk.database);
    return segments.join("/");
  });
  sdk.getDoc.mockImplementation(async (path: string) => ({
    exists: () => profiles.has(path),
    data: () => profiles.get(path),
  }));
  sdk.setDoc.mockImplementation(async (path: string, data: UserConsentProfile, options: { merge: boolean }) => {
    profiles.set(path, { ...(options.merge && profiles.get(path)), ...data });
  });
  sdk.signInWithEmailAndPassword.mockReset();
  sdk.signInWithPopup.mockReset();
  sdk.createUserWithEmailAndPassword.mockReset();
  sdk.updateProfile.mockReset();
  sdk.signOut.mockReset();
  sdk.onIdTokenChanged.mockReset();
  useAuthStore.setState({ user: null, initialized: false });
  useReaderStore.setState({ bookmarks: {} });
  useUiStore.setState({ achievements: [], kidsMode: false });
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Firebase clients and persisted account data", () => {
  it("initializes an app for the first client and reuses it for the other clients", () => {
    sdk.getApps.mockReturnValueOnce([]);
    expect(getFirebaseAuth()).toBe(sdk.auth);
    expect(getFirebaseDb()).toBe(sdk.database);
    expect(getFirebaseStorage()).toBe(sdk.storage);
    expect(sdk.initializeApp.mock.calls).toEqual([[
      {
        apiKey: sdk.env.NEXT_PUBLIC_FIREBASE_API_KEY,
        authDomain: sdk.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
        projectId: sdk.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
        storageBucket: sdk.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
        messagingSenderId: sdk.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
        appId: sdk.env.NEXT_PUBLIC_FIREBASE_APP_ID,
      },
    ]]);
    expect(sdk.getApp).toHaveBeenCalledTimes(2);
    expect(sdk.getAuth.mock.calls).toEqual([[sdk.app]]);
    expect(sdk.getFirestore.mock.calls).toEqual([[sdk.app, "story"]]);
    expect(sdk.getStorage.mock.calls).toEqual([[sdk.app]]);
  });

  it("refuses to get a client when browser configuration is missing", async () => {
    vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", "");
    vi.resetModules();
    try {
      const clients = await import("../lib/firebase");
      expect(() => clients.getFirebaseAuth()).toThrow(Error);
      expect(() => clients.getFirebaseDb()).toThrow(Error);
      expect(() => clients.getFirebaseStorage()).toThrow("Missing Firebase client config: projectId");
      expect(sdk.getApps).not.toHaveBeenCalled();
    } finally {
      vi.stubEnv("NEXT_PUBLIC_FIREBASE_PROJECT_ID", sdk.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID);
      vi.resetModules();
    }
  });

  it("reads an existing local session, initializes it, and clears its user through logout", async () => {
    localStorage.setItem(authStorageKey, JSON.stringify({ state: { user: person, initialized: false }, version: 0 }));
    await useAuthStore.persist.rehydrate();
    expect(useAuthStore.getState().user).toEqual(person);
    expect(useAuthStore.getState().initialized).toBe(false);
    useAuthStore.getState().setInitialized();
    expect(session()).toStrictEqual({ state: { user: person, initialized: true }, version: 0 });
    useAuthStore.getState().logout();
    expect(session()).toStrictEqual({ state: { user: null, initialized: true }, version: 0 });
    useAuthStore.getState().setUser(person);
    expect(session()).toStrictEqual({ state: { user: person, initialized: true }, version: 0 });
  });

  it.each([
    ["under_13", true],
    ["13_17", true],
    ["18_plus", false],
  ] as const)("merges the complete %s consent record into an existing profile", async (ageBand, minor) => {
    expect(await getUserConsentProfile(person.uid)).toBeNull();
    profiles.set(documentPath, { fictionNoticeVersion: "former-version" });
    expect(await hasAcknowledgedCurrentFictionNotice(person.uid)).toBe(false);

    const input = {
      uid: person.uid, email: person.email, displayName: person.displayName, ageBand,
      parentName: "Guardian Example", parentEmail: "guardian@example.invalid",
    };
    await expect(saveUserConsentProfile(input)).resolves.toBeUndefined();

    const update = await getUserConsentProfile(person.uid);
    expect(update).toStrictEqual({
      displayName: person.displayName,
      email: person.email,
      ageBand,
      isMinor: minor,
      consentVersion: "2026-07",
      fictionNoticeVersion: "former-version",
      updatedAt: expect.any(String),
      ...(minor ? {
        parentName: input.parentName, parentEmail: input.parentEmail, parentConsentAt: update?.updatedAt,
      } : { adultAffirmedAt: update?.updatedAt }),
    });

    await expect(acknowledgeCurrentFictionNotice(person.uid)).resolves.toBeUndefined();
    const acknowledged = await getUserConsentProfile(person.uid);
    expect(acknowledged).toStrictEqual({
      ...update,
      fictionNoticeVersion: "2026-07",
      fictionNoticeAcknowledgedAt: expect.any(String),
      updatedAt: acknowledged?.fictionNoticeAcknowledgedAt,
    });
    expect(sdk.setDoc.mock.calls.map(([path, , options]) => [path, options])).toStrictEqual([
      [documentPath, { merge: true }], [documentPath, { merge: true }],
    ]);
    expect(await hasAcknowledgedCurrentFictionNotice(person.uid)).toBe(true);
  });

  it("masks email addresses and preserves strings without a local part", () => {
    expect([
      maskEmail("guardian@example.invalid"),
      maskEmail("@example.invalid"),
      maskEmail("legacy-value"),
      maskEmail(""),
    ]).toStrictEqual(["g***@example.invalid", "@example.invalid", "legacy-value", ""]);
  });
});

describe("account routes", () => {
  it("renders the login card and carries the requested return path to registration", async () => {
    render(await LoginPage({ searchParams: Promise.resolve({ redirect: "/profile/?tab=a#x" }) }));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Welcome back");
    expect(screen.getByText("Continue your journey through Indian history.").textContent)
      .toBe("Continue your journey through Indian history.");
    expect(screen.getByRole("link", { name: "Create one" }).getAttribute("href"))
      .toBe("/auth/register/?redirect=%2Fprofile%2F%3Ftab%3Da%23x");
    expect(screen.getByRole("link", { name: "Forgot password?" }).getAttribute("href")).toBe("#");
    expect(screen.getByRole("checkbox", { name: "Remember me" })).toBeDefined();
  });

  it("renders the registration card and its default and encoded links to login", async () => {
    const view = render(await RegisterPage({}));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Join the story");
    expect(screen.getByText("Free forever. No spam, ever.").textContent).toBe("Free forever. No spam, ever.");
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/auth/login/");
    expect(screen.getByRole("link", { name: "Terms & Conditions" }).getAttribute("href")).toBe("/terms/");
    expect(screen.getByRole("link", { name: "Privacy Policy" }).getAttribute("href")).toBe("/privacy/");
    view.rerender(await RegisterPage({ searchParams: Promise.resolve({ redirect: "/profile/" }) }));
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href"))
      .toBe("/auth/login/?redirect=%2Fprofile%2F");
  });

  it("shows pending email sign-in, preserves a rejected session, then stores the successful token", async () => {
    let rejectLogin!: (error: unknown) => void;
    sdk.signInWithEmailAndPassword.mockReturnValueOnce(new Promise((_, reject) => { rejectLogin = reject; }));
    const firebaseUser = mockUser();
    sdk.signInWithEmailAndPassword.mockResolvedValueOnce({ user: firebaseUser });
    render(await LoginPage({}));

    select(screen.getByLabelText("Email address"), person.email);
    const password = screen.getByLabelText("Password");
    select(password, fixturePassword);
    expect(password.getAttribute("type")).toBe("password");
    fireEvent.click(within(password.parentElement!).getByRole("button"));
    expect(password.getAttribute("type")).toBe("text");
    submit("Sign in");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Signing in..." }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Sign in with Google" }).disabled).toBe(true);
    await act(async () => rejectLogin("offline rejection"));
    expect(screen.getByText("Invalid email or password.").textContent).toBe("Invalid email or password.");
    expect(localStorage.getItem("id_token")).toBeNull();
    expect(location.hash).toBe("");

    submit("Sign in");
    await waitFor(() => expect(localStorage.getItem("id_token")).toBe(fixtureToken));
    expect(sdk.signInWithEmailAndPassword.mock.calls).toStrictEqual([
      [sdk.auth, person.email, fixturePassword],
      [sdk.auth, person.email, fixturePassword],
    ]);
    expect(firebaseUser.getIdToken.mock.calls).toStrictEqual([[]]);
    expect(location.hash).toBe("#after-auth");
    expect(screen.queryByText("Invalid email or password.")).toBeNull();
  });

  it("shows the popup error and then completes a Google login", async () => {
    sdk.signInWithPopup.mockRejectedValueOnce(new Error("offline popup blocked"));
    sdk.signInWithPopup.mockResolvedValueOnce({ user: mockUser() });
    render(await LoginPage({}));
    click("Sign in with Google");
    expect((await screen.findByText("offline popup blocked")).textContent).toBe("offline popup blocked");
    expect(localStorage.getItem("id_token")).toBeNull();
    expect(location.hash).toBe("");
    click("Sign in with Google");
    await waitFor(() => expect(location.hash).toBe("#after-auth"));
    expect(localStorage.getItem("id_token")).toBe(fixtureToken);
    expect(sdk.signInWithPopup.mock.calls.map(([auth, provider]) => [auth, provider.providerId]))
      .toStrictEqual([[sdk.auth, "google.com"], [sdk.auth, "google.com"]]);
  });

  it("refuses missing terms and adult affirmation, then refuses a short password and completes email registration", async () => {
    const firebaseUser = mockUser();
    sdk.createUserWithEmailAndPassword.mockRejectedValueOnce(null);
    sdk.createUserWithEmailAndPassword.mockResolvedValueOnce({ user: firebaseUser });
    sdk.updateProfile.mockResolvedValue(undefined);
    const view = render(await RegisterPage({}));
    select(view.container.querySelector('input[autocomplete="name"]')!, person.displayName);
    select(view.container.querySelector('input[autocomplete="email"]')!, person.email);
    const password = screen.getByPlaceholderText("Min 8 characters");
    select(password, "short");
    click("Show password");
    expect(password.getAttribute("type")).toBe("text");
    click("Hide password");
    expect(password.getAttribute("type")).toBe("password");

    submit("Create Account");
    expect(screen.getByText("Please select your age.")).toBeDefined();
    select(screen.getByLabelText("Your age"), "18_plus");
    submit("Create Account");
    expect(screen.getByText("You must agree to the Terms and Privacy Policy to continue.")).toBeDefined();
    fireEvent.click(screen.getByRole("checkbox", { name: /I agree to the/ }));
    submit("Create Account");
    expect(screen.getByText("Please confirm you are 18 or older.")).toBeDefined();
    fireEvent.click(screen.getByRole("checkbox", { name: /I confirm that I am 18/ }));
    submit("Create Account");
    expect(screen.getByText("Password must be at least 8 characters.")).toBeDefined();
    expect(sdk.createUserWithEmailAndPassword.mock.calls).toStrictEqual([]);
    expect(sdk.setDoc.mock.calls).toStrictEqual([]);

    select(password, fixturePassword);
    submit("Create Account");
    expect((await screen.findByText("Registration failed.")).textContent).toBe("Registration failed.");
    expect(localStorage.getItem("id_token")).toBeNull();
    submit("Create Account");
    await waitFor(() => expect(location.hash).toBe("#after-auth"));
    expect(sdk.createUserWithEmailAndPassword.mock.calls).toStrictEqual([
      [sdk.auth, person.email, fixturePassword],
      [sdk.auth, person.email, fixturePassword],
    ]);
    expect(sdk.updateProfile.mock.calls).toStrictEqual([[firebaseUser, { displayName: person.displayName }]]);
    expect(localStorage.getItem("id_token")).toBe(fixtureToken);
    const record = profiles.get(documentPath);
    expect(record).toStrictEqual({
      displayName: person.displayName, email: person.email, ageBand: "18_plus",
      isMinor: false, consentVersion: "2026-07", updatedAt: expect.any(String),
      adultAffirmedAt: record?.updatedAt,
    });
  });

  it("requires guardian consent for Google registration and saves the trimmed guardian details", async () => {
    sdk.signInWithPopup.mockRejectedValueOnce(null);
    sdk.signInWithPopup.mockResolvedValueOnce({ user: mockUser() });
    render(await RegisterPage({}));
    select(screen.getByLabelText("Your age"), "13_17");
    fireEvent.click(screen.getByRole("checkbox", { name: /I agree to the/ }));
    click("Sign up with Google");
    expect(screen.getByText("Parent or guardian full name is required.")).toBeDefined();
    select(screen.getByPlaceholderText("Full name"), " Guardian Example ");
    click("Sign up with Google");
    expect(screen.getByText("Parent or guardian email is required.")).toBeDefined();
    select(screen.getByPlaceholderText("parent@example.com"), "guardian@example.invalid");
    click("Sign up with Google");
    expect(screen.getByText("Parent or guardian consent affirmation is required.")).toBeDefined();
    expect(sdk.signInWithPopup.mock.calls).toStrictEqual([]);
    fireEvent.click(screen.getByRole("checkbox", { name: /I am the parent or guardian/ }));
    click("Sign up with Google");
    expect((await screen.findByText("Google sign-in failed.")).textContent).toBe("Google sign-in failed.");
    expect(sdk.setDoc.mock.calls).toStrictEqual([]);
    click("Sign up with Google");
    await waitFor(() => expect(location.hash).toBe("#after-auth"));
    expect(localStorage.getItem("id_token")).toBe(fixtureToken);
    expect(sdk.createUserWithEmailAndPassword.mock.calls).toStrictEqual([]);
    expect(sdk.updateProfile.mock.calls).toStrictEqual([]);
    const record = profiles.get(documentPath);
    expect(record).toStrictEqual({
      displayName: person.displayName, email: person.email, ageBand: "13_17",
      isMinor: true, consentVersion: "2026-07", updatedAt: expect.any(String),
      parentName: "Guardian Example", parentEmail: "guardian@example.invalid", parentConsentAt: record?.updatedAt,
    });
  });

  it("finishes account creation when consent cannot be saved after Google sign-in", async () => {
    const consentError = new Error("fixture consent write unavailable");
    sdk.setDoc.mockRejectedValueOnce(consentError);
    sdk.signInWithPopup.mockResolvedValueOnce({ user: { ...mockUser(), displayName: null, email: null } });
    render(await RegisterPage({}));
    select(screen.getByLabelText("Your age"), "18_plus");
    fireEvent.click(screen.getByRole("checkbox", { name: /I agree to the/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /I confirm that I am 18/ }));
    click("Sign up with Google");

    await waitFor(() => expect(location.hash).toBe("#after-auth"));
    expect(localStorage.getItem("id_token")).toBe(fixtureToken);
    expect(console.error).toHaveBeenCalledWith("Failed to save consent profile:", consentError);
    expect(profiles.has(documentPath)).toBe(false);
    const draft = sdk.setDoc.mock.calls[0][1] as UserConsentProfile;
    expect(sdk.setDoc.mock.calls).toStrictEqual([[documentPath, {
      email: "", displayName: "Reader", ageBand: "18_plus", consentVersion: "2026-07",
      isMinor: false, updatedAt: expect.any(String), adultAffirmedAt: draft.updatedAt,
    }, { merge: true }]]);
  });
});

describe("first-login notice", () => {
  it("waits until authentication initializes, skips auth routes, and records the acknowledgement", async () => {
    useAuthStore.getState().setUser(person);
    navigation.pathname = "/auth/login/";
    const view = render(<FirstLoginFictionNotice />);
    expect(sdk.getDoc.mock.calls).toStrictEqual([]);
    act(() => useAuthStore.getState().setInitialized());
    expect(sdk.getDoc.mock.calls).toStrictEqual([]);
    expect(screen.queryByRole("dialog")).toBeNull();

    navigation.pathname = "/empires/";
    view.rerender(<FirstLoginFictionNotice />);
    const dialog = await screen.findByRole("dialog", { name: "A note before the story begins" });
    expect(within(dialog).getByRole("link", { name: "Read the full disclaimer" }).getAttribute("href")).toBe("/disclaimer/");
    await waitFor(() => expect(document.body.style.overflow).toBe("hidden"));
    expect(localStorage.getItem(noticeStorageKey)).toBeNull();

    let finishWrite!: () => void;
    sdk.setDoc.mockImplementationOnce((path: string, record: UserConsentProfile) => new Promise<void>((resolve) => {
      finishWrite = () => {
        profiles.set(path, record);
        resolve();
      };
    }));
    click("I understand — start reading");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Saving..." }).disabled).toBe(true);
    await act(async () => finishWrite());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(localStorage.getItem(noticeStorageKey)).toBe("acknowledged");
    expect(document.body.style.overflow).toBe("");
    const record = profiles.get(documentPath);
    expect(record).toStrictEqual({
      fictionNoticeVersion: "2026-07",
      fictionNoticeAcknowledgedAt: expect.any(String),
      updatedAt: record?.fictionNoticeAcknowledgedAt,
    });

    view.unmount();
    render(<FirstLoginFictionNotice />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sdk.getDoc.mock.calls).toStrictEqual([[documentPath]]);
  });

  it("caches a remote acknowledgement without showing the dialog or writing it again", async () => {
    startSession();
    profiles.set(documentPath, { fictionNoticeVersion: "2026-07" });
    render(<FirstLoginFictionNotice />);
    await waitFor(() => expect(localStorage.getItem(noticeStorageKey)).toBe("acknowledged"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sdk.setDoc.mock.calls).toStrictEqual([]);
  });

  it("shows the notice when lookup fails and acknowledges on this device when the write fails", async () => {
    startSession();
    const readFailure = new Error("fixture read unavailable");
    const writeFailure = new Error("fixture write unavailable");
    sdk.getDoc.mockRejectedValueOnce(readFailure);
    sdk.setDoc.mockRejectedValueOnce(writeFailure);
    render(<FirstLoginFictionNotice />);
    await screen.findByRole("dialog");
    click("I understand — start reading");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(localStorage.getItem(noticeStorageKey)).toBe("acknowledged");
    expect(profiles.has(documentPath)).toBe(false);
    expect(console.error).toHaveBeenCalledWith("Failed to check fiction notice acknowledgement", readFailure);
    expect(console.warn).toHaveBeenCalledWith("Fiction notice acknowledgement was saved on this device only", writeFailure);
  });
});

describe("session through navigation and the app shell", () => {
  it("shows profile details, falls back to a photo initial and clears the session only after sign-out succeeds", async () => {
    const photo = "https://example.invalid/avatar.png";
    useAuthStore.getState().setUser({ ...person, photoURL: photo });
    localStorage.setItem("id_token", fixtureToken);
    sdk.signOut.mockRejectedValueOnce(new Error("fixture sign-out failed"));
    sdk.signOut.mockResolvedValueOnce(undefined);
    render(<Navbar />);
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/auth/login/");
    act(() => useAuthStore.getState().setInitialized());

    const menu = screen.getByRole("button", { name: "Open profile menu" });
    const avatar = within(menu).getByRole("img", { name: person.displayName });
    expect(avatar.getAttribute("src")).toBe(photo);
    fireEvent.error(avatar);
    expect(menu.textContent).toBe("A");
    expect(menu.getAttribute("aria-expanded")).toBe("false");
    click("Open profile menu");
    expect(menu.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("link", { name: "Profile" }).getAttribute("href")).toBe("/profile/");
    expect(screen.getByText(person.email).textContent).toBe(person.email);
    click("Sign out");
    await waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(localStorage.getItem("id_token")).toBe(fixtureToken);
    expect(session()).toStrictEqual({ state: { user: { ...person, photoURL: photo }, initialized: true }, version: 0 });

    click("Toggle menu");
    expect(screen.getByRole("button", { name: "Toggle menu" }).getAttribute("aria-expanded")).toBe("true");
    click("Sign out");
    await waitFor(() => expect(localStorage.getItem("id_token")).toBeNull());
    expect(screen.getByRole("button", { name: "Toggle menu" }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe("/auth/login/");
    expect(sdk.signOut.mock.calls).toStrictEqual([[sdk.auth], [sdk.auth]]);
    expect(session()).toStrictEqual({ state: { user: null, initialized: true }, version: 0 });
  });

  it("tracks Firebase session changes, clears failed refreshes and omits site navigation on reader routes", async () => {
    navigation.pathname = "/empires/fixture/story/one/";
    const unsubscribe = vi.fn();
    sdk.onIdTokenChanged.mockReturnValue(unsubscribe);
    profiles.set(documentPath, { fictionNoticeVersion: "2026-07" });
    const view = render(<ClientProviders><p>Reader content</p></ClientProviders>);
    expect(screen.getByText("Reader content").textContent).toBe("Reader content");
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByRole("contentinfo")).toBeNull();
    expect(sdk.onIdTokenChanged.mock.calls).toStrictEqual([[sdk.auth, expect.any(Function)]]);
    const notify = sdk.onIdTokenChanged.mock.calls[0][1] as (user: ReturnType<typeof mockUser> | null) => Promise<void>;

    await act(async () => notify(mockUser()));
    expect(session()).toStrictEqual({ state: { user: person, initialized: true }, version: 0 });
    expect(localStorage.getItem("id_token")).toBe(fixtureToken);
    act(() => useUiStore.getState().setKidsMode(true));
    expect(document.body.classList.contains("kids-mode")).toBe(true);

    navigation.pathname = "/profile/";
    view.rerender(<ClientProviders><p>Account content</p></ClientProviders>);
    expect(screen.getByText("Account content").textContent).toBe("Account content");
    expect(screen.getByRole("navigation")).toBeDefined();
    expect(screen.getByRole("contentinfo")).toBeDefined();

    const unavailable = { ...mockUser(), getIdToken: vi.fn().mockRejectedValue(new Error("fixture refresh failed")) };
    await act(async () => notify(unavailable));
    expect(session()).toStrictEqual({ state: { user: null, initialized: true }, version: 0 });
    expect(localStorage.getItem("id_token")).toBeNull();
    await act(async () => notify(mockUser()));
    await act(async () => notify(null));
    expect(session()).toStrictEqual({ state: { user: null, initialized: true }, version: 0 });
    expect(localStorage.getItem("id_token")).toBeNull();
    act(() => useUiStore.getState().setKidsMode(false));
    expect(document.body.classList.contains("kids-mode")).toBe(false);
    view.unmount();
    expect(unsubscribe.mock.calls).toStrictEqual([[]]);
  });
});

describe("profile route", () => {
  it("waits for initialization and routes signed-out readers to login", () => {
    render(<ProfilePage />);
    expect(push()).toStrictEqual([]);
    expect(screen.queryByRole("heading", { name: "Account & consent" })).toBeNull();
    act(() => useAuthStore.getState().setInitialized());
    expect(push()).toStrictEqual([["/auth/login/"]]);
    expect(sdk.getDoc.mock.calls).toStrictEqual([]);
  });

  it("renders saved consent and bookmark counts, uses resolved titles and keeps the ID for failed lookups", async () => {
    startSession();
    const storedDate = "2024-01-15T12:00:00.000Z";
    profiles.set(documentPath, {
      ageBand: "13_17", isMinor: true, consentVersion: "stored-fixture-version",
      parentConsentAt: storedDate, parentEmail: "guardian@example.invalid",
      fictionNoticeVersion: "stored-fiction-version", fictionNoticeAcknowledgedAt: storedDate,
    });
    useReaderStore.setState({ bookmarks: {
      "chola-empire-fixture": [1, 3], "maurya-empire-missing": [2], "unused-empty": [],
      "gupta-empire-error": [1], "pallava-empire-untitled": [4],
    } });
    useUiStore.setState({ achievements: [{ id: "first-bookmark", unlockedAt: 100 }] });
    const fetchStory = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ title: "The Offline Story" })))
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockRejectedValueOnce(new TypeError("fixture transport unavailable"))
      .mockResolvedValueOnce(new Response(JSON.stringify({ title: "" })));
    vi.stubGlobal("fetch", fetchStory);
    const view = render(<ProfilePage />);

    expect((await screen.findByRole("heading", { name: person.displayName })).textContent).toBe(person.displayName);
    await screen.findByText("On file (g***@example.invalid)");
    const date = new Date(storedDate).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
    expect([...view.container.querySelectorAll("dl > div")].map((row) => [
      row.querySelector("dt")?.textContent, row.querySelector("dd")?.textContent?.trim(),
    ])).toStrictEqual([
      ["Age band:", "13–17"],
      ["Parent consent:", "On file (g***@example.invalid)"],
      ["Consent version:", "stored-fixture-version"],
      ["Recorded:", date],
      ["Fiction notice:", `Acknowledged on ${date}`],
    ]);
    expect((await screen.findByText("The Offline Story")).textContent).toBe("The Offline Story");
    for (const fallback of ["maurya-empire-missing", "gupta-empire-error", "pallava-empire-untitled"]) {
      expect(screen.getByText(fallback).textContent).toBe(fallback);
    }
    expect(fetchStory.mock.calls.map(([url]) => new URL(url).pathname)).toStrictEqual([
      "/api/v1/stories/chola-empire-fixture", "/api/v1/stories/maurya-empire-missing",
      "/api/v1/stories/gupta-empire-error", "/api/v1/stories/pallava-empire-untitled",
    ]);
    expect(screen.getAllByRole("link", { name: "Continue" }).map((link) => link.getAttribute("href"))).toStrictEqual([
      "/empires/chola-empire/story/chola-empire-fixture/",
      "/empires/maurya-empire/story/maurya-empire-missing/",
      "/empires/gupta-empire/story/gupta-empire-error/",
      "/empires/pallava-empire/story/pallava-empire-untitled/",
    ]);
    expect(screen.getByText("Bookmarked stories").previousElementSibling?.textContent).toBe("4");
    expect(screen.getByText("Saved pages").previousElementSibling?.textContent).toBe("5");
    expect(screen.getByText("1 of 5 unlocked").textContent).toBe("1 of 5 unlocked");
    expect(screen.getByText("2 bookmarked pages").textContent).toBe("2 bookmarked pages");
    expect(screen.getAllByText("1 bookmarked page")).toHaveLength(3);
  });

  it("allows an older account to complete missing consent after a refused submission and a failed write", async () => {
    startSession();
    sdk.getDoc.mockRejectedValueOnce(new Error("fixture lookup failed"));
    sdk.setDoc.mockRejectedValueOnce(new Error("fixture save failed"));
    render(<ProfilePage />);
    await screen.findByRole("button", { name: "Save consent details" });
    expect(screen.getByText("No bookmarks yet").textContent).toBe("No bookmarks yet");
    expect(screen.getByRole("link", { name: "Explore empires" }).getAttribute("href")).toBe("/empires/");
    submit("Save consent details");
    expect(screen.getByText("Select an age band and confirm the consent statement.")).toBeDefined();
    select(screen.getByLabelText("Age band"), "under_13");
    fireEvent.click(screen.getByRole("checkbox", { name: /a parent or guardian approves/ }));
    submit("Save consent details");
    expect(screen.getByText("Parent or guardian name and email are required for readers under 18.")).toBeDefined();
    expect(sdk.setDoc.mock.calls).toStrictEqual([]);

    select(screen.getByPlaceholderText("Parent or guardian name"), " Guardian Example ");
    select(screen.getByPlaceholderText("Parent or guardian email"), "guardian@example.invalid");
    submit("Save consent details");
    expect((await screen.findByText("We could not save your consent details. Please try again.")).textContent)
      .toBe("We could not save your consent details. Please try again.");
    expect(profiles.has(documentPath)).toBe(false);
    submit("Save consent details");
    expect((await screen.findByText("On file (g***@example.invalid)")).textContent).toBe("On file (g***@example.invalid)");
    expect(screen.queryByRole("button", { name: "Save consent details" })).toBeNull();
    const record = profiles.get(documentPath);
    expect(record).toStrictEqual({
      displayName: person.displayName, email: person.email, ageBand: "under_13",
      isMinor: true, consentVersion: "2026-07", updatedAt: expect.any(String),
      parentName: "Guardian Example", parentEmail: "guardian@example.invalid", parentConsentAt: record?.updatedAt,
    });
  });
});
