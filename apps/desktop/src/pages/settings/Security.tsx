import {
  AUTO_LOCK_CHOICES,
  CLIPBOARD_CHOICES,
  errorText,
  passwordLongEnough,
} from "@lockra/shared";
import {
  Button,
  PasswordField,
  Select,
  SettingsPane,
  SettingsRows,
  SettingsSection,
  StatusRow,
  useBackend,
  useT,
  useUiState,
} from "@lockra/ui";
import { type SubmitEvent, useState } from "react";
import { useSubmit } from "../../app/dispatch";
import { useToaster } from "../../app/notices";
import { useUpdateSettings } from "../../app/settings";

/** Notebook security: lock time, clipboard clearing and the master password. */
export function Security() {
  const t = useT();
  const { settings } = useUiState();
  const update = useUpdateSettings();
  const never = t("common.never");
  return (
    <SettingsPane title={t("settings.section.security")} lede={t("settings.security.lede")}>
      <SettingsRows>
        <StatusRow
          label={t("settings.security.autoLock")}
          help={t("settings.security.autoLockHint")}>
          <Select
            size="sm"
            aria-label={t("settings.security.autoLock")}
            value={String(settings.auto_lock_minutes)}
            onChange={(v) => update({ auto_lock_minutes: Number(v) })}
            options={AUTO_LOCK_CHOICES.map((n) => ({
              value: String(n),
              label: n === 0 ? never : t("common.minutes", { n }),
            }))}
          />
        </StatusRow>
        <StatusRow
          label={t("settings.security.clipboard")}
          help={t("settings.security.clipboardHint")}>
          <Select
            size="sm"
            aria-label={t("settings.security.clipboard")}
            value={String(settings.clipboard_clear_seconds)}
            onChange={(v) => update({ clipboard_clear_seconds: Number(v) })}
            options={CLIPBOARD_CHOICES.map((n) => ({
              value: String(n),
              label: n === 0 ? never : t("common.seconds", { n }),
            }))}
          />
        </StatusRow>
      </SettingsRows>
      <ChangePassword />
    </SettingsPane>
  );
}



function ChangePassword() {
  const t = useT();
  const { backend } = useBackend();
  const toaster = useToaster();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const submit = useSubmit();
  const mismatch = repeat !== "" && repeat !== next;
  const ready = current !== "" && passwordLongEnough(next) && repeat === next;
  const onSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (!ready) return;
    const done = await submit.run(() =>
      backend.dispatch({ command: "vault_change_password", current, new: next }),
    );
    setCurrent("");
    if (done === undefined) return;
    setNext("");
    setRepeat("");
    toaster.info(t("settings.security.changed"));
  };
  const error = submit.error === undefined ? undefined : errorText(t, submit.error);
  return (
    <SettingsSection
      title={t("settings.security.changePassword")}
      description={t("settings.security.changePasswordHint")}
      data-testid="change-password">
      <form onSubmit={(e) => void onSubmit(e)} className="grid max-w-[36rem] gap-3 sm:grid-cols-2">
        <PasswordField
          label={t("settings.security.current")}
          value={current}
          onChange={setCurrent}
          autoComplete="current-password"
          className="sm:col-span-2"
          error={submit.error === "wrong_password" ? error : undefined}
        />
        <PasswordField
          label={t("settings.security.newPassword")}
          value={next}
          onChange={setNext}
          strength
          autoComplete="new-password"
          error={
            submit.error !== undefined && submit.error !== "wrong_password" ? error : undefined
          }
        />
        <PasswordField
          label={t("settings.security.repeat")}
          value={repeat}
          onChange={setRepeat}
          autoComplete="new-password"
          error={mismatch ? t("welcome.create.mismatch") : undefined}
        />
        <Button
          variant="primary"
          type="submit"
          loading={submit.busy}
          disabled={!ready}
          className="justify-self-start">
          {t("settings.security.changePassword")}
        </Button>
      </form>
    </SettingsSection>
  );
}

