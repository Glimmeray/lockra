// Password notebook form. Hidden values and existing integration metadata stay unchanged.
import {
  type ItemView,
  type LoginFieldDraft,
  type LoginForm,
  blankField,
  blankLoginForm,
  blankUrl,
  errorText,
  isAccountField,
  itemGroups,
  itemTags,
  loginDraft,
  loginFormOf,
  loginPatch,
  loginProblems,
  typedPassword,
} from "@lockra/shared";
import {
  Banner,
  Button,
  IconButton,
  Input,
  PasswordField,
  Segmented,
  TagsInput,
  Textarea,
  useBackend,
  useItems,
  useSubmit,
  useT,
} from "@lockra/ui";
import {
  type ReactNode,
  type SubmitEvent,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNav } from "../app/nav";
import { useItemActions } from "../app/verify";
import { GroupInput } from "../components/GroupInput";
import { DeleteLoginDialog } from "../components/LoginParts";
import { Page } from "../components/Page";
import { SwitchRow } from "../components/Rows";

export function LoginEdit({ item, title = "" }: { item?: ItemView; title?: string }) {
  const t = useT();
  const nav = useNav();
  const { backend } = useBackend();
  const items = useItems();
  const actions = useItemActions();
  const formId = useId();
  const submit = useSubmit();
  const formRef = useRef<HTMLFormElement>(null);
  const [form, setForm] = useState<LoginForm>(() =>
    item ? loginFormOf(item) : blankLoginForm(title),
  );
  const [tried, setTried] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [notesShown, setNotesShown] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const groups = useMemo(() => itemGroups(items ?? []), [items]);
  const tagSuggestions = useMemo(() => itemTags(items ?? []).map((c) => c.tag), [items]);
  const set = (change: Partial<LoginForm>) => setForm((f) => ({ ...f, ...change }));
  const accountField = form.fields.find((field) => isAccountField(field.label));
  const account = accountField?.value ?? "";
  const setAccount = (value: string) => {
    if (accountField === undefined) return;
    set({
      fields: form.fields.map((field) =>
        field.key === accountField.key ? { ...field, value, hidden: false } : field,
      ),
    });
  };
  const found = loginProblems(form);
  // The notes shown for editing are a secret view; it ends with the page, however it goes.
  useEffect(() => {
    if (!notesShown) return undefined;
    return () => {
      void backend.dispatch({ command: "secret_view_closed" }).catch(() => undefined);
    };
  }, [notesShown, backend]);
  // A save that found problems goes to the first of them, once they are drawn.
  useEffect(() => {
    if (attempt === 0) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [attempt]);
  const loadNotes = async () => {
    if (item === undefined) return;
    const answer = await actions.reveal(item, { notes: true });
    if (answer === undefined) return;
    setNotesShown(true);
    set({ notes: answer.notes ?? "" });
  };
  const save = async (event: SubmitEvent) => {
    event.preventDefault();
    setTried(true);
    if (found.count > 0) {
      setAttempt((n) => n + 1);
      return;
    }
    if (item === undefined) {
      const added = await submit.run(() =>
        backend.dispatch({ command: "item_add", draft: loginDraft(form) }),
      );
      // The new login's page takes the form's place.
      if (added !== undefined) nav.replace({ name: "login", id: added.id });
      return;
    }
    const done = await submit.run(() =>
      backend.dispatch({ command: "item_update", id: item.id, patch: loginPatch(form) }),
    );
    if (done !== undefined) nav.back();
  };
  return (
    <Page
      title={item === undefined ? t("item.newTitle") : t("item.editTitle")}
      testId="page-login-edit"
      actions={
        <Button
          variant="primary"
          type="submit"
          form={formId}
          loading={submit.busy}
          disabled={form.title.trim() === ""}
          data-testid="login-save">
          {t("item.save")}
        </Button>
      }>
      <form
        ref={formRef}
        id={formId}
        onSubmit={(e) => void save(e)}
        noValidate
        className="flex flex-col gap-5">
        {tried && found.count > 0 && (
          <Banner
            tone="danger"
            marker="bar"
            title={t("item.errors.title", { n: found.count })}
            data-testid="login-errors"
          />
        )}
        {submit.error !== undefined && (
          <Banner tone="danger" marker="bar">
            {errorText(t, submit.error)}
          </Banner>
        )}
        <div className="flex flex-col gap-3">
          <Input
            size="lg"
            label={t("item.title")}
            placeholder={t("item.titlePlaceholder")}
            value={form.title}
            onChange={(e) => set({ title: e.target.value })}
            error={tried && found.title ? t("item.errors.title_required") : undefined}
            autoComplete="off"
            data-testid="login-title"
          />
          <Input
            size="lg"
            label={t("item.account")}
            value={account}
            onChange={(e) => setAccount(e.target.value)}
            autoComplete="off"
            data-testid="login-account"
          />
          <Input
            size="lg"
            label={t("item.username")}
            value={form.username}
            onChange={(e) => set({ username: e.target.value })}
            autoComplete="off"
            data-testid="login-username"
          />
          <Input
            size="lg"
            type="email"
            label={t("item.email")}
            value={form.email}
            onChange={(e) => set({ email: e.target.value })}
            autoComplete="off"
            data-testid="login-email"
          />
          <PasswordField
            size="lg"
            label={t("item.password")}
            value={form.password.kind === "keep" ? "" : form.password.value}
            onChange={(value) => set({ password: typedPassword(value, item !== undefined) })}
            placeholder={form.password.kind === "keep" ? t("item.fields.keep") : undefined}
            strength={form.password.kind !== "keep"}
            autoComplete="new-password"
            data-testid="login-password"
          />
        </div>
        <Part title={t("item.notes.label")} aside={t("item.notes.secret")}>
          {form.notes === undefined ? (
            <Button
              icon="eye"
              className="self-start"
              onClick={() => void loadNotes()}
              data-testid="login-notes-load">
              {t("passwords.detail.show")}
            </Button>
          ) : (
            <Textarea
              aria-label={t("item.notes.label")}
              value={form.notes}
              onChange={(e) => set({ notes: e.target.value })}
              className="h-24 text-[15px]"
              data-testid="login-notes"
            />
          )}
        </Part>
        <Part title={t("item.sites.label")}>
          {form.urls.map((row) => (
            <div key={row.key} className="flex flex-col gap-2" data-testid="login-url">
              <div className="flex items-start gap-2">
                <Input
                  size="lg"
                  aria-label={t("item.sites.label")}
                  placeholder={t("item.sites.placeholder")}
                  value={row.url}
                  mono={row.matching === "regex"}
                  inputMode="url"
                  onChange={(e) =>
                    set({
                      urls: form.urls.map((u) =>
                        u.key === row.key ? { ...u, url: e.target.value } : u,
                      ),
                    })
                  }
                  error={
                    tried && found.urls.has(row.key) ? t("item.errors.url_invalid") : undefined
                  }
                  className="min-w-0 flex-1"
                />
                <IconButton
                  icon="trash"
                  tone="danger"
                  label={t("item.sites.remove")}
                  size={40}
                  disabled={form.urls.length === 1 && row.url === ""}
                  onClick={() =>
                    set({
                      urls:
                        form.urls.length === 1
                          ? [blankUrl()]
                          : form.urls.filter((u) => u.key !== row.key),
                    })
                  }
                />
              </div>
            </div>
          ))}
          <Button
            variant="text"
            icon="plus"
            className="self-start"
            onClick={() => set({ urls: [...form.urls, blankUrl()] })}
            data-testid="login-add-url">
            {t("item.sites.add")}
          </Button>
        </Part>
        <Part title={t("item.fields.label")}>
          {form.fields
            .filter((f) => !f.removed && !isAccountField(f.label))
            .map((field) => (
              <CustomField
                key={field.key}
                field={field}
                onChange={(patch) =>
                  set({
                    fields: form.fields.map((f) => (f.key === field.key ? { ...f, ...patch } : f)),
                  })
                }
              />
            ))}
          <Button
            variant="text"
            icon="plus"
            className="self-start"
            onClick={() => set({ fields: [...form.fields, blankField()] })}
            data-testid="login-add-field">
            {t("item.fields.add")}
          </Button>
        </Part>
        <Part title={t("item.organize.label")}>
          <GroupInput value={form.group} onChange={(group) => set({ group })} groups={groups} />
          <div className="flex flex-col gap-1">
            <span className="text-[12px] text-fg-muted">{t("item.organize.tags")}</span>
            <TagsInput
              label={t("item.organize.tags")}
              value={form.tags}
              onChange={(tags) => set({ tags })}
              suggestions={tagSuggestions}
              placeholder={t("item.tags.placeholder")}
              data-testid="login-tags"
            />
          </div>
          <div className="-mx-4">
            <SwitchRow
              label={t("item.organize.favorite")}
              hint={t("item.organize.favoriteHelp")}
              checked={form.favorite}
              onChange={(favorite) => set({ favorite })}
              testId="login-favorite"
            />
          </div>
        </Part>
        {item !== undefined && !item.read_only && (
          <Button
            variant="text-danger"
            size="lg"
            className="self-start"
            onClick={() => setDeleting(true)}
            data-testid="login-delete">
            {t("mobile.logins.deleteLogin")}
          </Button>
        )}
      </form>
      {deleting && item !== undefined && (
        <DeleteLoginDialog
          item={item}
          onClose={() => setDeleting(false)}
          onDeleted={() => nav.popTo("logins")}
        />
      )}
    </Page>
  );
}

/** One part of the form: its title (and a note beside it), then its controls. */
function Part({ title, aside, children }: { title: string; aside?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3" aria-label={title}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-[13px] font-medium text-fg-muted">{title}</h2>
        {aside !== undefined && <span className="text-[12px] text-fg-subtle">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

/** A custom field: its name, text or hidden, its value. Its page field is the desktop's. */
function CustomField({
  field,
  onChange,
}: {
  field: LoginFieldDraft;
  onChange: (patch: Partial<LoginFieldDraft>) => void;
}) {
  const t = useT();
  return (
    <div className="flex flex-col gap-2 rounded-14 bg-inset p-3" data-testid="login-field">
      <div className="flex items-center gap-2">
        <Input
          size="lg"
          aria-label={t("item.fields.name")}
          placeholder={t("item.fields.name")}
          value={field.label}
          onChange={(e) => onChange({ label: e.target.value })}
          className="min-w-0 flex-1"
        />
        <IconButton
          icon="trash"
          tone="danger"
          label={t("item.fields.remove")}
          size={40}
          onClick={() => onChange({ removed: true })}
        />
      </div>
      <Segmented
        label={t("item.fields.label")}
        size="lg"
        value={field.hidden ? "hidden" : "text"}
        onChange={(v) => onChange({ hidden: v === "hidden" })}
        options={[
          { value: "text", label: t("item.fields.text") },
          { value: "hidden", label: t("item.fields.hidden") },
        ]}
      />
      <Input
        size="lg"
        aria-label={t("item.fields.value")}
        type={field.hidden ? "password" : "text"}
        mono={field.hidden}
        placeholder={field.value === undefined ? t("item.fields.keep") : t("item.fields.value")}
        value={field.value ?? ""}
        // A hidden value emptied while editing stays as it was, as the password does.
        onChange={(e) =>
          onChange({
            value:
              e.target.value === "" && field.id !== undefined && field.hidden
                ? undefined
                : e.target.value,
          })
        }
        autoComplete="off"
      />
    </div>
  );
}

