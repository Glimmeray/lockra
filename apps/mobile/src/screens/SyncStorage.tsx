import {
  type StorageConfig,
  type SyncSpaceView,
  errorText,
  formSummary,
  isLockraError,
  isStorageFailure,
  storageComplete,
  storageConfig,
  storageFormFrom,
} from "@lockra/shared";
import {
  Button,
  Dialog,
  PasswordField,
  StorageFields,
  useBackend,
  useSubmit,
  useT,
} from "@lockra/ui";
import { type SubmitEvent, useState } from "react";
import { useNav } from "../app/nav";
import { shown } from "../app/presence";
import { Page } from "../components/Page";

export function SyncStorage({ space }: { space: SyncSpaceView }) {
  const t = useT();
  const nav = useNav();
  const { backend } = useBackend();
  const [form, setForm] = useState(() => storageFormFrom(space.storage));
  const [password, setPassword] = useState("");
  // Settings that point where the space is not yet, kept with the password while the move is asked.
  const [moving, setMoving] = useState<StorageConfig | null>(null);
  const submit = useSubmit();
  const ready =
    storageComplete(form) &&
    (form.kind !== "file" || form.file !== "") &&
    password !== "";
  const failure = shown(submit.error);
  const save = async (storage: StorageConfig, move: boolean) => {
    const presence = { password };
    let ask = false;
    const done = await submit.run(async () => {
      try {
        return await backend.dispatch({
          command: "sync_set_storage",
          storage,
          ...presence,
          ...(move ? { move_here: true } : {}),
        });
      } catch (error) {
        // A place that holds nothing of the space yet: the user is asked to move it there.
        ask = !move && isLockraError(error) && error.code === "sync_space_not_found";
        if (ask) return undefined;
        throw error;
      }
    });
    if (ask) {
      setMoving(storage);
      return;
    }
    setMoving(null);
    setPassword("");
    if (done !== undefined) nav.back();
  };
  const onSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (!ready) return;
    await save(storageConfig(form), false);
  };
  const cancelMove = () => {
    setMoving(null);
    setPassword("");
  };
  return (
    <Page title={t("sync.storageEdit")} testId="page-sync-storage">
      <form
        onSubmit={(e) => void onSubmit(e)}
        className="flex flex-col gap-4"
        data-testid="sync-storage-form">
        <p className="text-[14px] text-fg-muted">{t("sync.storageEditBody")}</p>
        <StorageFields
          failure={submit.error}
          size="lg"
          form={form}
          onChange={(patch) => setForm((current) => ({ ...current, ...patch }))}
          pickFile={() => backend.pickSyncFile()}
          manualOnly
        />
        <PasswordField
          size="lg"
          label={t("sync.masterPassword")}
          value={password}
          onChange={setPassword}
          autoComplete="current-password"
        />
        {failure !== undefined && !isStorageFailure(failure) && (
          <p role="alert" className="text-[13px] text-danger">
            {errorText(t, failure)}
          </p>
        )}
        <Button variant="primary" size="lg" type="submit" loading={submit.busy} disabled={!ready}>
          {t("common.save")}
        </Button>
      </form>
      {moving !== null && (
        <Dialog
          open
          title={t("sync.move.title")}
          onClose={cancelMove}
          actions={
            <>
              <Button variant="ghost" size="lg" onClick={cancelMove}>
                {t("common.cancel")}
              </Button>
              <Button
                variant="primary"
                size="lg"
                loading={submit.busy}
                onClick={() => void save(moving, true)}>
                {t("sync.move.confirm")}
              </Button>
            </>
          }>
          <p>
            {t("sync.move.body", {
              place: `${t(`sync.storage.${moving.kind}`)} · ${formSummary(form)}`,
            })}
          </p>
        </Dialog>
      )}
    </Page>
  );
}
