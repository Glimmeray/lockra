import {
  type ErrorCode,
  LockraError,
  type StorageForm,
  emptyStorageForm,
  withPreset,
} from "@lockra/shared";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { StorageFields } from "./StorageFields";

/** An empty S3 form. */
const s3 = () => withPreset(emptyStorageForm(), { kind: "s3" });

function Form({
  size,
  onForm,
  failure,
  pickFolder,
  pickFile,
  fileOnly,
  start = emptyStorageForm,
}: {
  size?: "md" | "lg";
  onForm: (form: StorageForm) => void;
  failure?: ErrorCode;
  pickFolder?: () => Promise<string | null>;
  pickFile?: () => Promise<string | null>;
  fileOnly?: boolean;
  start?: () => StorageForm;
}) {
  const [form, setForm] = useState(start);
  return (
    <StorageFields
      form={form}
      size={size}
      failure={failure}
      pickFolder={pickFolder}
      pickFile={pickFile}
      fileOnly={fileOnly}
      onChange={(patch) =>
        setForm((current) => {
          const next = { ...current, ...patch };
          onForm(next);
          return next;
        })
      }
    />
  );
}

describe("StorageFields", () => {
  it("offers a cloud drive's folder where the folder dialog is, and shows the one it chose", async () => {
    const user = userEvent.setup();
    let form = emptyStorageForm();
    const answers: (string | null | LockraError)[] = [
      null,
      new LockraError("sync_folder_missing"),
      "C:\\Users\\me\\OneDrive\\Lockra",
    ];
    const pickFolder = async () => {
      const answer = answers.shift() ?? null;
      if (answer instanceof LockraError) throw answer;
      return answer;
    };
    render(<Form onForm={(next) => (form = next)} pickFolder={pickFolder} />);
    await user.click(screen.getByRole("radio", { name: "网盘文件夹" }));
    expect(form).toMatchObject({ kind: "folder", preset: "folder", folder: "" });
    expect(screen.getByText("还没有选择文件夹")).toBeInTheDocument();
    // Nothing typed: no address, no credentials, no folder inside.
    expect(screen.queryByLabelText("服务地址")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("文件夹（可选）")).not.toBeInTheDocument();
    // Cancelled: nothing chosen. Then a folder that is no longer there. Then one.
    await user.click(screen.getByRole("button", { name: "选择文件夹…" }));
    expect(form.folder).toBe("");
    await user.click(screen.getByRole("button", { name: "选择文件夹…" }));
    expect(screen.getByRole("alert")).toHaveTextContent("找不到同步文件夹");
    await user.click(screen.getByRole("button", { name: "选择文件夹…" }));
    expect(form.folder).toBe("C:\\Users\\me\\OneDrive\\Lockra");
    expect(screen.getByTestId("storage-folder-path")).toHaveTextContent("OneDrive");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "更换文件夹…" })).toBeInTheDocument();
  });

  it("starts on storage of one's own, listed first; a relay starts on one's own", async () => {
    const user = userEvent.setup();
    let form = emptyStorageForm();
    render(<Form onForm={(next) => (form = next)} pickFolder={async () => null} />);
    expect(screen.getAllByRole("radio").map((radio) => radio.textContent)).toEqual([
      "文件（手动）",
      "S3 兼容",
      "网盘文件夹",
      "Lockra 中继",
    ]);
    expect(screen.getByRole("radio", { name: "文件（手动）" })).toBeChecked();
    expect(
      screen.getByText(
        "文件里只有加密后的同步快照。导出后请通过可靠的方式传到另一台设备，再在那里导入。",
      ),
    ).toBeInTheDocument();
    // A relay: one's own, its address typed.
    await user.click(screen.getByRole("radio", { name: "Lockra 中继" }));
    expect(screen.queryByTestId("storage-provider")).not.toBeInTheDocument();
    expect(screen.getByText(/推荐自建中继/)).toBeInTheDocument();
    await user.type(screen.getByLabelText("中继地址"), "https://relay.example.com");
    expect(form).toMatchObject({
      kind: "relay",
      preset: "relay-custom",
      url: "https://relay.example.com",
    });
    // The registration code a relay's administrator gave, typed under the address.
    const code = screen.getByLabelText("注册码（可选）");
    expect(code).toHaveAttribute("autocomplete", "off");
    expect(screen.getByText(/加入已有的同步空间不用填/)).toBeInTheDocument();
    await user.type(code, "ABCD-EFGH");
    expect(form).toMatchObject({ kind: "relay", registrationCode: "ABCD-EFGH" });
    // A manual file does not keep the relay's address.
    await user.click(screen.getByRole("radio", { name: "文件（手动）" }));
    expect(form).toMatchObject({ kind: "file", url: "" });
  });

  it("offers no folder without the folder dialog (the phone)", () => {
    render(<Form onForm={() => undefined} />);
    expect(screen.queryByRole("radio", { name: "网盘文件夹" })).not.toBeInTheDocument();
  });

  it("asks for an S3 bucket's settings, or a manual file's", async () => {
    const user = userEvent.setup();
    let form = emptyStorageForm();
    const pickFile = async () => "phone.lockrasync";
    render(<Form size="lg" start={s3} onForm={(next) => (form = next)} pickFile={pickFile} />);
    await user.type(screen.getByLabelText("服务地址"), "https://s3.example.com");
    await user.type(screen.getByLabelText("访问密钥"), "secret");
    await user.click(screen.getByRole("switch", { name: "路径式访问" }));
    expect(form).toMatchObject({
      kind: "s3",
      endpoint: "https://s3.example.com",
      secretAccessKey: "secret",
      pathStyle: true,
    });
    await user.click(screen.getByRole("radio", { name: "文件（手动）" }));
    expect(screen.queryByLabelText("服务地址")).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "路径式访问" })).not.toBeInTheDocument();
    expect(screen.getByText("还没有选择同步文件")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "选择同步文件…" }));
    expect(form).toMatchObject({ kind: "file", file: "phone.lockrasync" });
    expect(screen.getByTestId("storage-file-name")).toHaveTextContent("phone.lockrasync");
    expect(screen.getByRole("button", { name: "更换同步文件…" })).toBeInTheDocument();
  });

  it("keeps the China regions of AWS to their own provider and shows the address it makes", async () => {
    const user = userEvent.setup();
    let form = emptyStorageForm();
    render(<Form start={s3} onForm={(next) => (form = next)} />);
    await user.selectOptions(screen.getByLabelText("服务商"), "aws-cn");
    expect(screen.queryByLabelText("服务地址")).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: "路径式访问" })).not.toBeInTheDocument();
    const region = screen.getByLabelText("区域");
    expect([...region.querySelectorAll("option")].map((o) => o.value)).toEqual([
      "cn-north-1",
      "cn-northwest-1",
    ]);
    expect(screen.getByTestId("storage-address")).toHaveTextContent(
      "https://s3.cn-north-1.amazonaws.com.cn",
    );
    await user.selectOptions(region, "cn-northwest-1");
    expect(form).toMatchObject({
      preset: "aws-cn",
      region: "cn-northwest-1",
      endpoint: "https://s3.cn-northwest-1.amazonaws.com.cn",
      pathStyle: false,
    });
    expect(screen.getByTestId("storage-preset-hint")).toHaveTextContent("北京（cn-north-1）");
    // A China region typed under the global provider is refused, with the way out.
    await user.selectOptions(screen.getByLabelText("服务商"), "aws");
    await user.clear(screen.getByLabelText("区域"));
    await user.type(screen.getByLabelText("区域"), "cn-north-1");
    expect(screen.getByText("这是中国区域，请改选「AWS S3（中国区域）」。")).toBeInTheDocument();
  });

  it("suggests a service's regions and asks R2 for its account only", async () => {
    const user = userEvent.setup();
    let form = emptyStorageForm();
    render(<Form start={s3} onForm={(next) => (form = next)} />);
    await user.selectOptions(screen.getByLabelText("服务商"), "oss");
    const region = screen.getByLabelText("区域");
    const list = document.getElementById(region.getAttribute("list") ?? "");
    expect(list?.querySelectorAll("option").length).toBeGreaterThan(5);
    await user.type(region, "cn-hongkong");
    expect(form.endpoint).toBe("https://s3.oss-cn-hongkong.aliyuncs.com");
    await user.selectOptions(screen.getByLabelText("服务商"), "r2");
    expect(screen.queryByLabelText("区域")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("账户 ID"), "not an id");
    expect(screen.getByText("账户 ID 是 32 个十六进制字符。")).toBeInTheDocument();
    await user.clear(screen.getByLabelText("账户 ID"));
    await user.type(screen.getByLabelText("账户 ID"), "0123456789abcdef0123456789abcdef");
    expect(form).toMatchObject({
      region: "auto",
      endpoint: "https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com",
    });
  });

  it("chooses a manual sync file, showing what it chose and replacing it", async () => {
    const user = userEvent.setup();
    let form = emptyStorageForm();
    const answers: (string | null)[] = [null, "phone.lockrasync", "desk.lockrasync"];
    const pickFile = async () => answers.shift() ?? null;
    render(<Form size="lg" start={s3} onForm={(next) => (form = next)} pickFile={pickFile} />);
    await user.click(screen.getByRole("radio", { name: "文件（手动）" }));
    expect(screen.getByTestId("storage-file")).toBeInTheDocument();
    expect(screen.getByText("还没有选择同步文件")).toBeInTheDocument();
    // Cancelled: nothing chosen. Then a file that is chosen.
    await user.click(screen.getByRole("button", { name: "选择同步文件…" }));
    expect(form.file).toBe("");
    await user.click(screen.getByRole("button", { name: "选择同步文件…" }));
    expect(form).toMatchObject({ kind: "file", file: "phone.lockrasync" });
    expect(screen.getByTestId("storage-file-name")).toHaveTextContent("phone.lockrasync");
    expect(screen.getByRole("button", { name: "更换同步文件…" })).toBeInTheDocument();
    // And a different one replaces it.
    await user.click(screen.getByRole("button", { name: "更换同步文件…" }));
    expect(form.file).toBe("desk.lockrasync");
    expect(screen.getByTestId("storage-file-name")).toHaveTextContent("desk.lockrasync");
  });

  it("asks for the manual sync file alone where that is the only kind", () => {
    render(<Form onForm={() => undefined} pickFile={async () => null} fileOnly />);
    // Importing a sync file: the kind's switch and its hint are left out, the picker stays.
    expect(screen.queryByRole("radio", { name: "文件（手动）" })).not.toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Lockra 中继" })).not.toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "S3 兼容" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "选择同步文件…" })).toBeInTheDocument();
  });

  it("says what a refusal most likely means for the chosen service", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Form start={s3} onForm={() => {}} failure="sync_denied" />);
    expect(screen.queryByTestId("storage-failure-hint")).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("服务商"), "aws");
    expect(screen.getByTestId("storage-failure-hint")).toHaveTextContent("中国区域与全球区域");
    rerender(<Form start={s3} onForm={() => {}} failure="sync_storage_failed" />);
    expect(screen.queryByTestId("storage-failure-hint")).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("服务商"), "cos");
    expect(screen.getByTestId("storage-failure-hint")).toHaveTextContent("APPID");
    await user.selectOptions(screen.getByLabelText("服务商"), "oss");
    expect(screen.getByTestId("storage-failure-hint")).toHaveTextContent("2025 年 3 月 20 日");
    rerender(<Form start={s3} onForm={() => {}} failure="sync_denied" />);
    await user.click(screen.getByRole("radio", { name: "文件（手动）" }));
    expect(screen.queryByTestId("storage-failure-hint")).not.toBeInTheDocument();
  });

  it("shows the storage's own failure with the fields to change", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Form start={s3} onForm={() => {}} failure="sync_denied" />);
    expect(screen.getByTestId("storage-error")).toHaveTextContent(
      "存储服务拒绝访问，请检查访问密钥或密码",
    );
    // Another field's failure is not the storage's to show.
    rerender(<Form start={s3} onForm={() => {}} failure="sync_wrong_credentials" />);
    expect(screen.queryByTestId("storage-error")).not.toBeInTheDocument();
    // A relay's refusal belongs beside its address and code.
    rerender(<Form start={s3} onForm={() => {}} failure="sync_registration_required" />);
    await user.click(screen.getByRole("radio", { name: "Lockra 中继" }));
    expect(screen.getByTestId("storage-error")).toHaveTextContent("这个中继只接受登记过的同步空间");
    // And a cloud drive's folder's, beside the folder.
    rerender(
      <Form
        start={s3}
        onForm={() => {}}
        failure="sync_folder_missing"
        pickFolder={async () => null}
      />,
    );
    await user.click(screen.getByRole("radio", { name: "网盘文件夹" }));
    expect(screen.getByTestId("storage-error")).toHaveTextContent("找不到同步文件夹");
  });
});
