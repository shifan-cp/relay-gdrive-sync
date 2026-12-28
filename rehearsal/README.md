# Relay recording rehearsal

Copy the Send and Sync folders outside the repository. Use disposable copies and a private test Drive. Open Relay in two browser profiles or on two devices. Keep both tabs open during transfers.

1. Show the public home page and privacy link, then sign in with a test account. Record the full English consent screen and any unverified-app warning. Keep passwords, tokens and authorization codes out of the video.
2. Use the same primary Google account on both devices. Under Profile save distinct names such as Laptop and Phone. On Phone add an empty receiving folder separate from Sync. If the system picker is unavailable, use Relay folders and export received copies before clearing site data.
3. Run Profile → Check access on each device. Both Drive and private device records should report read access. These checks do not test writes. Refresh on Laptop and show that Phone appears. Explain that Relay stores device registrations, folder listings and receipts in private app data.
4. On Laptop choose Send → Google Drive. Create a private folder named Demo uploads and send packing-list.txt. Select Google Drive as the source, download the file to a fresh local folder and open it. The original should remain in Drive.
5. Close Relay on Phone. From Laptop select Phone and its receiving folder. Choose a separate private Drive folder for temporary storage and send the entire Send folder. Show the waiting transfer and its temporary subfolder in Drive. Reopen Relay on Phone, approve folder access if requested and refresh. Verify both files including Plans/saturday.txt. Refresh Laptop and Drive to show the receipt and disappearance of the temporary subfolder. The selected parent should remain.
6. On Home choose Create folder pair → To right folder. Leave deletions off. Choose the copied Sync folder on the left and a new empty Google Drive folder on the right. Leave previews manual, review and save. Under Pairs preview and apply. Change to both ways, upload a different plain text file to that Drive folder using Drive itself, then preview and apply again. Verify it appears locally. Show Activity and the Home chart.
7. For the second authorization flow, use Sign in to another Drive. Record consent, show the selected email and send a sample directly to a folder in that Drive. For temporary storage on that account, connect it on both devices.

If a check fails, pause the recording. Check the selected account and folder permissions before retrying. Use fresh folders for a second take to avoid duplicate names.

## Local regression tests

From the repository root run `npm ci --prefix ui-tests --ignore-scripts`, then `npm run test:ui`. These tests simulate browser storage and Google responses. Run `npm test` for sync, transfer and Worker tests, then `npm run build`. The build excludes these rehearsal files and test dependencies.
