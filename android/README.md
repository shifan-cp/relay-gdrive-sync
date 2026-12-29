# Relay for Android

Download **Relay-0.1.0.apk** from [GitHub Releases](https://github.com/shifan-cp/relay-gdrive-sync/releases/tag/android-v0.1.0) while signed in to an account with repository access. Compare its SHA-256 with the release checksum. Open the APK on Android 8.0 or newer. If Android requests permission to install from this source, allow it for the installation and turn it off afterward.

## Copy a file

1. Install and sign in to Google Drive if you want it to appear in Android's file picker.
2. Tap **Choose file**. Allow notifications for progress and cancellation controls.
3. Pick a source, then tap **Choose destination & copy**. Choose a different location and tap **Save**.
4. Leave Relay open or switch apps. When the copy finishes, check the destination. Drive may still be syncing the file.

The Android app streams one file at a time through Android document providers. It has no Google credentials or direct network permission. Providers control cloud sync, quota and offline availability. Cancellation can leave a partial file. An interrupted transfer must be restarted. A force stop or Android's background limits can interrupt a copy.

**Open Relay in browser** uses the hosted web app for Google sign-in, device delivery and folder pairs. These transfers still require an open tab. Native copies do not appear in web delivery history.

## Build

Install JDK 17, Android SDK Platform 35 and Build Tools 35.0.0. Set JAVA_HOME and ANDROID_HOME. Supply RELAY_KEYSTORE as an absolute path to an external single-key keystore and RELAY_SIGN_PASSWORD from a secure password store. Use the same key and store password. Run the following from the repository root in PowerShell.

```powershell
./android/build.ps1
```

The script runs JVM copy tests, compiles the app, aligns it, verifies its signature and writes `android/out/Relay.apk`. GitHub Actions uses a disposable key for emulator checks. Keep the production key and its password backed up securely outside Git. Updates must use the original signing identity and a higher version code.
