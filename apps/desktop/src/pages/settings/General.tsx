import { LOCALE_SETTINGS } from "@lockra/shared";
import {
  Segmented,
  SettingsPane,
  SettingsRows,
  StatusRow,
  Toggle,
  useBackend,
  useT,
  useUiState,
} from "@lockra/ui";
import { useEffect, useState } from "react";
import { useUpdateSettings } from "../../app/settings";
import { UpdateControls } from "../../features/update/UpdateControls";

/** Notebook language, launch behavior and application updates. */
export function General() {
  const t = useT();
  const { settings, update: updater } = useUiState();
  const update = useUpdateSettings();
  return (
    <SettingsPane title={t("settings.section.general")} lede={t("settings.general.lede")}>
      <SettingsRows>
        <StatusRow
          label={t("settings.general.locale.label")}
          help={t("settings.general.localeHint")}>
          <Segmented
            label={t("settings.general.locale.label")}
            value={settings.locale}
            onChange={(locale) => update({ locale })}
            options={LOCALE_SETTINGS.map((value) => ({
              value,
              label: t(`settings.general.locale.${value}`),
            }))}
          />
        </StatusRow>
        <LaunchAtLoginRow />
        <StatusRow
          label={t("settings.general.autoUpdate")}
          help={t("settings.general.autoUpdateHelp")}
          data-testid="update-auto">
          <Toggle
            checked={settings.auto_update}
            disabled={updater.method === null}
            onChange={(auto_update) => update({ auto_update })}
            ariaLabel={t("settings.general.autoUpdate")}
          />
        </StatusRow>
        <div className="py-4" data-testid="update-section">
          <UpdateControls />
        </div>
      </SettingsRows>
    </SettingsPane>
  );
}

/** 登录时启动 Lockra: the system's own login entry (Windows' Run value, a macOS LaunchAgent, an XDG
 *  autostart entry), read from the shell as the pane opens, so what the user turned off in the
 *  system's own list shows as off; no row where the build keeps none. Such a start stays in the
 *  tray while Lockra runs in the background (src-tauri/src/autostart.rs). */
function LaunchAtLoginRow() {
  const t = useT();
  const { backend } = useBackend();
  const { features } = useUiState();
  const [on, setOn] = useState<boolean | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    backend.launchAtLogin().then(
      (value) => live && setOn(value),
      () => live && setOn(null),
    );
    return () => {
      live = false;
    };
  }, [backend]);
  if (on === null) return null;
  const turn = async (next: boolean) => {
    setFailed(false);
    try {
      setOn(await backend.setLaunchAtLogin(next));
    } catch {
      setFailed(true);
    }
  };
  const label = t("settings.general.launchAtLogin");
  return (
    <StatusRow
      label={label}
      help={
        <>
          {t(
            features.passwords
              ? "settings.general.launchAtLoginHelp"
              : "settings.general.launchAtLoginHelpPlain",
          )}
          {failed && (
            <span className="mt-2 block text-danger" data-testid="launch-at-login-error">
              {t("settings.general.launchAtLoginFailed")}
            </span>
          )}
        </>
      }
      data-testid="launch-at-login">
      <Toggle checked={on} onChange={(next) => void turn(next)} ariaLabel={label} />
    </StatusRow>
  );
}


