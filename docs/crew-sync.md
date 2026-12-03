# Crew sync setup (one time, about 10 minutes)

Crew sync lets the whole crew share one set of jobs, shots, markers, hours, notes, gear and photos.
Every phone keeps working with no signal and catches up by itself when it gets signal.
Pay, per diem, receipts and each person's settings never leave their own phone.

It runs on Google Firebase's free plan. Only the crew owner does this setup, once.

## 1. Make the Firebase project

1. On a computer, go to https://console.firebase.google.com and sign in with your Google account.
2. Click **Create a project**. Name it something like `borelab-crew`. Turn **Google Analytics** off. Click **Create project**.

## 2. Turn on the silent sign-in

1. In the left menu: **Build > Authentication > Get started**.
2. Open the **Sign-in method** tab, click **Anonymous**, switch it **on**, click **Save**.

(Nobody types a password. Each phone gets its own hidden ID. The crew code decides who is in.)

## 3. Make the database

1. Left menu: **Build > Firestore Database > Create database**.
2. Pick the location closest to where you work. Choose **Start in production mode**. Click **Create**.
3. Open the **Rules** tab. Delete what is there, paste in everything from the `firestore.rules` file in this zip, and click **Publish**.

## 4. Connect the app

1. Click the gear next to **Project Overview > Project settings**.
2. Under **Your apps**, click the web button `</>`. Nickname: `BoreLab`. Leave Hosting unchecked. Click **Register app**.
3. You will see a block that starts with `const firebaseConfig = {`. Copy it.
4. Either send it to Claude to put in the app, or open `web/js/crew-config.js` and replace `null` with it, like the example in that file.
   These values are not passwords; the crew code and the rules from step 3 are what keep the data private.

Build the app as usual (APK for Android, the iPhone web app updates by itself when you push to GitHub).

## 5. Start the crew

1. On your phone: **Settings > Crew sync > Start a crew**. Give it a name and your name. Needs signal this one time.
2. Tap **Send code** and text it to the crew.
3. Each crew member: **Settings > Crew sync > Join with a code**, enter the code and their name.

Whatever was on your phone becomes the crew's. When someone joins, their empty starter job is left out.

## Good to know

- **Clocking in:** each phone only clocks out the people it clocked in. Everyone sees everyone's hours.
- **Pay:** each person sets their own pay rate and per diem in Settings. The pay estimate counts only that person's own hours (matched by the name they joined with).
- **Same shot edited on two phones** at once: the last one saved wins.
- **Removing someone:** Settings > Crew sync > Show who is in the crew > Remove. That phone stops getting updates and cannot rejoin with the code. What it already has stays on it.
- **Free plan limits:** 1 GB of data, 20,000 saves and 50,000 reads a day. Plenty for a crew of 5. Photos are the big part (about 0.3 MB each, so roughly 3,000 photos). Photos over 0.9 MB are kept on the phone only.
- **Backups still matter.** Keep using Google Drive backup (Android) or Save backup (iPhone).
