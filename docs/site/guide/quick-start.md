# Quick start

Save a password record, copy an individual field, and sync it between Windows and Android with WebDAV.

## Create the vault

Choose a master password of at least eight characters and enter it twice. Keep it somewhere safe: it cannot be recovered. Unlock the vault with this password when you return.

## Add a password record

The app opens on **Passwords**. Add a record with these six fields:

- Platform: the service name.
- Account: an account identifier, separate from the user name.
- User name.
- Password.
- Email.
- Other: additional notes.

Save the record. Search by platform, account or user name, select a record, then copy its user name, password or email with the corresponding button. Passwords are hidden until revealed. When editing an existing record, leaving its password unchanged preserves the saved secret.

## Sync with WebDAV

Open **Settings › Sync** and configure your WebDAV storage. Create a sync space on the first device, then join that space on the other device using the existing space credentials. Use the same WebDAV location on both devices; creating two independent spaces does not connect them.

Sync after making a change, then sync on the other device to receive it. A connection error does not replace the locally saved record: restore the connection and retry. Local encryption remains enabled.

## Lock when you leave

Use **Lock** to lock the vault immediately. Adjust the idle lock time in settings. The master password opens it again.

## Personal edition scope

The personal interface focuses on password records and WebDAV. Authenticator codes, QR migration, browser integration, password generation, import, export and backup tools are not offered in its navigation. Existing vault data is kept in its original format.

## Run the Windows Electron app from source

From the repository root, build the Rust host and Electron app:

```bash
cargo build -p lockra-desktop --bin lockra-host --features host
corepack pnpm --filter @lockra/desktop electron:build
env -u ELECTRON_RUN_AS_NODE apps/desktop/node_modules/electron/dist/electron.exe apps/desktop
```

These commands use Bash. `ELECTRON_RUN_AS_NODE` must be unset so Electron starts the desktop window. For an isolated trial, set `LOCKRA_DATA_DIR` and `LOCKRA_CONFIG_DIR` to separate test directories before starting; use the same directories after restarting to reopen the test vault. Do not point a trial at your normal vault.
