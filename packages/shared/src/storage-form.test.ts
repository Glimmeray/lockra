import {
  emptyStorageForm,
  isSealedInvite,
  storageComplete,
  storageConfig,
  storageFormFrom,
  storageSummary,
  formSummary,
} from "./storage-form";

describe("the sync storage form", () => {
  it("makes trimmed settings and keeps the secret as typed", () => {
    const s3 = {
      ...emptyStorageForm(),
      kind: "s3" as const,
      endpoint: " https://s3.example.com ",
      region: " auto ",
      bucket: " vault ",
      accessKeyId: " AKID ",
      secretAccessKey: " secret ",
      prefix: " lockra ",
      pathStyle: true,
    };
    expect(storageConfig(s3)).toEqual({
      kind: "s3",
      endpoint: "https://s3.example.com",
      region: "auto",
      bucket: "vault",
      prefix: "lockra",
      access_key_id: "AKID",
      secret_access_key: " secret ",
      path_style: true,
    });
    // A manual sync file carries nothing: the core names it.
    expect(storageConfig({ ...emptyStorageForm(), kind: "file" as const })).toEqual({
      kind: "file",
    });
  });

  it("is complete once every field of its kind is filled", () => {
    const s3 = {
      ...emptyStorageForm(),
      kind: "s3" as const,
      endpoint: "e",
      region: "r",
      bucket: "b",
      accessKeyId: "a",
    };
    expect(storageComplete(s3)).toBe(false);
    expect(storageComplete({ ...s3, secretAccessKey: "s" })).toBe(true);
    // A manual sync file needs nothing typed.
    expect(storageComplete({ ...emptyStorageForm(), kind: "file" as const })).toBe(true);
  });

  it("sends a relay's registration code only when one is typed", () => {
    const relay = {
      ...emptyStorageForm(),
      kind: "relay" as const,
      url: " https://relay.example.com ",
    };
    expect(storageConfig(relay)).toEqual({ kind: "relay", url: "https://relay.example.com" });
    expect(storageConfig({ ...relay, registrationCode: "  " })).toEqual({
      kind: "relay",
      url: "https://relay.example.com",
    });
    expect(storageConfig({ ...relay, registrationCode: " abcd-efgh " })).toEqual({
      kind: "relay",
      url: "https://relay.example.com",
      registration_code: "abcd-efgh",
    });
    // A space's settings start without it: it is typed in again, like a secret.
    expect(
      storageFormFrom({ kind: "relay", url: "https://relay.example.com" }).registrationCode,
    ).toBe("");
  });

  it("sums up where a form points as a space's place is summed up", () => {
    const form = emptyStorageForm();
    // A manual sync file has no place to show: its name is the core's to keep.
    expect(formSummary({ ...form, kind: "file" })).toBe("");
    expect(
      formSummary({
        ...form,
        kind: "s3",
        endpoint: "https://s3.example.com",
        bucket: "vault",
        prefix: "phone",
      }),
    ).toBe("s3.example.com / vault / phone");
    expect(formSummary({ ...form, kind: "relay", url: "https://relay.example.com/" })).toBe(
      "relay.example.com",
    );
    expect(formSummary({ ...form, kind: "folder", folder: "D:\\坚果云\\Lockra" })).toBe(
      "D:\\坚果云\\Lockra",
    );
  });

  it("sums a relay up as its host, and a folder as its path", () => {
    expect(storageSummary({ kind: "relay", url: "https://relay.example.com" })).toBe(
      "relay.example.com",
    );
    expect(storageSummary({ kind: "relay", url: "not an address" })).toBe("not an address");
    expect(storageFormFrom({ kind: "folder", path: "/home/me/Dropbox/Lockra" })).toMatchObject({
      kind: "folder",
      url: "",
    });
  });

  it("starts from a space's settings without the secret, and sums them up in a line", () => {
    const s3 = {
      kind: "s3" as const,
      endpoint: "https://s3.eu-central-1.amazonaws.com",
      region: "eu-central-1",
      bucket: "vault",
      prefix: "/lockra/",
      access_key_id: "AKID",
      path_style: false,
    };
    expect(storageFormFrom(s3)).toMatchObject({
      kind: "s3",
      endpoint: s3.endpoint,
      bucket: "vault",
      accessKeyId: "AKID",
      secretAccessKey: "",
    });
    expect(storageSummary(s3)).toBe("s3.eu-central-1.amazonaws.com / vault / lockra");
    // A space set up on WebDAV by an older Lockra opens as a new file form: its transport is gone.
    const retired = { kind: "retired" as const, was: "webdav" };
    expect(storageFormFrom(retired)).toEqual(emptyStorageForm());
    expect(storageSummary(retired)).toBe("");
  });

  it("names a folder only as the one the dialog chose, and asks for it again", () => {
    const folder = { ...emptyStorageForm(), kind: "folder" as const, preset: "folder" as const };
    expect(storageComplete(folder)).toBe(false);
    const chosen = { ...folder, folder: "/Users/me/Dropbox/Lockra" };
    expect(storageComplete(chosen)).toBe(true);
    // No path goes to the core: it takes the folder its dialog chose.
    expect(storageConfig(chosen)).toEqual({ kind: "folder" });
    const view = { kind: "folder" as const, path: "C:\\Users\\me\\OneDrive\\Lockra" };
    expect(storageSummary(view)).toBe("C:\\Users\\me\\OneDrive\\Lockra");
    expect(storageFormFrom(view)).toMatchObject({ kind: "folder", preset: "folder", folder: "" });
  });

  it("tells a sealed invitation, which needs its code, from a plain one", () => {
    expect(isSealedInvite("  lockra-invite:2:TEtTSU5WVDI\n")).toBe(true);
    expect(isSealedInvite("lockra-invite:1:eyJzdG9yYWdlIjp7fX0")).toBe(false);
    expect(isSealedInvite("")).toBe(false);
  });
});
