// Password notebook palette: saved passwords, copy, navigation and lock.
import { itemAccount, itemName } from "@lockra/shared";
import {
  type CommandAction,
  type CommandItem,
  noteUserLock,
  useItems,
  useT,
} from "@lockra/ui";
import { useMemo } from "react";
import { useItemActions } from "../features/items/actions";
import { useDispatch } from "./dispatch";
import { useShell } from "./shell-state";


/** The palette's items; `onCopy` hears of each copy run from them, with whether it went to the
 *  clipboard. */
export function useCommands(onCopy?: (copied: Promise<boolean>) => void): CommandItem[] {
  const t = useT();
  const shell = useShell();
  const dispatch = useDispatch();
  const logins = useItems();
  const login = useItemActions();
  return useMemo(() => {
    const copy = (work: Promise<boolean>) => {
      if (onCopy) onCopy(work);
      else void work;
    };
    const pages = t("palette.group.pages");
    const actions = t("palette.group.actions");
    const items: CommandItem[] = [];
    {
      const group = t("palette.group.logins");
      for (const item of logins ?? []) {
        const account = itemAccount(item);
        const offered: CommandAction[] = [
          ...(item.has_password
            ? [
                {
                  id: "password",
                  label: t("palette.login.copyPassword"),
                  run: () => copy(login.copy(item, { type: "password" })),
                },
              ]
            : []),
          ...(account === ""
            ? []
            : [
                {
                  id: "username",
                  label: t("palette.login.copyUsername"),
                  run: () =>
                    copy(
                      login.copy(item, { type: account === item.username ? "username" : "email" }),
                    ),
                },
              ]),
          ...(item.has_password
            ? [
                {
                  id: "reveal",
                  label: t("palette.login.reveal"),
                  run: () => shell.open({ type: "item_reveal", id: item.id }),
                },
              ]
            : []),
        ];
        const name = itemName(item);
        items.push({
          id: `login:${item.id}`,
          group,
          label: account !== "" && account !== name ? `${name} · ${account}` : name,
          icon: "lock",
          actions: offered,
          // Nothing to copy: Enter shows the login on its page.
          run:
            offered[0]?.run ??
            (() => {
              shell.navigate("passwords");
              shell.selectItem(item.id);
            }),
        });
      }
    }
    items.push({ id: "page:passwords", group: pages, label: t("shell.nav.passwords"), icon: "lock", run: () => shell.navigate("passwords") });
    items.push(
      {
        id: "add-password",
        group: actions,
        label: t("item.newTitle"),
        icon: "plus",
        keys: "Ctrl N",
        run: () => shell.open({ type: "item_new" }),
      },
      {
        id: "lock",
        group: actions,
        label: t("shell.nav.lock"),
        icon: "lock",
        keys: "Ctrl L",
        run: () => {
          noteUserLock();
          void dispatch({ command: "vault_lock" });
        },
      },
      {
        id: "settings",
        group: actions,
        label: t("shell.nav.settings"),
        icon: "settings",
        keys: "Ctrl ,",
        run: () => shell.open({ type: "settings", section: "general" }),
      },
    );
    if (import.meta.env.DEV) {
      items.push({
        id: "showcase",
        group: actions,
        label: t("palette.showcase"),
        icon: "grid",
        run: () => {
          history.replaceState(null, "", "#showcase");
          location.reload();
        },
      });
    }
    return items;
  }, [t, logins, login, shell, dispatch, onCopy]);
}
