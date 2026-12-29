# Relay for Android

Download **Relay-0.5.0.apk** from [GitHub Releases](https://github.com/shifan-cp/relay-gdrive-sync/releases/tag/v0.5.0) without signing into GitHub. Check the SHA-256 and install over your previous version on Android 8.0 or newer.

## Receive files and folders

Sign in, then tap **Refresh receivers & inbox**. Select the displayed Android device on PC. After sending, tap **Receive from PC** and choose a private parent folder. All pending files for this phone download together. Relay verifies each saved file before confirming delivery. Temporary files stay for 72 hours after upload, then Relay moves them to Drive trash. Watch the transfer panel or notification for transfer speed.

## Exchange folder updates

Tap **Choose whole folder** to include nested files. Use **Sync changes only** on either sender to skip versions already exchanged for this path and device pair. Receive into the folder’s parent. Sync is on demand and preserves conflicts. No deletions propagate. Unsupported names or empty files stop an Android folder send before upload. Android retries interrupted chunks while its foreground service is alive. After process termination, select the folder again.

## Send from Android to PC

1. Open [Relay](https://relay-gdrive-sync.olog2n.workers.dev/) in Chrome or Edge on your PC. Sign in and save a name in **Profile**. Home shows its six-character identifier.
2. In Android, tap **Sign in with Google**, choose the same account in Chrome and tap **Continue in Relay**. Both accounts must have access to the hosted test app.
3. Optionally add a second Google account for storage. Tick **Store in** to use it. The confirmation names the account that will get reader access to this file.
4. Tap **Refresh receivers & inbox**, choose the matching PC, then **Choose file**. Add a description and tap **Send to device → Upload & send**. Allow notifications to track the upload. You can switch apps while the foreground service works.
5. Open the same PC browser profile later. Choose a download folder when prompted. If you deferred it, open **Activity → Downloads**. Drive retains the copy in My Drive.

Only the phone needs the storage account. If it cannot share the file with your primary account, Relay can upload a second copy to primary storage when you enable that option in the confirmation dialog. Both copies use space. Otherwise, uncheck **Store in** and resend. For older restricted transfers, share the file with your primary account in Drive and check again on PC. **Copy only** files have no recipient. After sharing, find them under **Browse primary Drive → Shared with me**.

Send one nonempty file of known size up to 100 GiB. Relay retries interrupted chunks while the service runs. Force stops, reboot, long outages or Android time limits can require a new send. Check Drive for copies before retrying. The browser dashboard handles folder pairs and PC-to-phone reception.

## Transfer inbox

Use **Refresh receivers & inbox** to review the IDs and descriptions of pending and recent transfers. On the receiving computer, **Home → Transfer inbox** lists each batch separately. The optional Relay storage option appears only when the operator has enabled it. Use personal Drive if you do not want the operator to have access to file contents.

## Build

Install JDK 17, Android SDK Platform 35 and Build Tools 35.0.0. Set JAVA_HOME and ANDROID_HOME. Supply RELAY_KEYSTORE as an absolute path to an external single-key keystore and RELAY_SIGN_PASSWORD from a secure password store. Use the same key and store password. Run the following from the repository root in PowerShell.

```powershell
./android/build.ps1
```

The script runs JVM copy tests, compiles the app, aligns it, verifies its signature and writes `android/out/Relay.apk`. GitHub Actions uses a disposable key for emulator checks. Keep the production key and its password backed up securely outside Git. Updates must use the original signing identity and a higher version code.
