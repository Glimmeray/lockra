import {
  MOCK_INVITE_CODE,
  MOCK_OLD_INVITE,
  MOCK_PASSWORD,
  MOCK_STORAGE_SECRET,
  MOCK_SYNC_KEY,
  MockBackend,
  mockSyncSpace,
  sampleEntries,
} from "@lockra/shared/mock";
import type { CommandName, CommandOf, ResultOf } from "@lockra/shared";
import { act, screen, within } from "@testing-library/react";
import type { UserEvent } from "@testing-library/user-event";
import { ready, renderApp } from "../../test/render";

async function openSync(user: UserEvent) {
  await user.keyboard("{Control>},{/Control}");
  const dialog = await screen.findByRole("dialog", { name: "设置" });
  await user.click(within(dialog).getByRole("tab", { name: "同步" }));
  return within(dialog);
}

/** The page keeps starting a space and joining one behind «高级»: open it before clicking into
 *  either. */
async function openAdvanced(user: UserEvent) {
  const pane = within(await screen.findByRole("dialog", { name: "设置" }));
  const details = pane.getByTestId("sync-advanced");
  expect(details).not.toHaveAttribute("open");
  await user.click(within(details).getByText("高级"));
  expect(details).toHaveAttribute("open");
  return pane;
}

describe("Settings › Sync", () => {
  it("offers the two sync-file buttons before this device syncs, and nothing else", async () => {
    const { user } = renderApp();
    await ready();
    const pane = await openSync(user);
    expect(pane.getByTestId("sync-import-file")).toHaveTextContent("导入同步文件…");
    expect(pane.getByTestId("sync-export-file")).toHaveTextContent("导出同步文件…");
    expect(pane.getByTestId("sync-export-file")).toBeDisabled();
    expect(pane.getByText("开始同步后才能导出同步文件。")).toBeInTheDocument();
    expect(pane.getByTestId("sync-advanced")).not.toHaveAttribute("open");
    const advanced = within(pane.getByTestId("sync-advanced"));
    expect(advanced.getByTestId("sync-create-open")).toBeInTheDocument();
    expect(advanced.getByTestId("sync-join-open")).toBeInTheDocument();
    await openAdvanced(user);
    expect(pane.getByTestId("sync-create-open")).toHaveTextContent("开始同步");
    expect(pane.getByTestId("sync-join-open")).toHaveTextContent("加入");
  });

  it("imports another device's sync file from the page's first button", async () => {
    const { user, backend } = renderApp();
    await ready();
    const pane = await openSync(user);
    await user.click(pane.getByTestId("sync-import-file"));
    // Only a file and its recovery key: no invitation, no other kind of storage.
    let dialog = within(await screen.findByRole("dialog", { name: "导入同步文件" }));
    expect(dialog.queryByRole("radio", { name: "配对链接或邀请码" })).not.toBeInTheDocument();
    expect(dialog.queryByRole("radio", { name: "Lockra 中继" })).not.toBeInTheDocument();
    await user.click(dialog.getByRole("button", { name: "取消" }));
    expect(screen.queryByRole("dialog", { name: "导入同步文件" })).not.toBeInTheDocument();
    await user.click(pane.getByTestId("sync-import-file"));
    dialog = within(await screen.findByRole("dialog", { name: "导入同步文件" }));
    await user.click(dialog.getByRole("button", { name: "选择同步文件…" }));
    expect(dialog.getByTestId("storage-file-name")).toHaveTextContent("lockra-sync.lockrasync");
    await user.type(dialog.getByLabelText("恢复密钥"), MOCK_SYNC_KEY);
    await user.type(dialog.getByLabelText("这台设备的主密码"), MOCK_PASSWORD);
    await user.click(dialog.getByRole("button", { name: "导入" }));
    await pane.findByTestId("sync-manual");
    expect(backend.calls.filter((c) => c.command === "sync_join").at(-1)).toEqual({
      command: "sync_join",
      source: { type: "manual", storage: { kind: "file" }, sync_key: MOCK_SYNC_KEY },
      password: MOCK_PASSWORD,
      device_name: "Linux 电脑",
    });
    expect(screen.queryByRole("dialog", { name: "导入同步文件" })).not.toBeInTheDocument();
  });

  it("joins from an invitation with this vault's own master password alone", async () => {
    // This vault's master password is not the one the space's devices use: no matter.
    const { user, backend } = renderApp({ mock: { password: "this vault's password" } });
    await ready();
    const pane = await openSync(user);
    await openAdvanced(user);
    await user.click(pane.getByTestId("sync-join-open"));
    const form = within(pane.getByTestId("sync-join"));
    await user.type(form.getByLabelText("配对链接或邀请码"), "lockra-invite:1:abc");
    await user.type(form.getByLabelText("这台设备的主密码"), "a wrong password");
    await user.click(form.getByRole("button", { name: "加入" }));
    expect(await form.findByText("密码错误")).toBeInTheDocument();
    await user.type(form.getByLabelText("这台设备的主密码"), "this vault's password");
    await user.click(form.getByRole("button", { name: "加入" }));
    expect(await pane.findByTestId("sync-status")).toHaveTextContent("已同步");
    expect(backend.calls.filter((c) => c.command === "sync_join").at(-1)).toEqual({
      command: "sync_join",
      source: { type: "invite", text: "lockra-invite:1:abc" },
      password: "this vault's password",
      device_name: "Linux 电脑",
    });
  });

  it("says an invitation from an older Lockra needs that device updated", async () => {
    const { user } = renderApp();
    await ready();
    const pane = await openSync(user);
    await openAdvanced(user);
    await user.click(pane.getByTestId("sync-join-open"));
    const form = within(pane.getByTestId("sync-join"));
    await user.type(form.getByLabelText("配对链接或邀请码"), MOCK_OLD_INVITE);
    await user.type(form.getByLabelText("这台设备的主密码"), MOCK_PASSWORD);
    await user.click(form.getByRole("button", { name: "加入" }));
    expect(
      await form.findByText("这份邀请来自旧版本的 Lockra，请先把显示邀请的设备更新到最新版本"),
    ).toBeInTheDocument();
  });

  it("recovers a space with the storage settings and the recovery key", async () => {
    // This vault's master password is not the one the space's devices use.
    const { user, backend } = renderApp({ mock: { password: "this vault's password" } });
    await ready();
    const pane = await openSync(user);
    await openAdvanced(user);
    await user.click(pane.getByTestId("sync-join-open"));
    const form = within(pane.getByTestId("sync-join"));
    await user.click(form.getByRole("radio", { name: "恢复密钥" }));
    await user.click(form.getByRole("button", { name: "选择同步文件…" }));
    await user.type(form.getByLabelText("恢复密钥"), MOCK_SYNC_KEY);
    // This vault's master password is checked first.
    await user.type(form.getByLabelText("这台设备的主密码"), "a wrong password");
    await user.click(form.getByRole("button", { name: "加入" }));
    expect(await form.findByText("密码错误")).toBeInTheDocument();
    // Only one password is asked until the space turns out to use another one.
    expect(form.queryByLabelText("同步空间的主密码")).not.toBeInTheDocument();
    await user.type(form.getByLabelText("这台设备的主密码"), "this vault's password");
    await user.click(form.getByRole("button", { name: "加入" }));
    expect(
      await form.findByText("这台设备的主密码打不开同步空间，请再输入同步空间中任一设备的主密码"),
    ).toBeInTheDocument();
    // Asked for now, and said wrong there.
    await user.type(form.getByLabelText("这台设备的主密码"), "this vault's password");
    await user.type(form.getByLabelText("同步空间的主密码"), "a wrong password");
    await user.click(form.getByRole("button", { name: "加入" }));
    expect(await form.findByText("主密码或恢复密钥不正确")).toBeInTheDocument();
    await user.type(form.getByLabelText("这台设备的主密码"), "this vault's password");
    await user.type(form.getByLabelText("同步空间的主密码"), MOCK_PASSWORD);
    await user.click(form.getByRole("button", { name: "加入" }));
    expect(await pane.findByTestId("sync-status")).toHaveTextContent("已同步");
    expect(
      backend.calls.find(
        (c) =>
          c.command === "sync_join" &&
          c.password === "this vault's password" &&
          c.space_password === MOCK_PASSWORD,
      ),
    ).toMatchObject({
      source: {
        type: "manual",
        storage: { kind: "file" },
        sync_key: MOCK_SYNC_KEY,
      },
    });
    expect(pane.getAllByTestId("sync-device").map((d) => d.textContent)).toEqual([
      expect.stringContaining("此设备"),
      expect.stringContaining("Pixel 8"),
    ]);
  });

  it("runs, renames, moves the storage, removes a device, invites and turns off", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const backend = new MockBackend({
        entries: sampleEntries(),
        sync: mockSyncSpace({
          keyring_pending: true,
          unreadable: ["ffeeddccbbaa99887766554433221100"],
        }),
        settings: { locale: "zh-cn" },
      });
      const { user } = renderApp({ backend });
      await ready();
      const pane = await openSync(user);
      expect(pane.getByTestId("sync-status-row")).toHaveTextContent(
        "这台设备的新主密码将在下次同步时写入同步空间",
      );
      expect(pane.getByTestId("sync-unreadable")).toHaveTextContent("1 个同步对象无法读取");
      // Every device on 0.10, a snapshot far from any limit: neither note.
      expect(pane.queryByTestId("sync-no-passwords")).toBeNull();
      expect(pane.queryByTestId("sync-near-limit")).toBeNull();
      act(() => backend.simulateSync({ state: "failed", code: "sync_network", at_ms: Date.now() }));
      expect(pane.getByTestId("sync-status")).toHaveTextContent("同步失败：无法连接存储服务");
      await user.click(pane.getByTestId("sync-now"));
      expect(pane.getByTestId("sync-status")).toHaveTextContent("已同步");
      expect(pane.getByTestId("sync-status-row")).not.toHaveTextContent("新主密码");

      await user.click(pane.getByTestId("sync-rename"));
      const name = pane.getByRole("textbox", { name: "这台设备的名称" });
      await user.clear(name);
      await user.type(name, "Work desktop{Enter}");
      expect(pane.getByTestId("sync-device-name")).toHaveTextContent("Work desktop");

      await user.click(pane.getByTestId("sync-storage-edit"));
      const storage = within(pane.getByTestId("sync-storage-form"));
      expect(storage.getByLabelText("存储桶")).toHaveValue("my-lockra");
      expect(storage.getByLabelText("访问密钥")).toHaveValue("");
      await user.type(storage.getByLabelText("访问密钥"), MOCK_STORAGE_SECRET);
      await user.type(storage.getByLabelText("主密码"), "wrong password");
      await user.click(storage.getByRole("button", { name: "保存" }));
      expect(await storage.findByText("密码错误")).toBeInTheDocument();
      await user.type(storage.getByLabelText("主密码"), MOCK_PASSWORD);
      await user.click(storage.getByRole("button", { name: "保存" }));
      expect(pane.queryByTestId("sync-storage-form")).not.toBeInTheDocument();

      await user.click(
        within(pane.getByTestId("sync-unreadable")).getByRole("button", {
          name: "移除无法读取的对象",
        }),
      );
      expect(pane.queryByTestId("sync-unreadable")).not.toBeInTheDocument();
      await user.click(pane.getByRole("button", { name: "移除" }));
      await user.click(
        within(await screen.findByRole("dialog", { name: "移除「Pixel 8」？" })).getByRole(
          "button",
          { name: "移除" },
        ),
      );
      expect(pane.getAllByTestId("sync-device")).toHaveLength(1);

      await user.click(pane.getByTestId("sync-invite-open"));
      const prompt = await screen.findByRole("dialog", { name: "邀请其他设备" });
      await user.type(within(prompt).getByLabelText("主密码"), MOCK_PASSWORD);
      await user.click(within(prompt).getByRole("button", { name: "显示邀请码" }));
      const invite = await screen.findByTestId("sync-invite");
      // The text to send goes by the clipboard, sealed; its code is shown apart, for another
      // channel.
      await user.click(within(invite).getByRole("button", { name: "无法扫码？" }));
      expect(within(invite).getByTestId("invite-code")).toHaveTextContent(MOCK_INVITE_CODE);
      expect(invite).not.toHaveTextContent("lockra-invite:");
      expect(screen.getByTestId("invite-countdown")).toHaveTextContent("120");
      // It hides itself after two minutes, and the secret view ends.
      await act(async () => {
        vi.advanceTimersByTime(121_000);
      });
      expect(screen.queryByTestId("sync-invite")).not.toBeInTheDocument();
      expect(backend.calls.at(-1)).toEqual({ command: "secret_view_closed" });

      await user.click(pane.getByTestId("sync-disable-open"));
      await user.click(
        within(await screen.findByRole("dialog", { name: "关闭这台设备的同步？" })).getByRole(
          "button",
          { name: "关闭同步" },
        ),
      );
      expect(await pane.findByTestId("sync-import-file")).toBeInTheDocument();
      expect(pane.getByTestId("sync-export-file")).toBeDisabled();
      await openAdvanced(user);
      expect(pane.getByTestId("sync-create-open")).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a rolled back device is named, and the space is not shown while locked", async () => {
    const space = mockSyncSpace();
    const phone = space.devices[1]?.tag ?? "";
    const backend = new MockBackend({
      entries: sampleEntries(),
      sync: mockSyncSpace({ rolled_back: [phone, "0123456789abcdef0123456789abcdef"] }),
      settings: { locale: "zh-cn" },
    });
    const { user } = renderApp({ backend });
    await ready();
    const pane = await openSync(user);
    expect(pane.getByTestId("sync-rolled-back")).toHaveTextContent(
      "Pixel 8, 01234567… 的同步数据比之前读到的旧",
    );
    expect((await backend.getState()).sync.space).not.toBeNull();
    await backend.dispatch({ command: "vault_lock" });
    expect((await backend.getState()).sync.space).toBeNull();
  });

  it("a secret that arrives after Settings closed ends the secret view at once", async () => {
    /** A core whose `slow` command answers only when told to. */
    class SlowBackend extends MockBackend {
      go: () => void = () => undefined;
      constructor(private readonly slow: CommandName) {
        super({
          entries: sampleEntries(),
          sync: mockSyncSpace(),
          settings: { locale: "zh-cn" },
        });
      }
      override dispatch<C extends CommandName>(command: CommandOf<C>): Promise<ResultOf<C>> {
        if (command.command !== this.slow) return super.dispatch(command);
        return new Promise<void>((resolve) => {
          this.go = resolve;
        }).then(() => super.dispatch(command));
      }
    }
    // The invitation.
    const inviting = new SlowBackend("sync_invite");
    const first = renderApp({ backend: inviting });
    await ready();
    let pane = await openSync(first.user);
    await first.user.click(pane.getByTestId("sync-invite-open"));
    const prompt = await screen.findByRole("dialog", { name: "邀请其他设备" });
    await first.user.type(within(prompt).getByLabelText("主密码"), MOCK_PASSWORD);
    await first.user.click(within(prompt).getByRole("button", { name: "显示邀请码" }));
    await first.user.keyboard("{Escape}");
    await first.user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await act(async () => inviting.go());
    expect(inviting.calls.map((c) => c.command).slice(-2)).toEqual([
      "sync_invite",
      "secret_view_closed",
    ]);
    first.unmount();

    // The recovery key.
    const revealing = new SlowBackend("sync_key_reveal");
    const second = renderApp({ backend: revealing });
    await ready();
    pane = await openSync(second.user);
    await second.user.click(pane.getByRole("button", { name: "显示恢复密钥…" }));
    const asked = await screen.findByRole("dialog", { name: "恢复密钥" });
    await second.user.type(within(asked).getByLabelText("主密码"), MOCK_PASSWORD);
    await second.user.click(within(asked).getByRole("button", { name: "显示恢复密钥" }));
    await second.user.keyboard("{Escape}");
    await second.user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await act(async () => revealing.go());
    expect(revealing.calls.map((c) => c.command).slice(-2)).toEqual([
      "sync_key_reveal",
      "secret_view_closed",
    ]);
    expect(screen.queryByTestId("sync-key")).not.toBeInTheDocument();
  });

  it("shows the recovery key behind the master password, saves it with that password", async () => {
    const backend = new MockBackend({
      entries: sampleEntries(),
      sync: mockSyncSpace({ key_saved: false }),
      settings: { locale: "zh-cn" },
    });
    const { user } = renderApp({ backend });
    await ready();
    const pane = await openSync(user);
    const reminder = within(pane.getByTestId("sync-key-reminder"));
    await user.click(reminder.getByRole("button", { name: "显示恢复密钥…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "恢复密钥" }));
    await user.type(dialog.getByLabelText("主密码"), "wrong password");
    await user.click(dialog.getByRole("button", { name: "显示恢复密钥" }));
    expect(await dialog.findByText("密码错误")).toBeInTheDocument();
    await user.type(dialog.getByLabelText("主密码"), MOCK_PASSWORD);
    await user.click(dialog.getByRole("button", { name: "显示恢复密钥" }));
    expect(await dialog.findByTestId("sync-key")).toHaveTextContent(MOCK_SYNC_KEY);
    expect(dialog.getByTestId("sync-key-countdown")).toHaveTextContent("120");
    await user.click(dialog.getByRole("button", { name: "保存到文件…" }));
    expect(await dialog.findByTestId("sync-key-saved")).toHaveTextContent("恢复密钥已保存到文件。");
    expect(backend.savedSyncKeys).toEqual([
      { fileName: "Lockra 恢复密钥.txt", text: expect.stringContaining(MOCK_SYNC_KEY) as string },
    ]);
    // Saved with the master password typed to show it: no other prompt.
    expect(backend.biometricReasons).toEqual([]);
    await user.keyboard("{Escape}");
    expect(backend.calls.at(-1)).toEqual({ command: "secret_view_closed" });
    expect(pane.queryByTestId("sync-key-reminder")).not.toBeInTheDocument();
  });

  it("ends the reminder once the key shown is kept, and shows it again from its row", async () => {
    const backend = new MockBackend({
      entries: sampleEntries(),
      sync: mockSyncSpace({ key_saved: false }),
      settings: { locale: "zh-cn" },
    });
    const { user } = renderApp({ backend });
    await ready();
    const pane = await openSync(user);
    const row = within(pane.getByTestId("sync-recovery-row"));
    expect(
      row.getByText("所有设备都丢失时用来恢复同步空间。添加设备不需要它。"),
    ).toBeInTheDocument();
    await user.click(row.getByRole("button", { name: "显示恢复密钥…" }));
    const dialog = within(await screen.findByRole("dialog", { name: "恢复密钥" }));
    await user.type(dialog.getByLabelText("主密码"), `${MOCK_PASSWORD}{Enter}`);
    expect(await dialog.findByTestId("sync-key")).toHaveTextContent(MOCK_SYNC_KEY);
    await user.click(dialog.getByRole("button", { name: "我已记下" }));
    expect(screen.queryByRole("dialog", { name: "恢复密钥" })).not.toBeInTheDocument();
    expect(backend.calls).toContainEqual({ command: "sync_key_acknowledge" });
    expect(pane.queryByTestId("sync-key-reminder")).not.toBeInTheDocument();
    // The row stays, for a key saved long ago.
    expect(pane.getByTestId("sync-recovery-row")).toBeInTheDocument();
  });

  it("shows a storage that refused access beside its fields, never under the master password", async () => {
    const backend = new MockBackend({
      entries: sampleEntries(),
      sync: mockSyncSpace(),
      settings: { locale: "zh-cn" },
    });
    const { user } = renderApp({ backend });
    await ready();
    const pane = await openSync(user);
    await user.click(pane.getByTestId("sync-storage-edit"));
    const storage = within(pane.getByTestId("sync-storage-form"));
    await user.type(storage.getByLabelText("访问密钥"), "the wrong secret");
    await user.type(storage.getByLabelText("主密码"), MOCK_PASSWORD);
    await user.click(storage.getByRole("button", { name: "保存" }));
    // The refusal is the storage's: it stands with the storage's fields, and says what to change.
    expect(await storage.findByTestId("storage-error")).toHaveTextContent(
      "存储服务拒绝访问，请检查访问密钥或密码",
    );
    expect(storage.getByTestId("storage-failure-hint")).toHaveTextContent("中国区域与全球区域");
    expect(storage.getAllByRole("alert")).toHaveLength(1);
    // A corrected storage saves the move.
    await user.clear(storage.getByLabelText("访问密钥"));
    await user.type(storage.getByLabelText("访问密钥"), MOCK_STORAGE_SECRET);
    await user.type(storage.getByLabelText("主密码"), MOCK_PASSWORD);
    await user.click(storage.getByRole("button", { name: "保存" }));
    expect(pane.queryByTestId("sync-storage-form")).not.toBeInTheDocument();
  });

  it("joins with a sealed invitation once its code is right", async () => {
    const { user, backend } = renderApp();
    await ready();
    const pane = await openSync(user);
    await openAdvanced(user);
    await user.click(pane.getByTestId("sync-join-open"));
    const form = within(pane.getByTestId("sync-join"));
    expect(form.queryByLabelText("口令")).not.toBeInTheDocument();
    await user.type(form.getByLabelText("配对链接或邀请码"), "lockra-invite:2:TEtTSU5WVDI");
    await user.type(form.getByLabelText("这台设备的主密码"), MOCK_PASSWORD);
    // A sealed text needs its code before it can join.
    expect(form.getByRole("button", { name: "加入" })).toBeDisabled();
    await user.type(form.getByLabelText("口令"), "AAAAA-BBBBB");
    await user.click(form.getByRole("button", { name: "加入" }));
    expect(await form.findByText("口令不正确，请核对邀请码旁显示的口令")).toBeInTheDocument();
    await user.clear(form.getByLabelText("口令"));
    await user.type(form.getByLabelText("口令"), MOCK_INVITE_CODE.toLowerCase());
    await user.type(form.getByLabelText("这台设备的主密码"), MOCK_PASSWORD);
    await user.click(form.getByRole("button", { name: "加入" }));
    expect(await pane.findByTestId("sync-status")).toHaveTextContent("已同步");
    expect(backend.calls.filter((c) => c.command === "sync_join").at(-1)).toMatchObject({
      source: { type: "invite", text: "lockra-invite:2:TEtTSU5WVDI", code: "7k2qm-xw4fd" },
    });
  });
});
