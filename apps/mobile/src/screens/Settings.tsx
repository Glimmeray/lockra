import {
  AUTO_LOCK_CHOICES,
  LOCALE_SETTINGS,
  storageSummary,
  syncStatusLine,
} from "@lockra/shared";
import {
  Icon,
  Segmented,
  Select,
  THEME_COLUMNS,
  ThemeTile,
  pickTheme,
  resolveTheme,
  systemPrefersDark,
  themePair,
  useI18n,
  useNow,
  useT,
  useUiState,
  useUpdateSettings,
} from "@lockra/ui";
import { useNav } from "../app/nav";
import { ActionRow } from "../components/ActionRow";
import { Page } from "../components/Page";
import { Field, InfoRow, Section, SwitchRow } from "../components/Rows";

export function Settings() {
  const { t } = useI18n();
  const nav = useNav();
  const { settings, app_version: version } = useUiState();
  const update = useUpdateSettings();
  const systemDark = systemPrefersDark();
  const resolved = resolveTheme(settings, systemDark);
  const never = t("common.never");
  return (
    <Page title={t("settings.title")} testId="page-settings">
      <div className="flex flex-col gap-5">
        <Section title={t("settings.section.general")}>
          <Field label={t("settings.general.locale.label")}>
            <Segmented
              size="lg"
              label={t("settings.general.locale.label")}
              value={settings.locale}
              onChange={(value) => update({ locale: value })}
              options={LOCALE_SETTINGS.map((value) => ({
                value,
                label: t(`settings.general.locale.${value}`),
              }))}
              className="self-start"
            />
          </Field>
        </Section>
        <Section title={t("settings.section.appearance")}>
          <SwitchRow
            label={t("theme.followSystem")}
            checked={settings.follow_system_theme}
            onChange={(follow) =>
              update({ follow_system_theme: follow, theme: follow ? settings.theme : resolved })
            }
            testId="settings-follow-system"
          />
          <div className="flex flex-col gap-2 px-4 py-3">
            <div
              role="radiogroup"
              aria-label={t("settings.appearance.theme")}
              className="grid grid-cols-[148px_1fr_148px] items-start justify-center gap-y-3">
              <span className="text-[13px] text-fg-muted">{t("settings.appearance.light")}</span>
              <span />
              <span className="text-[13px] text-fg-muted">{t("settings.appearance.dark")}</span>
              {THEME_COLUMNS.map(([light, dark]) => {
                // Following the system: the pair it switches within, linked across the row.
                const paired = settings.follow_system_theme && themePair(resolved)[0] === light;
                return [
                  <ThemeTile
                    key={light}
                    theme={light}
                    selected={resolved === light}
                    caption={null}
                    onSelect={(theme) => update(pickTheme(settings, theme, systemDark))}
                  />,
                  <span
                    key={`${light}-pair`}
                    className="flex h-[104px] items-center justify-center">
                    {paired && (
                      <span
                        aria-hidden
                        data-testid="theme-pair"
                        data-column={light}
                        className="text-accent-text">
                        <Icon name="link" size={16} />
                      </span>
                    )}
                  </span>,
                  <ThemeTile
                    key={dark}
                    theme={dark}
                    selected={resolved === dark}
                    caption={null}
                    onSelect={(theme) => update(pickTheme(settings, theme, systemDark))}
                  />,
                ];
              })}
            </div>
            <span className="text-[13px] text-fg-muted">{t("settings.appearance.themeHint")}</span>
          </div>
        </Section>
        <Section title={t("settings.section.security")}>
          <Field label={t("settings.security.autoLock")} hint={t("settings.security.autoLockHint")}>
            <Select
              size="lg"
              aria-label={t("settings.security.autoLock")}
              value={String(settings.auto_lock_minutes)}
              onChange={(value) => update({ auto_lock_minutes: Number(value) })}
              options={AUTO_LOCK_CHOICES.map((n) => ({
                value: String(n),
                label: n === 0 ? never : t("common.minutes", { n }),
              }))}
            />
          </Field>
          <div className="p-1">
            <ActionRow
              icon="key"
              label={t("settings.security.changePassword")}
              opensPage
              onClick={() => nav.open({ name: "password" })}
              testId="settings-password"
            />
          </div>
        </Section>
        <Section title={t("settings.section.sync")}>
          <div className="p-1">
            <SyncRow />
          </div>
        </Section>
        <Section title={t("settings.section.about")}>
          <InfoRow
            label={t("settings.about.version")}
            value={`Lockra ${version}`}
            testId="about-version"
          />
          <InfoRow label={t("settings.about.license")} value="Apache-2.0" />
        </Section>
      </div>
    </Page>
  );
}

/** Sync: off, the way to set it up; on, how the last run went and where the space is. */
function SyncRow() {
  const t = useT();
  const nav = useNav();
  const now = useNow();
  const { space } = useUiState().sync;
  return (
    <ActionRow
      icon="cloud"
      label={space === null ? t("mobile.sync.rowOff") : syncStatusLine(space.status, t, now).text}
      hint={
        space === null
          ? t("mobile.sync.settingsHint")
          : `${t(`sync.storage.${space.storage.kind}`)} · ${storageSummary(space.storage)}`
      }
      opensPage
      onClick={() => nav.open({ name: "sync" })}
      testId="settings-sync"
    />
  );
}
