# Quick start

Save a password record, copy an individual field, and sync it between Windows and Android with a manual sync file.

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

## Sync with a manual file

Open **Settings › Sync**, open **Advanced**, choose **Start syncing** and pick **File (manual)**: no dialog asks for a file, and the space stays in the app's own folder. Choose **Export sync file…** to save a copy, then on the other device choose **Import sync file…** at the top of **Settings › Sync** and pick that copy; a device that already has a vault can also join under **Advanced › Join an existing sync**. Creating two independent spaces does not connect them.

Export after making a change, then import on the other device to receive it. A failed import does not replace the locally saved record: fix the file and retry. Local encryption remains enabled.

## Lock when you leave

Use **Lock** to lock the vault immediately. Adjust the idle lock time in settings. The master password opens it again.

## Personal edition scope

The personal interface focuses on password records and a manual sync file. Authenticator codes, QR migration, browser integration, password generation, import, export and backup tools are not offered in its navigation. Existing vault data is kept in its original format.

## Run the Windows Electron app from source

From the repository root, build the Rust host and Electron app:

```bash
cargo build -p lockra-desktop --bin lockra-host --features host
corepack pnpm --filter @lockra/desktop electron:build
env -u ELECTRON_RUN_AS_NODE apps/desktop/node_modules/electron/dist/electron.exe apps/desktop
```

These commands use Bash. `ELECTRON_RUN_AS_NODE` must be unset so Electron starts the desktop window. For an isolated trial, set `LOCKRA_DATA_DIR` and `LOCKRA_CONFIG_DIR` to separate test directories before starting; use the same directories after restarting to reopen the test vault. Do not point a trial at your normal vault.
