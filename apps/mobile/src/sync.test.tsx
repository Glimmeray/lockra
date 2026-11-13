import {
  MOCK_APP_VERSION,
  MOCK_INVITE_CODE,
  MOCK_PASSWORD,
  MOCK_STORAGE_SECRET,
  MOCK_SYNC_KEY,
  MockBackend,
  mockSyncSpace,
  sampleEntries,
} from "@lockra/shared/mock";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { depthOf } from "./app/nav";
import { ready, renderApp } from "./test/render";

afterEach(async () => {
  cleanup();
  await waitFor(() => {
    if (depthOf(history.state) !== 0) throw new Error("the history still holds pages");
  });
});

type User = ReturnType<typeof renderApp>["user"];

async function openSync(user: User) {
  await user.click(screen.getByTestId("dock-settings"));
  await user.click(await screen.findByTestId("settings-sync"));
  return screen.findByTestId("page-sync");
}


/** An unlocked vault in a sync space (the sample space, this device "Desktop"). */
function inSpace() {
  return new MockBackend({
    entries: sampleEntries(),
    sync: mockSyncSpace(),
    settings: { locale: "zh-cn" },
  });
}

describe("sync on the phone", () => {
  it("sets up a space and reminds of its recovery key, which its own page shows", async () => {
    const { user, backend } = renderApp();
    await ready();
    await user.click(screen.getByTestId("dock-settings"));
    const row = await screen.findByTestId("settings-sync");
    expect(row).toHaveTextContent("设置同步");
    await user.click(row);
    await user.click(await screen.findByTestId("sync-setup-open"));
    const form = within(await screen.findByTestId("sync-create"));
    expect(form.getAllByRole("radio").map((choice) => choice.textContent)).toEqual(["WebDAV"]);
    const submit = form.getByRole("button", { name: "开始同步" });
    expect(submit).toBeDisabled();
    await user.type(form.getByLabelText("WebDAV 地址"), "https://dav.example.com/lockra");
    await user.type(form.getByLabelText("用户名"), "dav-user");
    await user.type(form.getByLabelText("密码"), "wrong secret");
    expect(form.getByLabelText("这台设备的名称")).toHaveValue("Android 手机");
    await user.type(form.getByLabelText("主密码"), MOCK_PASSWORD);
    await user.click(submit);
    expect(await form.findByRole("alert")).toHaveTextContent(
      "存储服务拒绝访问，请检查访问密钥或密码",
    );
    expect(form.getByLabelText("主密码")).toHaveValue("");
    await user.clear(form.getByLabelText("密码"));
    await user.type(form.getByLabelText("密码"), MOCK_STORAGE_SECRET);
    await user.type(form.getByLabelText("主密码"), MOCK_PASSWORD);
    await user.click(submit);
    // Back on the sync page with the space: no key on screen, the reminder instead.
    expect(await screen.findByTestId("sync-status")).toHaveTextContent("已同步");
    expect(screen.getByTestId("sync-key-reminder")).toHaveTextContent("恢复密钥还没有保存");
    expect(document.body.textContent).not.toContain(MOCK_SYNC_KEY);
    expect(backend.calls.find((c) => c.command === "sync_create")).toMatchObject({
      storage: { kind: "webdav", url: "https://dav.example.com/lockra", username: "dav-user", prefix: "lockra" },
      device_name: "Android 手机",
    });
    // Its page shows the key behind the master password, and saves it with that password.
    const reminder = within(screen.getByTestId("sync-key-reminder"));
    await user.click(reminder.getByRole("button", { name: "显示恢复密钥…" }));
    const page = within(await screen.findByTestId("page-sync-key"));
    await user.type(page.getByLabelText("主密码"), `${MOCK_PASSWORD}{Enter}`);
    expect(await page.findByTestId("sync-key")).toHaveTextContent(MOCK_SYNC_KEY);
    expect(page.getByTestId("sync-key-countdown")).toHaveTextContent("120");
    await user.click(page.getByRole("button", { name: "保存到文件…" }));
    expect(await page.findByTestId("sync-key-saved")).toHaveTextContent("恢复密钥已保存到文件。");
    expect(backend.savedSyncKeys).toEqual([
      { fileName: "Lockra 恢复密钥.txt", text: expect.stringContaining(MOCK_SYNC_KEY) as string },
    ]);
    expect(backend.biometricReasons).toEqual([]);
    await user.click(page.getByRole("button", { name: "我已记下" }));
    expect(await screen.findByTestId("sync-status")).toHaveTextContent("已同步");
    expect(screen.queryByTestId("sync-key-reminder")).not.toBeInTheDocument();
    expect(screen.queryByTestId("sync-key")).not.toBeInTheDocument();
    expect(backend.calls.at(-1)).toEqual({ command: "secret_view_closed" });
    expect(screen.getByTestId("sync-storage")).toHaveTextContent(
      "WebDAV · dav.example.com / lockra",
    );
    expect(screen.getAllByTestId("sync-device")).toHaveLength(1);
    expect(document.body.textContent).not.toContain(MOCK_STORAGE_SECRET);
  });


  it("asks for this phone's own storage when the invitation carries none", async () => {
    const { user } = renderApp();
    await ready();
    await openSync(user);
    await user.click(screen.getByTestId("sync-join-open"));
    const form = within(await screen.findByTestId("sync-join"));
    await user.type(form.getByLabelText("配对链接或邀请码"), `lockra-invite:1:${btoa("mock-key-only-invite:1")}`);
    await user.type(form.getByLabelText("这台设备的主密码"), MOCK_PASSWORD);
    await user.click(form.getByRole("button", { name: "加入" }));
    // Asked how this phone reaches the computer's folder: the drive's WebDAV first, no folder here.
    const storage = within(await form.findByTestId("sync-join-storage"));
    expect(storage.getByRole("radio", { name: "WebDAV" })).toBeChecked();
    expect(storage.getAllByRole("radio").map((choice) => choice.textContent)).toEqual(["WebDAV"]);
    expect(storage.queryByRole("radio", { name: "网盘文件夹" })).not.toBeInTheDocument();
    expect(form.queryByRole("alert")).not.toBeInTheDocument();
    expect(form.getByRole("button", { name: "加入" })).toBeDisabled();
    await user.type(storage.getByLabelText("WebDAV 地址"), "https://dav.example.com/dav/");
    await user.type(storage.getByLabelText("用户名"), "me");
    await user.type(storage.getByLabelText("密码"), MOCK_STORAGE_SECRET);
    await user.type(form.getByLabelText("这台设备的主密码"), MOCK_PASSWORD);
    await user.click(form.getByRole("button", { name: "加入" }));
    expect(await screen.findByTestId("sync-status")).toHaveTextContent("已同步");
    expect(screen.getByTestId("sync-storage")).toHaveTextContent("WebDAV · dav.example.com");
  });

  it("joins with a pasted invitation under this phone's own master password alone", async () => {
    // This phone's master password is not the one the space's devices use: no matter.
    const { user, backend } = renderApp({ mock: { password: "this phone's password" } });
    await ready();
    await openSync(user);
    await user.click(screen.getByTestId("sync-join-open"));
    const form = within(await screen.findByTestId("sync-join"));
    await user.click(form.getByRole("radio", { name: "配对链接" }));
    await user.type(form.getByLabelText("配对链接或邀请码"), "  lockra-invite:1:bW9jaw  ");
    await user.type(form.getByLabelText("这台设备的主密码"), "this phone's password");
    await user.click(form.getByRole("button", { name: "加入" }));
    expect(await screen.findByTestId("sync-status")).toHaveTextContent("已同步");
    expect(backend.calls.find((c) => c.command === "sync_join")).toEqual({
      command: "sync_join",
      source: { type: "invite", text: "lockra-invite:1:bW9jaw" },
      password: "this phone's password",
      device_name: "Android 手机",
    });
  });

  it("recovers with the storage and the recovery key, asking the space's password apart", async () => {
    // This phone's master password is not the one the space's devices use.
    const { user, backend } = renderApp({ mock: { password: "this phone's password" } });
    await ready();
    await openSync(user);
    await user.click(screen.getByTestId("sync-join-open"));
    const form = within(await screen.findByTestId("sync-join"));
    await user.click(form.getByRole("radio", { name: "恢复密钥" }));
    const join = form.getByRole("button", { name: "加入" });
    await user.type(form.getByLabelText("WebDAV 地址"), "https://dav.example.com/lockra");
    await user.type(form.getByLabelText("用户名"), "dav-user");
    await user.type(form.getByLabelText("密码"), MOCK_STORAGE_SECRET);
    await user.type(form.getByLabelText("恢复密钥"), "LKS1-not-a-key");
    await user.type(form.getByLabelText("这台设备的主密码"), "this phone's password");
    await user.click(join);
    expect(await form.findByRole("alert")).toHaveTextContent("恢复密钥有误");
    await user.clear(form.getByLabelText("恢复密钥"));
    await user.type(form.getByLabelText("恢复密钥"), MOCK_SYNC_KEY);
    // One password until the space turns out to use another one.
    expect(form.queryByLabelText("同步空间的主密码")).not.toBeInTheDocument();
    await user.type(form.getByLabelText("这台设备的主密码"), "this phone's password");
    await user.click(join);
    expect(await form.findByRole("alert")).toHaveTextContent("打不开同步空间");
    await user.type(form.getByLabelText("同步空间的主密码"), MOCK_PASSWORD);
    await user.type(form.getByLabelText("这台设备的主密码"), "this phone's password");
    await user.click(join);
    expect(await screen.findByTestId("sync-status")).toHaveTextContent("已同步");
    expect(backend.calls.filter((c) => c.command === "sync_join").at(-1)).toMatchObject({
      source: { type: "manual", sync_key: MOCK_SYNC_KEY },
      password: "this phone's password",
      space_password: MOCK_PASSWORD,
    });
  });

  it("makes a new phone's vault from the space it joins on the welcome screen", async () => {
    const backend = new MockBackend({ phase: "no_vault", settings: { locale: "zh-cn" } });
    const { user } = renderApp({ backend });
    await ready();
    const welcome = within(screen.getByTestId("welcome-join"));
    await user.click(welcome.getByRole("button", { name: "加入同步…" }));
    const form = within(await screen.findByTestId("sync-join"));
    expect(form.getByText(/这部手机上还没有保险库/)).toBeInTheDocument();
    // A master password of the phone's own, typed twice: no other device's.
    expect(form.queryByLabelText("同步空间的主密码")).not.toBeInTheDocument();
    await user.type(form.getByLabelText("为这台设备设置主密码"), "the phone's own password");
    await user.type(form.getByLabelText("再输入一次"), "the phone's own pasword");
    expect(form.getByText("两次输入的密码不一致")).toBeInTheDocument();
    expect(form.getByRole("button", { name: "加入" })).toBeDisabled();
    await user.clear(form.getByLabelText("再输入一次"));
    await user.type(form.getByLabelText("再输入一次"), "the phone's own password");
    await user.type(form.getByLabelText("配对链接或邀请码"), "lockra-invite:1:bW9jaw");
    await user.click(form.getByRole("button", { name: "加入" }));
    expect(await screen.findByTestId("page-logins")).toBeInTheDocument();
    expect((await backend.getState()).sync.space?.device_name).toBe("Android 手机");
    await backend.dispatch({ command: "vault_lock" });
    await backend.dispatch({ command: "vault_unlock", password: "the phone's own password" });
    expect((await backend.getState()).phase).toBe("unlocked");
  });

  it("tells a snapshot the relay refused as larger than it keeps, with its size", async () => {
    const backend = new MockBackend({
      entries: sampleEntries(),
      sync: mockSyncSpace({
        storage: { kind: "relay", url: "https://relay.example.com" },
        status: { state: "failed", code: "sync_too_large", at_ms: Date.UTC(2026, 9, 2, 8) },
        snapshot_warning: { bytes: 4_500_000, limit: 4 * 1024 * 1024 },
      }),
      passwords: true,
      settings: { locale: "zh-cn" },
    });
    const { user } = renderApp({ backend });
    await ready();
    const pane = within(await openSync(user));
    const warning = pane.getByTestId("sync-near-limit");
    expect(warning).toHaveTextContent("4.3 MB");
    expect(warning).toHaveTextContent("超过了中继单个快照的上限（4.0 MB）");
    expect(pane.getByTestId("sync-status")).toHaveTextContent("同步数据超过了存储允许的大小");
  });

  it("marks a device whose Lockra keeps no passwords and warns of a snapshot near the relay's limit", async () => {
    // The other device still on 0.9: no version, no passwords.
    const devices = mockSyncSpace().devices.map((d) =>
      d.this_device ? d : { ...d, app_version: null, passwords: false },
    );
    const backend = new MockBackend({
      entries: sampleEntries(),
      sync: mockSyncSpace({
        storage: { kind: "relay", url: "https://relay.example.com" },
        devices,
        snapshot_warning: { bytes: 3_460_000, limit: 4 * 1024 * 1024 },
      }),
      passwords: true,
      settings: { locale: "zh-cn" },
    });
    const { user } = renderApp({ backend });
    await ready();
    const page = within(await openSync(user));
    expect(page.getByTestId("sync-no-passwords")).toHaveTextContent(
      "Pixel 8 上的 Lockra 版本较旧，看不到密码",
    );
    expect(page.getByTestId("sync-near-limit")).toHaveTextContent("3.3 MB");
    const [mine, theirs] = page.getAllByTestId("sync-device");
    expect(mine).toHaveTextContent(`Lockra ${MOCK_APP_VERSION}`);
    expect(theirs).toHaveTextContent("看不到密码");
  });

  it("runs now, renames this phone, changes the storage and removes a device", async () => {
    const backend = inSpace();
    const { user } = renderApp({ backend });
    await ready();
    await user.click(screen.getByTestId("dock-settings"));
    const row = await screen.findByTestId("settings-sync");
    expect(row).toHaveTextContent("已同步");
    expect(row).toHaveTextContent("S3 兼容 · s3.eu-central-1.amazonaws.com / my-lockra / lockra");
    await user.click(row);
    await user.click(await screen.findByTestId("sync-now"));
    expect(backend.calls.at(-1)).toEqual({ command: "sync_now" });
    // Renamed in a dialog.
    await user.click(screen.getByTestId("sync-rename"));
    const rename = within(await screen.findByRole("dialog", { name: "重命名这台设备" }));
    await user.clear(rename.getByLabelText("这台设备的名称"));
    await user.type(rename.getByLabelText("这台设备的名称"), "Pixel 9{Enter}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByTestId("sync-device-name")).toHaveTextContent("Pixel 9");
    // The storage: its own page, the secret typed in again.
    await user.click(screen.getByTestId("sync-storage-edit"));
    const storage = within(await screen.findByTestId("sync-storage-form"));
    expect(storage.getByLabelText("存储桶")).toHaveValue("my-lockra");
    expect(storage.getByLabelText("访问密钥")).toHaveValue("");
    await user.type(storage.getByLabelText("访问密钥"), MOCK_STORAGE_SECRET);
    await user.clear(storage.getByLabelText("存储桶"));
    await user.type(storage.getByLabelText("存储桶"), "other-bucket");
    await user.type(storage.getByLabelText("主密码"), MOCK_PASSWORD);
    await user.click(storage.getByRole("button", { name: "保存" }));
    // Another bucket holds nothing of the space yet: moved there once the user confirms it.
    let move = await screen.findByRole("dialog", { name: "把同步空间搬到这里？" });
    expect(move).toHaveTextContent("/ other-bucket / lockra 里还没有这个同步空间");
    await user.click(within(move).getByRole("button", { name: "取消" }));
    expect(storage.getByLabelText("主密码")).toHaveValue("");
    await user.type(storage.getByLabelText("主密码"), MOCK_PASSWORD);
    await user.click(storage.getByRole("button", { name: "保存" }));
    move = await screen.findByRole("dialog", { name: "把同步空间搬到这里？" });
    await user.click(within(move).getByRole("button", { name: "搬过去" }));
    expect(await screen.findByTestId("sync-storage")).toHaveTextContent("other-bucket");
    // Removing another device asks first.
    const [, other] = screen.getAllByTestId("sync-device");
    if (!other) throw new Error("no other device");
    await user.click(within(other).getByRole("button", { name: "移除" }));
    const remove = within(await screen.findByRole("dialog", { name: "移除「Pixel 8」？" }));
    await user.click(remove.getByRole("button", { name: "移除" }));
    await waitFor(() => expect(screen.getAllByTestId("sync-device")).toHaveLength(1));
  });


  it("turns sync off on this phone, keeping its accounts", async () => {
    const backend = inSpace();
    const { user } = renderApp({ backend });
    await ready();
    await openSync(user);
    await user.click(screen.getByTestId("sync-disable-open"));
    const dialog = within(await screen.findByRole("dialog", { name: "关闭这台设备的同步？" }));
    await user.click(dialog.getByRole("button", { name: "关闭同步" }));
    expect(await screen.findByTestId("sync-setup-open")).toBeInTheDocument();
    expect((await backend.getState()).entries.length).toBeGreaterThan(0);
  });


  it("joins with a pasted sealed invitation and its code", async () => {
    const { user, backend } = renderApp();
    await ready();
    await openSync(user);
    await user.click(screen.getByTestId("sync-join-open"));
    const form = within(await screen.findByTestId("sync-join"));
    await user.click(form.getByRole("radio", { name: "配对链接" }));
    await user.type(form.getByLabelText("配对链接或邀请码"), "lockra-invite:2:TEtTSU5WVDI");
    await user.type(form.getByLabelText("这台设备的主密码"), MOCK_PASSWORD);
    expect(form.getByRole("button", { name: "加入" })).toBeDisabled();
    await user.type(form.getByLabelText("口令"), "AAAAA-BBBBB");
    await user.click(form.getByRole("button", { name: "加入" }));
    expect(await form.findByRole("alert")).toHaveTextContent("口令不正确");
    await user.clear(form.getByLabelText("口令"));
    await user.type(form.getByLabelText("口令"), MOCK_INVITE_CODE);
    await user.type(form.getByLabelText("这台设备的主密码"), MOCK_PASSWORD);
    await user.click(form.getByRole("button", { name: "加入" }));
    expect(await screen.findByTestId("sync-status")).toHaveTextContent("已同步");
    expect(backend.calls.filter((c) => c.command === "sync_join").at(-1)).toMatchObject({
      source: { type: "invite", text: "lockra-invite:2:TEtTSU5WVDI", code: MOCK_INVITE_CODE },
    });
  });
});
