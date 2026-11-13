import { screen, within } from "@testing-library/react";
import { ready, renderApp } from "../../test/render";

describe("Personal settings", () => {
  it("keeps language, appearance, lock time and sync without browser or biometric entry points", async () => {
    const { user } = renderApp({ mock: { passwords: true } });
    await ready();
    await user.click(screen.getByTestId("sidebar-settings"));
    const dialog = within(await screen.findByRole("dialog", { name: "设置" }));
    expect(dialog.queryByRole("tab", { name: "浏览器" })).toBeNull();
    expect(dialog.getByRole("tab", { name: "同步" })).toBeInTheDocument();
    expect(dialog.queryByTestId("settings-pinned-group")).toBeNull();
    await user.click(dialog.getByRole("tab", { name: "安全" }));
    expect(dialog.getByLabelText("自动锁定")).toBeInTheDocument();
    expect(dialog.queryByTestId("device-unlock")).toBeNull();
    expect(dialog.queryByTestId("biometric-unlock")).toBeNull();
    await user.click(dialog.getByRole("tab", { name: "外观" }));
    expect(dialog.getByTestId("theme-grid")).toBeInTheDocument();
    expect(dialog.queryByTestId("settings-codes-view")).toBeNull();
  });
});
