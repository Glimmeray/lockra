import { MOCK_PASSWORD, MockBackend, sampleEntries } from "@lockra/shared/mock";
import { act, screen } from "@testing-library/react";
import { ready, renderApp } from "./test/render";


/** The page as the system hides it (another app in front, the screen off), once the effects that
 *  listen for it have run. */
async function leaveTheScreen() {
  await act(async () => {});
  Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

afterEach(() => {
  Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
});

describe("the phone app", () => {
  it("uses password unlock even for a vault with biometrics enabled", async () => {
    const backend = new MockBackend({
      phase: "locked",
      biometric: "fingerprint",
      biometricUnlock: true,
      deviceUnlock: true,
      settings: { locale: "zh-cn", default_unlock: "biometric" },
    });
    const { user } = renderApp({ backend });
    await ready();
    expect(screen.queryByRole("button", { name: /指纹/ })).toBeNull();
    expect(backend.biometricReasons).toEqual([]);
    await user.type(screen.getByLabelText("主密码"), `${MOCK_PASSWORD}{Enter}`);
    expect(await screen.findByTestId("page-logins")).toBeInTheDocument();
    expect(backend.biometricReasons).toEqual([]);
  });
  it("creates a vault with a master password typed twice", async () => {
    const backend = new MockBackend({ phase: "no_vault", settings: { locale: "zh-cn" } });
    const { user } = renderApp({ backend });
    await ready();
    const create = screen.getByRole("button", { name: "创建保险库" });
    expect(create).toBeDisabled();
    await user.type(screen.getByLabelText("主密码"), "a long pass phrase");
    await user.type(screen.getByLabelText("再输入一次"), "a long pass phras");
    expect(screen.getByText("两次输入的密码不一致")).toBeInTheDocument();
    await user.type(screen.getByLabelText("再输入一次"), "e");
    await user.click(create);
    expect(await screen.findByTestId("page-logins")).toBeInTheDocument();
    expect(backend.calls).toContainEqual({
      command: "vault_create",
      password: "a long pass phrase",
    });
    expect(screen.queryByTestId("welcome-restore")).toBeNull();
    expect(screen.queryByTestId("welcome-fingerprint")).toBeNull();
  });

  it("unlocks with the master password and counts the wrong ones", async () => {
    const backend = new MockBackend({
      entries: sampleEntries(),
      phase: "locked",
      settings: { locale: "zh-cn" },
    });
    const { user } = renderApp({ backend });
    await ready();
    const field = screen.getByLabelText("主密码");
    await user.type(field, "nope{Enter}");
    expect(await screen.findByText("密码错误（第 1 次）")).toBeInTheDocument();
    expect(field).toHaveValue("");
    await user.type(field, `${MOCK_PASSWORD}{Enter}`);
    expect(await screen.findByTestId("page-logins")).toBeInTheDocument();
  });


  it("locks as the app leaves the screen, and from its button", async () => {
    const { user, backend } = renderApp();
    await ready();
    await leaveTheScreen();
    expect(await screen.findByTestId("page-unlock")).toBeInTheDocument();
    expect(backend.calls.at(-1)).toEqual({ command: "vault_lock" });
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    await user.type(screen.getByLabelText("主密码"), `${MOCK_PASSWORD}{Enter}`);
    await screen.findByTestId("page-logins");
    await user.click(screen.getByRole("button", { name: "锁定" }));
    expect(await screen.findByTestId("page-unlock")).toBeInTheDocument();
    // Locked already: leaving again asks for nothing.
    const before = backend.calls.length;
    await leaveTheScreen();
    expect(backend.calls).toHaveLength(before);
  });
});
