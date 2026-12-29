# Relay

**One-way file transfers between phones, computers and Google Drive.** Built by [Shifan Cp](https://github.com/shifan-cp).

[Open Relay](https://relay-gdrive-sync.olog2n.workers.dev/) · [Set up your own copy](#set-up-your-own-relay) · [Practice with sample files](https://github.com/shifan-cp/relay-gdrive-sync/tree/main/rehearsal)

Relay runs in your browser. You can send a folder from a laptop today and save it on a phone later. Google Drive holds the copies while the receiver is offline and keeps them after delivery. Each file can be up to **15 GiB**, subject to available Drive space, device storage and browser support.

## Send your first file

1. Open the same Relay site on both devices. Sign in with the **same primary Google account**. If the Google app is in testing, use an invited account.
2. In **Profile**, save a distinct name for each device, such as Laptop and Phone. **Check access** tests Drive reads. Use a small sample file to test writing.
3. On the laptop, open **Send**. Choose **This device** as the sender, then **Phone** as the receiver. Use **Refresh** if needed.
4. Choose a transfer Drive account and a private folder. Select a file or folder, then press **Send**. Keep the tab open and the device awake until **Activity** shows **Uploaded**.
5. Open Relay on the phone. In **Incoming transfer**, select **Choose download folder** or use **Download through Google Drive**. Choose **Later** to return through **Activity → Downloads**.

| Laptop · Choose the route | Phone · Choose where to save |
| --- | --- |
| <img src="./relay-send.png" width="320" alt="Send screen with Laptop as sender, Phone as receiver and a private Drive transfer folder selected"> | <img src="./relay-receive.png" width="320" alt="Incoming transfer with the device folder picker and Google Drive links for two files"> |

*Relay screens shown with sample data. Available save options depend on your browser.*

## Choose a route

| Task | Sender → receiver | Where the files go |
| --- | --- | --- |
| Send to another device | This device → registered device | A transfer folder in Drive, then the receiver's chosen location |
| Upload to Drive | This device → Google Drive | The selected Drive account and destination folder |
| Download from Drive | Google Drive → this device | The local folder you choose or the browser's download location |
| Copy folder updates repeatedly | **Home → Create folder pair** | The chosen receiving folder after preview and approval |

**An offline receiver can collect files later.** For a device that has never signed in, choose **New or offline device** and enter a unique name. On the new device, open **Profile**, select the pending name and save it. Relay checks for files on startup, reconnect, return to the tab and every minute while visible. Keep Relay open to receive the prompt.

### Where downloads go

- **Device folder picker** — Select an existing folder and grant write access. Relay preserves nested paths and verifies the saved file before recording delivery. If a different file has the same name, choose **Keep both** to save a separate copy.
- **Google Drive links** — Open each link with the account holding the files. The browser or Drive app controls the save location. On a phone, use **Download** or **Save to Files** where available. Select **I saved all files** only after checking each download. Relay records this as manual confirmation.
- **Earlier browser copies** — If **Profile → Export earlier browser copies** appears, use it before clearing site data. New transfers do not use browser folders as a download destination.

### Drive accounts and storage

Use **Sign in to another Drive** to connect one additional account. Return to Relay and use **Check sign-in** if needed. For a device transfer through that account, connect it on both devices. Registrations and receipts remain in the primary account. Saved folder pairs also use the primary account.

The Drive picker supports **My Drive**, **Shared with me** and **Starred**. Open a folder with write access and choose **Use this folder**. Creating a folder takes effect immediately. Anyone with access to the selected parent may see transfer copies.

**Uploaded** means Drive has the file. **Delivered** means Relay verified the receiver's copy. If someone removes a Drive copy before delivery, that file can disappear from the waiting list. Restore it and its transfer folder from Drive Trash, or resend it. Removing a Drive copy leaves files already saved on a device intact.

### Large files and interruptions

Relay processes large files in 8 MiB chunks and checks SHA-256 incrementally. Uploads can resume from the last byte Drive acknowledged while the tab retains the session. Transient failures retry up to five times. A paused download restarts from the beginning. Reloading loses unfinished upload selections. Leave enough free space for the file and any replacement copy.

The 15 GiB boundary has automated range tests. A full 15 GiB transfer over a live Drive connection has not been verified.

## Folder pairs

1. Open **Home → Create folder pair**. Choose the sender, then the receiver. Select an existing local folder in a browser that supports system folder access.
2. Choose a Drive folder. For two devices, choose a private Drive parent for the shared transfer folder. Save the pair, then open **Pairs → Refresh → Connect local folder** on the other device.
3. Preview the changes and review every replacement. Apply on the sending device first, then on the receiver. After reversing direction, run the new sender first.

**Extra files stay in place.** A pair can replace changed files at matching paths. Deletions never propagate. Older two-way pairs need a one-way direction before they can run. Disconnecting a pair leaves its Drive folder intact.

Preview manually, every 15 minutes, hourly, every 12 hours or daily. Scheduled previews require an open, visible, online tab and still need approval. **Sync all** previews saved pairs together. Relay can run two independent pairs concurrently and blocks overlapping folders in a batch. Empty directories, permissions and timestamps are skipped. Google-native documents, shortcuts and duplicate names stop the scan.

## Privacy and sign-in

Files travel between your browser and Google Drive. The Cloudflare Worker handles Google sign-in and session renewal. Relay uses Drive app data for device registrations and receipts, and local browser storage for settings, folder handles and history. Clearing site data can disconnect your device from pending transfers.

Read the [privacy policy](https://relay-gdrive-sync.olog2n.workers.dev/privacy) and [terms](https://relay-gdrive-sync.olog2n.workers.dev/terms) before using Relay. You can revoke access in [Google Account connections](https://myaccount.google.com/connections).

## Set up your own Relay

Install Node.js 24 or newer. From a terminal, clone the repository and start the guided setup.

```sh
git clone https://github.com/shifan-cp/relay-gdrive-sync.git
cd relay-gdrive-sync
npm run setup
```

1. Choose **Cloudflare** to publish a copy or **this computer only** for development. For Cloudflare, check the Worker name in `wrangler.jsonc` first. Change it if another app already uses that name. Confirm the name and sign in to your own Cloudflare account. Setup deploys Relay and prints the Google redirect URI.
2. In your own Google Cloud project, [enable Drive](https://console.cloud.google.com/apis/library/drive.googleapis.com). Configure Branding and support email. Under [Audience](https://console.cloud.google.com/auth/audience), choose External and Testing and add your Google account as a test user. Under Data Access add `https://www.googleapis.com/auth/drive` and `https://www.googleapis.com/auth/drive.appdata`.
3. [Create a Web application client](https://console.cloud.google.com/auth/clients). Paste the exact redirect URI printed by setup. Download the JSON outside the repo and enter its file path when prompted. Never paste its contents into chat or Git.
4. Open the printed site URL. For local setup, run `npm run dev` and open `http://localhost:8787`. Check sign-in, folder browsing, reload and sign-out.

### How secrets work

Setup generates a random session key per new installation. Hosted credentials go to Cloudflare Worker Secrets. Local credentials go to the ignored plaintext file `.dev.vars`. Keep it out of shared archives. The example file only lists the variable names.

Setup preserves existing session keys. Repeating hosted setup redeploys the Worker and replaces Google credentials if you supply a JSON path. Local setup leaves an existing file untouched. To change local credentials, edit only the two Google values in that file. Changing a session key signs users out.

### Existing deployments and updates

To configure an already deployed Worker without redeploying the app, use the same Cloudflare account and Worker name and run `node scripts/setup-google.mjs https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev "path/to/client.json"`. Verify the Worker name and URL before running. Use `npm test` to check changes, `npm run build` to build static assets and `npm run deploy` to test, build and publish updates.

Review the privacy and terms pages before inviting others. For public access, follow Google's restricted-scope verification process. Publishing the repository does not publish the Google consent screen.

## Project layout

- **web/** contains the browser app, service worker, icons and public pages.
- **server/** contains the Cloudflare Worker for Google sign-in and sessions.
- **scripts/** contains setup, the production build and the local Python server.
- **tests/** contains Node tests. **ui-tests/** has its own locked dependencies for browser simulations.
- **rehearsal/** contains sample files and the recording walkthrough.
- **dist/** is generated by the build. Only approved web files, the screenshots and this guide are published as static assets.

Keep local secrets in the ignored root `.dev.vars` file.

## Development checks

Run these commands from the repository root with Node.js 24 or newer.

```sh
npm ci --prefix ui-tests --ignore-scripts
npm test
npm run test:ui
npm run build
```

The UI tests simulate browser storage and Google responses. Verify a real transfer with disposable files before inviting users. Use `npm run dev` for local Worker development after setup. On Windows, `Start.cmd` starts the separate Python static server.

## Production

For automatic deployment on pushes to main, configure CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in GitHub Actions repository secrets. Use a Workers Scripts Edit token scoped to the deployment account. Until configured, the workflow tests and builds only. For manual deployments run `npm run deploy`.
