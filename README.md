# Relay for Chrome on Android and PC

## Open the app

Open the deployed HTTPS URL in Chrome. Choose Add to Home screen or Install. A writable folder picker is required. For temporary access on Windows run Start.cmd with Python 3 and open http://localhost:8765.

## Connect your own Google account

1. In https://console.cloud.google.com/ create or choose a project. Enable Google Drive API in APIs & Services.
2. In Google Auth Platform configure Branding and Audience. For personal testing choose External / Testing and add your own Google email as a test user. Under Data Access add https://www.googleapis.com/auth/drive and https://www.googleapis.com/auth/drive.appdata. This restricted permission covers the entire Drive because the app browses existing folders. Public distribution may require Google verification.
3. Create a Web application OAuth client. Set the authorized JavaScript origin to your app origin and add the exact redirect URI shown under Set up Google sign-in (your origin plus /auth/callback).
4. Run node build.mjs and npx wrangler deploy. In the Cloudflare Worker settings add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET as encrypted secrets. Add SESSION_KEY as a random 32-byte value encoded in standard base64. Never commit any of these values. For temporary access only, enter the client ID in Relay.
5. Sign in on each device. The Worker stores the refresh token in an encrypted Secure HttpOnly cookie for up to 30 days. Access tokens stay in page memory. Testing grants can expire after seven days. Sign out clears the cookie on this device. To revoke access use your Google account. Sign-out leaves local folder history and file hashes in this browser.

## Temporary device transfers

Sign in again on both devices with the same Google account and OAuth app to grant the app data scope. On each receiver open Send between devices, name the device and choose Add shared folder. Repeat for each location. Optional labels such as C: Work and D: Photos identify approved folders. Chrome does not expose the full filesystem or automatically enumerate drives. Keep receiving folders separate from mirrors.

Relay saves the shared folder labels, subfolder names and update time in the same Google account's hidden Drive app storage. The folder list excludes files and local handles. It refreshes after adding folders, successful sync batches and incoming transfers. Use Update list after local changes. If a folder loses permission, reconnect it with Add shared folder.

On the sender choose Check now, select a device and browse its last published folders even if it is offline. Pick a shared folder and then any subfolders. Missing subfolders are recreated when the file arrives. An unavailable shared folder leaves the transfer queued. The selected device must have published its list at least once. For a device that has never connected, New or offline device lets you queue files to a unique name. That receiver must choose the pending name and approve its first folder. No folder list is available until then.

The receiving browser checks on startup, reconnect, foreground and every minute while visible. Open Relay again if Chrome suspended or closed it. Reconnect the inbox if folder permission expires. A conflicting file blocks only that file. Move it and check again. If a write was interrupted and left an empty file, move it before retrying.

Each upload uses hidden Drive application storage and counts toward quota. Relay checks the saved file against the SHA-256 digest, creates a receipt and permanently deletes only the temporary payload. Originals remain. Device registrations and small receipts containing filenames remain in app data. Undelivered uploads remain until received. Clearing browser storage removes this device's identity and can strand its pending transfers. Use normal sync jobs for ongoing mirrors.

## Multiple jobs and device transfers

Save a named job for each local folder, Drive subfolder and direction. Saved jobs are local to this browser and Google account. Select jobs with the checkboxes and preview them together. Up to two independent jobs run at once. Overlapping folders are blocked within a batch. A failed transfer can leave changes in other jobs. Preview again to check the result. If Chrome needs permission again, use Preview on each job separately first.

For PC to phone, use To Drive on the PC and To device on the phone with a dedicated shared My Drive folder. Run the upload first. For phone to PC reverse the roles. To edit on both, choose Both ways on each device and sync them in turn. Each device must run its own job manually. There is no direct peer-to-peer transfer or automatic cross-device scheduling.

## Sync safely

Use Switch account to choose another Google account. In Google OAuth testing mode, add each account under Audience ? Test users. Use Change beside Google Drive to pick a different subfolder. Switching accounts clears both selections. The first two-way sync after upgrading from folder-only history merges the folders again.

Try two disposable folders first. Add a file, preview and apply. Delete the source file and preview again to verify deletion. Keep the app open and avoid editing either folder during a run.

- To Drive makes Drive match the device. To device makes the device match Drive. Destination-only files are deleted even on the first run. Device deletions are permanent. Drive files move to Trash.
- Both ways merges on first use. After a successful sync, deleting one copy deletes the unchanged other copy. Divergent edits or edit/delete conflicts block the whole run. Back up both versions and reconcile manually. History is local to this browser and origin, separate for each account, Drive folder and device folder. Clearing site data resets history.
- Manual sync only. File contents are compared recursively. Empty folders, timestamps and permissions are not mirrored. Each file is limited to 64 MiB. Checks download Drive files multiple times, so use Wi-Fi. Google-native documents, shortcuts and duplicate names stop scanning. Changes apply individually. An interruption may leave partial changes. Preview again.
- To share between Android and PC use the same Google account and Drive folder. Run Both ways on each device in turn. Never mirror two different devices into the same destination unless you intend to replace its contents.

Developer check — node test.mjs

## Production

For automatic deployment on pushes to main, configure CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN in GitHub Actions repository secrets. Use a Workers Scripts Edit token scoped to the deployment account. Until configured, the workflow tests and builds only. For manual deployments run node test.mjs, node build.mjs and npx wrangler@4.177.0 deploy.
