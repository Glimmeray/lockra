// Create a password notebook or connect an existing WebDAV sync space.
import { errorText, passwordLongEnough } from "@lockra/shared";
import {
  Button,
  CardGrid,
  Logo,
  Panel,
  PasswordField,
  useBackend,
  useI18n,
} from "@lockra/ui";
import { type SubmitEvent, useState } from "react";
import { useSubmit } from "../app/dispatch";
import { JoinForm } from "../features/sync/JoinForm";

export function Welcome() {
  const { t } = useI18n();
  return (
    <div
      className="mx-auto flex w-full max-w-[880px] flex-col gap-6 px-6 py-10"
      data-testid="page-welcome">
      <header className="flex items-center gap-4">
        <Logo size={48} />
        <div className="min-w-0">
          <h1 className="text-[20px] font-semibold text-fg">{t("welcome.title")}</h1>
          <p className="mt-1 text-[13px] text-fg-muted">{t("welcome.subtitle")}</p>
        </div>
      </header>
      <CardGrid min={320}>
        <CreateVault />
      </CardGrid>
      <JoinSync />
    </div>
  );
}

function JoinSync() {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <Panel eyebrow={t("welcome.join.title")} data-testid="welcome-join">
      <div className="flex flex-col gap-3">
        <p className="text-[13px] text-fg-muted">{t("welcome.join.body")}</p>
        {open ? (
          <JoinForm newVault onCancel={() => setOpen(false)} />
        ) : (
          <Button
            icon="link"
            className="self-start"
            onClick={() => setOpen(true)}
            data-testid="welcome-join-open">
            {t("welcome.join.open")}
          </Button>
        )}
      </div>
    </Panel>
  );
}

function CreateVault() {
  const { t } = useI18n();
  const { backend } = useBackend();
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const submit = useSubmit();
  const mismatch = repeat !== "" && repeat !== password;
  const ready = passwordLongEnough(password) && repeat === password;
  const onSubmit = async (event: SubmitEvent) => {
    event.preventDefault();
    if (!ready) return;
    await submit.run(() => backend.dispatch({ command: "vault_create", password }));
  };
  return (
    <Panel eyebrow={t("welcome.create.title")} data-testid="welcome-create">
      <form onSubmit={(e) => void onSubmit(e)} className="flex flex-col gap-3">
        <p className="text-[13px] text-fg-muted">{t("welcome.create.body")}</p>
        <PasswordField
          label={t("welcome.create.password")}
          value={password}
          onChange={setPassword}
          strength
          autoFocus
          autoComplete="new-password"
          help={t("welcome.create.hint")}
          error={submit.error === undefined ? undefined : errorText(t, submit.error)}
        />
        <PasswordField
          label={t("welcome.create.repeat")}
          value={repeat}
          onChange={setRepeat}
          autoComplete="new-password"
          error={mismatch ? t("welcome.create.mismatch") : undefined}
        />
        <Button
          variant="primary"
          type="submit"
          icon="lock"
          loading={submit.busy}
          disabled={!ready}
          className="self-start">
          {t("welcome.create.submit")}
        </Button>
      </form>
    </Panel>
  );
}


