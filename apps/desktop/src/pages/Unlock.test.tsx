import { MOCK_PASSWORD, MockBackend } from "@lockra/shared/mock";
import { screen } from "@testing-library/react";
import { ready, renderApp } from "../test/render";

describe("Password-only unlock", () => {
  it("unlocks with the master password even when device authentication is configured", async () => {
    const backend = new MockBackend({ phase: "locked", passwords: true, biometric: "touch_id", biometricUnlock: true, settings: { locale: "zh-cn" } });
    const { user } = renderApp({ backend });
    await screen.findByLabelText("主密码");
    await ready();
    expect(screen.queryByTestId("biometric-offer")).toBeNull();
    expect(screen.queryByRole("button", { name: /Touch ID/ })).toBeNull();
    await user.type(screen.getByLabelText("主密码"), `${MOCK_PASSWORD}{Enter}`);
    expect(await screen.findByTestId("page-passwords")).toBeInTheDocument();
    expect(backend.calls.some((call) => call.command === "vault_unlock_device")).toBe(false);
  });
});
