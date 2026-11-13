// Passwords, a new password, and settings above the phone's gesture bar.
import { Icon, type IconName, useT } from "@lockra/ui";

export interface DockProps {
  page: "logins";
  onLogins: () => void;
  /** Add a password. */
  onRaised: () => void;
  onSettings: () => void;
}

export function Dock({ page, onLogins, onRaised, onSettings }: DockProps) {
  const t = useT();
  const item = (
    name: "logins" | "settings",
    icon: IconName,
    label: string,
    onClick: () => void,
  ) => (
    <button
      type="button"
      aria-current={name === page ? "page" : undefined}
      onClick={onClick}
      className={`flex w-[70px] flex-col items-center gap-0.5 text-[10.5px] font-medium ${name === page ? "text-accent-text" : "text-fg-muted"}`}
      data-testid={`dock-${name}`}>
      <Icon name={icon} size={20} />
      {label}
    </button>
  );
  const raised = t("mobile.dock.newLogin");
  return (
    <nav
      aria-label={t("mobile.dock.label")}
      data-dock=""
      data-testid="codes-dock"
      className="fixed inset-x-[21px] bottom-[calc(env(safe-area-inset-bottom)+0.75rem)] z-30 flex h-18 items-center justify-around rounded-pill bg-overlay shadow-win hairline overlay-frost">
      <button
        type="button"
        aria-label={raised}
        title={raised}
        onClick={onRaised}
        className="inline-flex size-16 items-center justify-center rounded-full bg-primary text-primary-fg shadow-primary active:opacity-90"
        data-testid="dock-new-login">
        <Icon name="plus" size={24} />
      </button>
      {item("logins", "lock", t("mobile.dock.passwords"), onLogins)}
      {item("settings", "settings", t("mobile.dock.settings"), onSettings)}
    </nav>
  );
}
