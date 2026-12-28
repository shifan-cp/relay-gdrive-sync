# Relay

Send files between phones, computers and Google Drive, or keep two folders in sync. Relay runs in a browser and uses your Google Drive for storage. There is no Relay subscription. Google storage quotas and hosting limits still apply.

[Open Relay](https://relay-gdrive-sync.olog2n.workers.dev/) | [Set up your own copy](#set-up-your-own-relay) | [Recording walkthrough](https://github.com/shifan-cp/relay-gdrive-sync/blob/main/rehearsal/README.md)

## First transfer

1. Open the same Relay site on both devices and sign in with the same primary Google account. Deployments in Google OAuth testing mode require an invited account.
2. In **Profile**, give each device a distinct name. On the receiving device, choose **Add shared folder** and approve an empty folder. **Check access** tests Drive reads. Send a sample file to verify writes.
3. On the sender, open **Send**, refresh the device list and choose the receiving device and folder. Select a private Drive folder for temporary copies, add a small file and tap **Send**.
4. Keep the sender open until **Activity** shows the upload is complete. Open Relay on the receiver and verify the saved file. Relay removes the temporary copy after confirmed delivery.

## Choose a workflow

| Task | Where to start | What stays in Drive |
| --- | --- | --- |
| Send a one-time copy to another device | Send | Temporary files until delivery or cancellation |
| Upload files directly to Drive | Send, then select Google Drive as the destination | Uploaded files |
| Download individual files | Send, then select Google Drive as the source | Original files |
| Sync folders repeatedly | Home → Create folder pair | Synced copies between runs |

**Home** shows completed syncs for the last seven days on this browser, the last sync and the next scheduled preview. **Activity** shows transfer progress and recent history. One-time transfers support up to 1 GiB per file. Folder sync supports up to 64 MiB per file.

## Temporary device transfers

### Profile and temporary storage

In Profile, enter your display name and a unique device name. Your email comes from Google. The display name is local to this browser and Google account. Choose storage for each send on the Send screen. Only the registered device name appears on other devices. Direct uploads and saved sync connections use separate destination settings.

### Transfer Drive accounts

Use your primary account or **Sign in to another Drive**. Google opens in a separate tab and can offer existing accounts or a new login. Return to Relay and use **Check sign-in** if necessary. One additional Drive can be connected per browser session. A new connection replaces it, so finish pending work before changing accounts. Disconnecting ends that extra session on this browser.

For automatic device transfers keep the same primary Relay account on both devices. If using an extra Drive, connect the same extra account on both devices under Send. The receiver can then find the temporary files. Registrations and receipts stay with the primary account. For a folder already shared with the primary account, use Shared with me without a second sign-in. Saved sync connections continue using the primary account.

### Choosing a Google Drive folder

Open the Drive picker and choose **My Drive**, **Shared with me** or **Starred**. Open a folder, or choose **New folder**, enter a name and click **Create and open**. Confirm with **Use this folder**. Creating a folder takes effect immediately, even if you cancel the selection afterward.

For a folder owned by another Google account, have the owner share the folder with your signed-in account as an Editor. You can upload there without signing the owner into Relay. Shared folders may expose their contents to other collaborators. **Shared with me** is a list, so open a real folder inside it before creating a subfolder. Device pairing and automatic receipts still require the same signed-in account on both devices.

### Mobile folder access

On phones without a writable system folder picker, Relay opens its own browser storage. In **Profile**, choose **Open Relay folders**, create a folder and import copies of files or folders. Use a folder inside Relay for receiving or for a connection. Download important files from this view before clearing site data. Imports skip existing names. Changes in Relay do not change the original phone folder. If the native picker fails, turn on **Use Relay folders instead of the system picker** in Profile.

For sending, try the folder input first. If the browser only accepts individual files, select multiple files under **Files** and use **Phone won’t select a folder?** to group those copies. This cannot recover subfolders that the phone picker omitted.

### Drive location

Choose a private parent outside any mirror. A parent shared with others may expose temporary copies to them. Google Drive folders used for permanent uploads or saved connections are separate from the one-time transfer location. Only the empty Relay-created temporary subfolder goes to Trash after all files have receipts. Do not change the temporary folder or its contents during delivery.

In **Send**, choose **From** and **To**. Use Google Drive as a source for individual downloads or as a destination for permanent uploads. For every send, choose a Transfer Drive and explicitly select or create a folder. For a device destination, Relay creates a temporary subfolder there. For a Drive destination, the uploaded copies stay in the chosen folder. Each queued batch keeps its own account and folder. Press **Send** once per folder. Minimize Uploads and Downloads independently without stopping work. On phones, tablets and computers, choose any folder the browser allows. Each transfer can use a different source and destination. Relay runs two uploads and two incoming batches at a time. Files in each batch run in order. Each file can be up to 1 GiB. Regular mirror jobs retain the 64 MiB limit.

- **Queued** means local to this tab. Pause, resume, retry or cancel a batch here. Closing or reloading loses unfinished local selections. Keep this tab open and the device awake until all batches show **Uploaded**.
- **Uploaded** means the files reached Drive. The sender can go offline. Use **Cancel waiting files** to remove remaining temporary copies. A file already being downloaded can still arrive. Cancel never deletes a delivered copy or a source file.
- **Delivered** means the receiver verified the saved file. **Keep both** gives a conflicting incoming file a separate name. Pausing reception affects this tab only.

Transient upload failures retry up to five times. Larger uploads resume from the last range acknowledged by Drive when possible. Downloads retry during checks and can reuse completed chunks in the same tab. Relay uses 8 MiB chunks and incremental SHA-256 from the included MIT-licensed @noble/hashes 1.8.0 bundle. Available browser storage and memory can limit large transfers.

Last seen is the receiver's most recent visible check-in. After three minutes without one, Relay shows **Likely offline**. A sleeping browser, background tab or network delay can also cause this status.

Relay checks saved jobs and receiving folders on this device for overlap. Use separate folders, including their subfolders, so a mirror cannot delete incoming files. If an existing job overlaps, edit its local folder before running it.

When only one other device is registered, Relay selects it automatically. Choose a saved folder or select **+ New folder** at any level and enter only its name. Relay creates it when the receiver saves the file. This choice clears after sending and does not change any sync job.

Sign in again on both devices with the same Google account and OAuth app to grant the app data scope. On each receiver open Profile, name the device and choose Add shared folder. Repeat for each location. Use optional labels to identify approved folders. Chrome does not expose the full filesystem or automatically enumerate drives. Keep receiving folders separate from mirrors.

Relay saves the shared folder labels, subfolder names and update time in the same Google account's hidden Drive app storage. The folder list excludes files and local handles. It refreshes after adding folders, successful sync batches and incoming transfers. Use Update list after local changes. If a folder loses permission, reconnect it with Add shared folder.

On the sender choose Refresh, select a device and browse its last published folders even if it is offline. Pick a shared folder and then any subfolders. Missing subfolders are recreated when the file arrives. An unavailable shared folder leaves the transfer queued. The selected device must have published its list at least once. For a device that has never connected, New or offline device lets you queue files to a unique name. That receiver must choose the pending name and approve its first folder. No folder list is available until then.

The receiving browser checks on startup, reconnect, foreground and every minute while visible. Open Relay again if Chrome suspended or closed it. Reconnect the inbox if folder permission expires. A conflicting file blocks only that file. Move it and check again. If a write was interrupted and left an empty file, move it before retrying.

Each device upload uses a visible temporary Drive folder and counts toward quota. Relay checks the saved file against the SHA-256 digest, creates a receipt and removes the temporary payload. After receipts for every file arrive, Relay moves the empty temporary folder to Trash. It leaves the parent and unrelated contents alone. Incomplete batches may leave an empty folder. Originals remain. Device registrations and small receipts containing filenames remain in app data. Undelivered uploads remain until received or cancelled. Clearing browser storage removes this device's identity and can strand its pending transfers. Use saved connections for ongoing mirrors.

## Folder pairs

1. Open **Profile** on each phone or PC and save a unique name. Use the same Google account and Relay deployment. Sharing a receiving folder is optional for connections.
2. Choose **Home → Create folder pair**. Set the direction, leave deletions off for the first test, then select a left folder. **Browse device storage** uses a folder you authorize. **Browse Relay folders** uses copies stored in this browser. Export important copies before clearing site data.
3. Choose the right account and folder. For Google Drive, select or create a subfolder. For another device, select a private Drive parent for the persistent sync folder. Choose a schedule, review the pair and save. On the other device, open **Pairs**, refresh and choose **Connect local folder**.
4. Preview and apply on the sending device first, then preview and apply on the receiving device. For both ways, sync each in turn and run the first again to pick up changes from the second. Avoid concurrent edits or running the same pair simultaneously. These are manual syncs.
5. Change direction or **Sync deletions** on a saved card at any time. The current preview and transfer keep their settings. The next run reads the new settings. After changing one-way settings, sync the source first. Disconnecting removes only the local binding. The Drive folder and other device remain.

**Schedules** open a preview every 15 minutes, hourly, every 12 hours or every 24 hours. Relay must be open, visible and online. You approve changes before they are applied. Choose **Manually** to disable scheduled previews. **Sync all** previews all saved pairs together.

New connections default to keeping extra files. Existing jobs retain their previous deletion behavior. One-way sync can replace changed destination files. With deletions enabled, destination-only files are removed even on the first run. Local deletions are permanent. Drive deletions go to Trash.

Both ways merges on first use. With deletions off, a missing copy is restored. With deletions on, removing one copy removes its unchanged counterpart after a successful sync. Conflicting edits stop the batch. Back up both versions and resolve conflicts before retrying.

Select multiple connections to preview together. Two independent connections can run at once. Overlapping folders are blocked in a batch. Keep the app open, start with disposable files and preview again after an interruption. Sync compares contents recursively and skips empty folders, permissions and timestamps. Sync files are limited to 64 MiB. Google-native documents, shortcuts and duplicate names stop scanning.

## Set up your own Relay

Install Node.js 24 or newer, clone the repository and open a terminal in its folder. Run this command.

```sh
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
- **dist/** is generated by the build. Only approved web files and this guide are published as static assets.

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
