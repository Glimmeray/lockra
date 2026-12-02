import {
  type JoinSource,
  emptyStorageForm,
  errorText,
  isLockraError,
  isSealedInvite,
  isStorageFailure,
  storageComplete,
  storageConfig,
  withPreset,
} from "@lockra/shared";
import {
  Button,
  Input,
  PasswordField,
  Segmented,
  StorageFields,
  Textarea,
  useBackend,
  useT,
  useUiState,
} from "@lockra/ui";
import { type SubmitEvent, useState } from "react";
import { useSubmit } from "../../app/dispatch";

type Mode = "invite" | "key";

/** Joining a space: another device's invitation (a sealed one with its code), which hands the
 *  space over, or a recovery with the storage and the recovery key typed in. An invitation needs
 *  this computer's own master password alone: on the welcome screen (`newVault`) a new one, typed
 *  twice; with a vault, the vault's. A recovery opens the space with the master password of a
 *  device in it: on the welcome screen it becomes this vault's; with a vault, its own is tried
 *  first, and only when the space's devices use another one does the form ask for that too. An
 *  invitation without storage (a space in a manual sync file of the other device) asks how this
 *  device reaches the space: the manual sync file. */
export function JoinForm({
  newVault = false,
  onCancel,
  importFile = false,
}: {
  newVault?: boolean;
  onCancel?: () => void;
  /** A sync file to import: a recovery with the file alone, so no invitation and no other kind
   *  of storage (Settings › Sync's first button on a device that does not sync yet). */
  importFile?: boolean;
}) {
  const t = useT();
  const { backend } = useBackend();
  const { platform } = useUiState();
  const [mode, setMode] = useState<Mode>("invite");
  const [invite, setInvite] = useState("");
  const [code, setCode] = useState("");
  // The core said this vault's password opens nothing in the space: the space's is asked for.
  const [askSpace, setAskSpace] = useState(false);
  // The invitation holds the sync key alone: this computer's way to the space is asked for.
  const [askStorage, setAskStorage] = useState(false);
  const [storage, setStorage] = useState(emptyStorageForm);
  const [syncKey, setSyncKey] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [spacePassword, setSpacePassword] = useState("");
  const [deviceName, setDeviceName] = useState(() => t(`sync.platformDevice.${platform}`));
  const submit = useSubmit();
  // Importing is a recovery with the file: the invitation side of the form does not exist there.
  const active: Mode = importFile ? "key" : mode;
  const sealed = active === "invite" && isSealedInvite(invite);
  const withStorage = active === "key" || askStorage;
  const sourceReady =
    (active === "invite"
      ? invite.trim() !== "" && (!sealed || code.trim() !== "")
      : syncKey.trim() !== "") &&
    (!withStorage ||
      (storageComplete(storage) && (storage.kind !== "file" || storage.file !== "")));
  // A new vault's own password, typed twice: an invitation asks no other.
  const choosing = newVault && active === "invite";
  const mismatch = choosing && repeat !== "" && repeat !== password;
  const ready = sourceReady && password !== "" && (!choosing || repeat === password);
  // A recovery whose space's devices use another password asks for it too.
  const showSpace = !newVault && askSpace && active === "key";
  const onSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (!ready) return;
    const source: JoinSource =
      active === "invite"
        ? {
            type: "invite",
            text: invite.trim(),
            code: sealed ? code.trim() : undefined,
            storage: askStorage ? storageConfig(storage) : undefined,
          }
        : { type: "manual", storage: storageConfig(storage), sync_key: syncKey.trim() };
    const space_password = showSpace && spacePassword !== "" ? spacePassword : undefined;
    await submit.run(async () => {
      try {
        return await backend.dispatch({
          command: "sync_join",
          source,
          password,
          device_name: deviceName,
          space_password,
        });
      } catch (failure: unknown) {
        if (isLockraError(failure) && failure.code === "sync_space_password_needed")
          setAskSpace(true);
        if (isLockraError(failure) && failure.code === "sync_invite_needs_storage" && !askStorage) {
          setAskStorage(true);
          // Most likely the same cloud drive's folder on this computer.
          setStorage((form) => withPreset(form, { kind: "folder" }));
        }
        throw failure;
      }
    });
    setPassword("");
    setRepeat("");
    setSpacePassword("");
  };
  // Asked for this computer's storage, the section that asks says why; a storage's own refusal
  // shows beside its fields, never under the master password.
  const error =
    submit.error === undefined ||
    submit.error === "sync_invite_needs_storage" ||
    isStorageFailure(submit.error)
      ? undefined
      : errorText(t, submit.error);
  // What the space's password is asked for, or refused for, shows under it.
  const spaceError =
    showSpace &&
    (submit.error === "sync_space_password_needed" ||
      (spacePassword !== "" && submit.error === "sync_wrong_credentials"));
  const codeError = submit.error === "sync_invite_code_wrong";
  return (
    <form
      onSubmit={(e) => void onSubmit(e)}
      className="flex flex-col gap-3"
      data-testid="sync-join">
      {!importFile && (
        <Segmented
          label={t("sync.off.joinTitle")}
          value={mode}
          onChange={setMode}
          options={[
            { value: "invite", label: t("sync.join.fromInvite") },
            { value: "key", label: t("sync.join.fromKey") },
          ]}
          className="self-start"
        />
      )}
      {active === "invite" ? (
        <Textarea
          label={t("sync.join.invite")}
          value={invite}
          onChange={(e) => setInvite(e.target.value)}
          placeholder="lockra-invite:…"
          mono
          rows={3}
          spellCheck={false}
        />
      ) : (
        <>
          <StorageFields
            failure={submit.error}
            form={storage}
            onChange={(patch) => setStorage((form) => ({ ...form, ...patch }))}
            pickFolder={() => backend.pickSyncFolder()}
            pickFile={() => backend.pickSyncFile()}
            manualOnly
            fileOnly={importFile}
          />
          <Input
            label={t("sync.join.syncKey")}
            value={syncKey}
            onChange={(e) => setSyncKey(e.target.value)}
            placeholder="LKS1-XXXX-XXXX-…"
            mono
            spellCheck={false}
            autoComplete="off"
          />
        </>
      )}
      {active === "invite" && (
        <p className="-mt-1 text-[12px] text-fg-subtle">{t("sync.join.inviteHint")}</p>
      )}
      {active === "invite" && askStorage && (
        <div className="flex flex-col gap-3" data-testid="sync-join-storage">
          <p className="text-[12px] text-fg-muted">{t("sync.join.needsStorage")}</p>
          <StorageFields
            failure={submit.error}
            form={storage}
            onChange={(patch) => setStorage((form) => ({ ...form, ...patch }))}
            pickFolder={() => backend.pickSyncFolder()}
            pickFile={() => backend.pickSyncFile()}
            manualOnly
          />
        </div>
      )}
      {sealed && (
        <Input
          label={t("sync.join.code")}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          help={t("sync.join.codeHint")}
          error={codeError ? error : undefined}
          placeholder="XXXXX-XXXXX"
          mono
          spellCheck={false}
          autoComplete="off"
          className="sm:max-w-xs"
        />
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label={t("sync.deviceName")}
          value={deviceName}
          onChange={(e) => setDeviceName(e.target.value)}
          help={t("sync.deviceNameHint")}
          maxLength={64}
          // Two passwords share the next row: the space's besides this vault's, or a new one twice.
          className={showSpace || choosing ? "sm:col-span-2" : undefined}
        />
        <PasswordField
          label={t(
            choosing
              ? "sync.join.newPassword"
              : newVault
                ? "sync.spacePassword"
                : "sync.join.vaultPassword",
          )}
          value={password}
          onChange={setPassword}
          help={t(
            choosing
              ? "sync.join.newPasswordHint"
              : newVault
                ? "sync.spacePasswordHint"
                : "sync.join.vaultPasswordHint",
          )}
          autoComplete={choosing ? "new-password" : "current-password"}
          error={spaceError || codeError ? undefined : error}
        />
        {choosing && (
          <PasswordField
            label={t("welcome.create.repeat")}
            value={repeat}
            onChange={setRepeat}
            autoComplete="new-password"
            error={mismatch ? t("welcome.create.mismatch") : undefined}
          />
        )}
        {showSpace && (
          <PasswordField
            label={t("sync.join.otherPassword")}
            value={spacePassword}
            onChange={setSpacePassword}
            help={t("sync.join.otherPasswordHint")}
            autoComplete="off"
            error={spaceError ? error : undefined}
          />
        )}
      </div>
      {newVault && <p className="text-[12px] text-fg-subtle">{t("sync.join.newVault")}</p>}
      <div className="flex items-center gap-2">
        <Button
          variant="primary"
          type="submit"
          icon={importFile ? "fileText" : "link"}
          loading={submit.busy}
          disabled={!ready}>
          {t(importFile ? "sync.off.importSubmit" : "sync.join.submit")}
        </Button>
        {onCancel && (
          <Button variant="ghost" onClick={onCancel}>
            {t("common.cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}
