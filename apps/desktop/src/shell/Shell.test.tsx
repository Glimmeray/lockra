import { screen, within } from "@testing-library/react";
import { ready, renderApp } from "../test/render";

describe("Personal desktop shell", () => {
  it("opens passwords by default and exposes only notebook navigation", async () => {
    renderApp({ mock: { passwords: true } });
    await ready();
    expect(await screen.findByTestId("page-passwords")).toBeInTheDocument();
    const nav = within(screen.getByRole("navigation", { name: "主导航" }));
    expect(nav.getByRole("button", { name: /^密码/ })).toBeInTheDocument();
    for (const name of ["验证码", "导入", "导出", "备份", "同步"])
      expect(nav.queryByRole("button", { name: new RegExp(`^${name}`) })).toBeNull();
  });

  it("creates passwords with Ctrl N and retains lock and settings controls", async () => {
    const { user } = renderApp({ mock: { passwords: true } });
    await ready();
    await user.keyboard("{Control>}n{/Control}");
    expect(await screen.findByTestId("item-form")).toBeInTheDocument();
    for (const id of ["item-form-generate", "item-form-code-link", "item-form-protection"])
      expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.getByTestId("sidebar-lock")).toBeInTheDocument();
    expect(screen.getByTestId("sidebar-settings")).toBeInTheDocument();
  });

  it("keeps transfer and OTP actions out of the palette", async () => {
    const { user } = renderApp({ mock: { passwords: true } });
    await ready();
    await user.keyboard("{Control>}k{/Control}");
    const palette = within(await screen.findByRole("dialog", { name: "命令菜单" }));
    for (const name of ["验证码", "导入", "导出", "备份", "生成器"])
      expect(palette.queryByText(name)).toBeNull();
  });
});
