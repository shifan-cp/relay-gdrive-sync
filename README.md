<p align="center"><img src="web/192.png" width="76" alt=""></p>
<h1 align="center">Relay</h1>
<p align="center"><strong>Send a folder from your laptop. Pick it up on your phone later.</strong></p>
<p align="center">
  <a href="https://relay-gdrive-sync.olog2n.workers.dev/">Open Relay</a> ·
  <a href="#first-transfer">Quick start</a> ·
  <a href="#downloads-and-releases">Downloads &amp; releases</a> ·
  <a href="#set-up-your-own-relay">Self-host</a>
</p>

Relay uses your Google Drive to carry files between devices. Once the upload finishes, you can shut down your laptop and collect the files on your phone whenever you're ready. Personal copies stay in Drive. Relay temporary copies remain for 72 hours after upload, including after a successful download.

| Send once | Repeat a transfer | Check delivery |
| --- | --- | --- |
| Send up to **100 GiB at a time** to a device or Drive. | Save a folder pair and preview changes before copying. | See which files are waiting and which Relay has verified. |

**Try it with [two sample files](./docs/walkthrough/).** Send the packing list and weekend plan together, then check **Activity** on your phone for both files.

## Large transfers in 0.5.0

Update both devices before sending files over 15 GiB. Each **Send** on the web or Android accepts up to **100 GiB combined** (107,374,182,400 bytes). For example, send 60 GiB and 40 GiB together, or split 60 GiB and 50 GiB into separate sends. With **Sync changes only**, only changed files count toward the batch. Folder-pair copying has a separate 100 GiB per-file limit. Personal Drive sends use the selected account's available space. Temporary storage allows **100 GiB total per account**, including earlier transfers still within the 72-hour window.

Relay checks available Drive space before large sends when Google reports a quota. Other uploads can still use that space. Keep the browser tab or Android service running so Relay can retry interrupted chunks. Closing the app can require starting over.

## Downloads and releases

| Platform | Availability | How to get it |
| --- | --- | --- |
| Web | Available for invited accounts | [Open Relay](https://relay-gdrive-sync.olog2n.workers.dev/) or [host your own copy](#set-up-your-own-relay) |
| Android 8.0+ | Early access | [Download Relay 0.5.0 APK](https://github.com/shifan-cp/relay-gdrive-sync/releases/download/v0.5.0/Relay-0.5.0.apk) |
| Windows with Microsoft Edge | Early access | [Download Relay Setup](https://github.com/shifan-cp/relay-gdrive-sync/releases/download/v0.5.0/Relay-Setup-0.5.0.exe) |

**Profile** · Open Profile on PC or Profile &amp; sessions on Android. Refresh to see active sign-ins for the same primary account. Removing a session blocks future Relay renewals and temporary transfers. Previously issued Google access tokens can remain valid until expiry. Sign in again on that device to start a new session. A registered transfer destination and a login session are separate.

**File metadata** · New transfers keep original filenames and verify content hashes, preserving embedded metadata such as EXIF. Relay sends the source modification time when available. The 72-hour timer uses upload creation time. If the receiving filesystem assigns its own date, use **Activity → Downloads → Export file metadata**, then **Restore file dates** in Windows setup. Select that export and the original download folder. Relay restores only matching paths, sizes and SHA-256 checksums. Android asks the selected document provider to apply dates. Some providers ignore this request. Conflicting names receive a suffix when keeping both copies.

**Folders and speed** · If a folder loses write permission, select **Choose another folder** in the inbox. Use a private writable directory such as Documents/Relay. Change the automatic download folder separately to use that location for future transfers. Activity shows measured upload and download rates as chunks finish.

**PC → Android** · Sign in on Android and refresh the inbox to register the phone. In **Send** on PC, choose the matching Android ID and storage option, then **Send a whole folder** or select files and send. Tap **Receive from PC** on the phone and choose a parent folder for all waiting transfers. Use a private folder.

**Sync changes only** · Select one folder on either device, choose its peer, enable this option and send. Receive into the parent folder on the other device. Repeat in either direction to send versions that have not been exchanged in sync mode. Relay compares paths and content hashes against the private transfer history. Conflicts create separate files. Deletions stay local. To restore previously sent files, send without this option. Empty directories are omitted. Android folder sends require nonempty files with known sizes.

**Windows** · The unsigned per-user installer installs a launcher and an Edge app shortcut. The launcher restores its own window to at least 480 × 560 where the screen allows. Choose launch at sign-in during setup, then **Automatic downloads** in Relay and grant persistent folder access. Keep the app open. If access expires, sign in again or choose the folder again. Rerun setup to remove the shortcuts. Run windows/build.ps1 to compile the setup and launcher with the multi-size Relay icon.

**Android → PC** · In Chrome or Edge on PC, sign in and save a device name in **Profile**. In the [Android app](./android/README.md), sign in with the same primary account, select that PC, choose a file and tap **Send to device**. After the upload finishes, open Relay in the same PC browser profile and choose a download folder. The PC can be offline while the phone sends.

**Using another email for storage?** Sign in to Relay with the same primary account on both devices. Connect the storage account on the sender only. Confirming a device send grants your primary account reader access to the uploaded files. Relay checks that access before notifying the receiver. If Drive blocks sharing, Android can upload a second copy to primary storage when you explicitly allow it.

**Missing an earlier transfer?** For older browser sends, connect the original storage Drive on the sender and open **Activity → Enable primary account download**. For a restricted Android 0.2.0 transfer, share the original file with your primary email in Drive and check again on PC. For ordinary copies without a receiver, share the file and use **Home → Missing a file from another Drive? → Browse primary Drive → Shared with me**.

**Web** · Device-to-device transfers and folder pairs open in the browser. Keep the sending device awake and the tab open until **Activity** shows **Uploaded**.

Check [GitHub Releases](https://github.com/shifan-cp/relay-gdrive-sync/releases) for future version notes and downloads. The repository and APK downloads are public. Access to the hosted Google sign-in test is separate.

Built by [Shifan Cp](https://github.com/shifan-cp) · [Development guide](#development)

## Private transfer inbox

Each device send has a unique ID. Add an optional description of up to 240 characters, such as “Photos for the school album”. Files sent together share one ID. Relay stores the ID, description and delivery records in the primary account’s private Drive app data. No Gmail access is required.

Open **Home → Transfer inbox** on the receiving computer to see waiting transfers and review them in any order. Select **Review transfer → Choose download folder**. The sender can check IDs in **Activity** or **Refresh receivers & inbox** on Android. Direct Drive copies and folder pairs do not create inbox entries.

## First transfer

1. Open the same Relay site on both devices and sign in with the **same primary Google account**. The hosted test release requires an invited account.
2. In **Profile**, give each device a different name, such as Laptop and Phone. Save both profiles. **Check access** tests reads. Use a small sample file to test the full transfer.
3. On Laptop, open **Send**. Select **This device**, then **Phone**. Choose **Refresh** if the receiver is missing.

| Name each device | Select files and check the send limit |
| --- | --- |
| <img src="./docs/screenshots/profile.png" width="285" alt="Profile showing the device name Laptop and Save profile button"> | <img src="./docs/screenshots/send.png" width="285" alt="Send screen with two files selected and the 100 GiB total limit per send"> |

4. Select a transfer account and **Choose Drive folder**. Open a private folder and press **Use this folder**. Anyone with access to the parent folder may see the copies.
5. Add files or a folder, up to **100 GiB total**, and press **Send**. Keep the laptop awake and the tab open until **Activity** shows **Uploaded**.
6. Open Relay on Phone. Select **Choose download folder** to save into an existing device folder. To wait, select **Later** and return to **Activity → Downloads → Download files**.

| Choose where Drive holds the copies | Save on the receiving device |
| --- | --- |
| <img src="./docs/screenshots/drive.png" width="285" alt="My Drive folder picker showing Relay transfers and Use this folder"> | <img src="./docs/screenshots/receive.png" width="285" alt="Incoming transfer with a native folder button and individual Drive links"> |

*Screenshots use sample account and transfer data. Available save options depend on your browser.*

### If the receiver is offline

Relay checks for incoming files on startup, on reconnect, when you return to the tab and every minute while visible. Open **Activity → Refresh** to check immediately. The prompt appears inside Relay.

For a device that has never connected, select **New or offline device** and enter a unique name. On the receiver, select the pending name in **Profile** and save it.

### If the device cannot open a folder picker

Expand **Download through Google Drive**. Open each incoming link with the primary Relay account. Your browser or Drive app controls the save location. On mobile, use **Download** or **Save to Files** where available. Check every saved file before selecting **I saved all files**.

New downloads go to device storage or through Drive. If **Profile → Export earlier browser copies** appears, export those older files before clearing site data.

## Track a transfer

| Status | What it means |
| --- | --- |
| Queued | The upload is waiting in this tab. Keep it open. |
| Uploaded | Drive has the file. The sender can go offline. |
| Waiting | The receiver still needs to collect the file. |
| Delivered | Relay verified the saved file against its SHA-256 digest. |
| Confirmed by receiver | The receiver manually confirmed downloads through Drive links. |

If someone removes a Drive copy before delivery, it can disappear from the waiting list. Restore it and its transfer folder from Drive Trash, or resend it. Files already saved on the receiving device stay in place.

## Choose a workflow

| Goal | Route |
| --- | --- |
| Send a one-time copy | **Send → This device → receiving device** |
| Upload directly to Drive | **Send → This device → Google Drive** |
| Download selected files | **Send → Google Drive → This device** |
| Preview a whole folder once | **Pairs → Create folder pair → Preview once** for a device and Drive |
| Repeat a one-way copy | Save a folder pair and review each preview before applying it |

### Folder pairs

1. Open **Home → Create folder pair**. Choose the sender and receiver, then select an existing device folder. Folder pairs require system folder access.
2. Choose a Drive folder. For two devices, choose a private Drive parent, save the pair, and open **Pairs → Refresh → Connect local folder** on the second device.
3. Select a preview schedule and review the route. Apply the preview on the sender first, then on the receiver. If you reverse direction, run the new sender first.

| Review completed transfers | Check a folder pair before saving |
| --- | --- |
| <img src="./docs/screenshots/activity.png" width="285" alt="Activity showing two delivered files in delivery history"> | <img src="./docs/screenshots/review.png" width="285" alt="Pair review showing local Project notes, Drive Notes backup and hourly previews"> |

**One-way copies keep destination-only files.** A folder pair can replace changed files at matching paths after approval. One-time device deliveries offer **Keep both** for a conflicting filename. Deletions never propagate. Older two-way pairs need a direction before they can run.

Previews can run manually, every 15 minutes, hourly, every 12 hours or daily. Scheduled previews require an open, visible and online tab. **Sync all** previews saved pairs together. Two independent pairs can run concurrently. Overlapping folders, duplicate names, shortcuts and Google-native documents can block a scan. Empty folders, timestamps and permissions are skipped.

### Accounts and large files

- **Another Drive account in the web app.** In Send, use **Sign in to another Drive**. Return and select **Check sign-in** if needed. Only the sender connects the extra account. Registrations, receipts and saved pairs use the primary account.
- **Shared folders.** The picker supports **My Drive**, **Shared with me** and **Starred**. Open a folder with write access for uploads. Creating a folder takes effect immediately.
- **Large files.** Web transfers use 8 MiB chunks and Android uses 4 MiB chunks. Both verify SHA-256 incrementally. Allow enough Drive quota and disk space for a replacement copy. Simulated transfers cover the 100 GiB range boundary. A live 100 GiB Drive transfer has not been verified.
- **Interruptions.** Transient failures retry up to five times. Uploads can resume from the last byte Drive acknowledged while the tab retains the session. Paused downloads restart from the beginning. Reloading loses unfinished upload selections.

## Data and access

Files travel between the browser and Google Drive. The Cloudflare Worker handles Google sign-in and session renewal. Relay uses Drive app data for device registrations and receipts. The browser keeps device settings, folder handles and sync history. Clearing site data can disconnect your device from pending transfers.

[Privacy policy](https://relay-gdrive-sync.olog2n.workers.dev/privacy) · [Terms of use](https://relay-gdrive-sync.olog2n.workers.dev/terms) · [Manage Google access](https://myaccount.google.com/connections)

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

### Optional storage account setup for the operator

Use a separate Google Web OAuth client with the Drive API enabled. Register the deployed Worker origin followed by `/auth/storage-callback`. Keep the downloaded JSON outside this checkout. From a trusted local machine, run the following with your own Worker address.

```sh
npm run setup:storage -- https://relay-gdrive-sync.YOUR-SUBDOMAIN.workers.dev
```

Open the loopback link printed in the terminal. The tool looks for one matching client in Downloads, or accepts an explicit JSON path after the origin. Choose the dedicated account. Review the email locally and confirm to save the storage client credentials and refresh token as separate Cloudflare secrets. The tool checks token renewal and requests only Google's drive.file scope. Setup expires after 20 minutes. This provisions credentials only. It does not enable public storage or change the Drive used for existing transfers.

Keep temporary uploads disabled until ready. The separate Worker setting `STORAGE_ENABLED=true` makes the option available to authenticated users after provisioning. Temporary data travels through the Worker, and the operator can read file contents. The dedicated Drive receives the original filename, MIME type and available last-modified date. Descriptions and relative paths stay in the primary inbox. A session-bound access check protects downloads. The service checks existing storage against 100 GiB per account before each upload. Concurrent uploads can exceed this threshold. New transfers have separate folders labeled with the transfer ID and UTC creation time. Downloads close after 72 hours per file. A scheduled Worker checks every five minutes and moves up to 40 expired Relay files per run to Drive trash. Backlogs or service failures may delay trashing. Empty transfer folders are left intact to avoid deleting unrelated contents. Personal Drive files remain untouched.

## Development

Run these commands from the repository root. For the UI tests, use Node.js 24.15.0 or later in the 24.x series, or Node.js 26 or newer.

```sh
npm ci --prefix ui-tests --ignore-scripts
npm test
npm run test:ui
npm run build
```

Use `npm run dev` for the local Worker on port 8787. On Windows, `Start.cmd` launches the Python static preview on port 8765. The preview serves public files and does not run the Worker.

| Location | Responsibility |
| --- | --- |
| `web/index.html`, `app.css`, `app.mjs` | Interface, account state and folder-pair workflow |
| `web/drive.mjs`, `folders.mjs`, `plan.mjs`, `jobs.mjs` | Drive requests, folder scans, change planning and overlap checks |
| `web/transfer.mjs`, `queue.mjs`, `staging.mjs`, `mobile.mjs` | Transfers, chunking, receipts and device downloads |
| `server/worker.mjs` | Google OAuth callbacks, sessions and static assets |
| `scripts/` | Guided setup, build and preview server. Both use `assets.json` to select public files. |
| `tests/`, `ui-tests/` | Node test suites and simulated browser workflows |
| `docs/` | Screenshots and a [walkthrough with disposable files](./docs/walkthrough/) |

The build generates `dist/`. Only listed web assets, the README and six screenshots are published. Keep credentials and test files outside that directory.

### Publish an update

Keep the downloaded Google OAuth JSON outside the checkout. Use `npm run setup` to store the Google credentials and session key as [Cloudflare Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/). Local development uses the ignored `.dev.vars` file. Keep signing keys and deployment tokens out of client apps.

### Project layout

| Directory | Purpose |
| --- | --- |
| `web/` | Browser UI, transfer queue and shared Worker limits in `limits.mjs` |
| `server/` | Cloudflare Worker, sessions and temporary storage |
| `android/` | Android client, JVM tests and signed builds in `android/out/` |
| `windows/` | Edge launcher and installer builds in `windows/out/` |
| `scripts/` | Setup, build and credential checks |
| `tests/`, `ui-tests/` | Transfer, server and browser regression tests |

Run `npm run release:web` to check tracked working files for common credential patterns and package only the public contents of `dist/` in `relay-web.tar.gz`. Inspect it with `tar -tzf relay-web.tar.gz` before attaching it to a release. The archive contains static files only and requires a configured Worker for sign-in. Review the tagged source separately because GitHub also offers source archives. If a credential was ever published, revoke or rotate it immediately.

Run `npm run deploy` to run the Node tests, build and publish to Cloudflare. Run `npm run test:ui` separately before manual releases.

GitHub Actions runs both suites and the build on pushes to `main` or manual dispatch. To enable deployment, configure the repository secrets `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Without both secrets, the workflow skips publication.
