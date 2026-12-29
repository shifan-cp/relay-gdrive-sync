# Relay walkthrough

Use disposable copies of [Send](./Send) and [Sync](./Sync) outside the repository. Use a private Drive folder and two devices or separate browser profiles. Keep credentials, authorization codes and personal files out of recordings.

1. Show the welcome page and privacy link. Sign in with the same primary Google test account on both devices. Show the consent screen without recording passwords.
2. Save **Laptop** and **Phone** in Profile. Run **Check access** on each. These checks test reads. The next step tests a write.
3. On Laptop, open **Send** and choose **This device → Google Drive**. Upload **packing-list.txt** to a new private folder. Reverse the route and download the file into a different local folder. Check that the Drive original remains.
4. Close Relay on Phone. On Laptop choose **This device → Phone**, choose a private transfer folder in Drive and send the entire **Send** folder. Show **Uploaded** in Activity.
5. Reopen Relay on Phone. Select **Later**, then **Activity → Downloads → Download files**. Use the system folder picker or open both Drive links. Check **packing-list.txt** and **Plans/saturday.txt** before confirming any manual download. Show the receipt on Laptop and the retained copies in Drive.
6. On Laptop, create a one-way pair from the copied **Sync** folder to a separate Drive folder. Add an unrelated file in Drive. Preview and apply the pair. Verify **meeting.txt** arrived and the unrelated file stayed in place.
7. Optionally connect an additional Drive account on both devices. Repeat the device transfer with that account selected for storage.

## Local regression tests

From the repository root run `npm ci --prefix ui-tests --ignore-scripts`, then `npm run test:ui`. These tests simulate browser storage and Google responses. Run `npm test` for sync, transfer and Worker tests, then `npm run build`. The build excludes these rehearsal files and test dependencies.
