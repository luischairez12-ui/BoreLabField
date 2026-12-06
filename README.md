# BoreLab Field

Android app (and iPhone web app) for horizontal directional drilling (HDD) crews: hours, bore shots, pipe, gear, receipts, a jobsite map that keeps every shot and marker, a day calendar, and a shot planner that works to a finish-by time.

**Version 1.5.2 of the clean rebuild.** The earlier 0.x app is kept in git history and on its feature branches.

## What it does

- **Pull-out tab menu** on the right edge (left for left-handed use, set in Settings). Drag it up or down; it remembers where you leave it. Tiles: Home, Map, Calendar, Jobs, Gear, Money, 811 & Safety, Manuals, Settings.
- **Smart + button** that offers what fits the screen you are on. On the Map it drops a Coupling, Box, Handhole, Tie-in or Utility crossing at your GPS spot. On Home it adds a bore shot, photo, receipt or note, or clocks you in or out.
- **Plan my day**: set a start time, a finish-by time and what matters most (far shots first and end near the shop, least driving, longest first, or most shots). It picks the shots that fit, puts them in order with times, says why, and checks the pipe on the truck. Distances are straight lines with 30% added for roads. Real road routing can replace this later in `web/js/planner.js` (`driveMinutes`).
- **Map** (OpenStreetMap). Tiles you have looked at are saved on the phone and still show with no signal. Shots and markers always show, even with no street map.
- **Calendar**: tap a day to see the shots, markers, notes, breakdowns, hours, receipts and pictures from that day.
- **811 & Safety**: Call 811 and Call 911 buttons, the job's locate ticket number, and saved contacts.
- **Manuals**: manufacturer and dealer manuals only. Save a PDF to the phone and search it with no signal. The app never writes its own repair steps.
- **Settings**: crew with job titles, shop address and shop location, planner numbers, Google Drive backup.
- **Google Drive backup**: tap Connect once, pick Drive and a folder. The app keeps `BoreLab-backup.json` there up to date by itself, photos and receipts included. No Google account setup or API keys needed.
- **Rotation (hitch)**: set the first day, days on (17) and days home. Home shows the day of the hitch, days to home, hitch hours, weekly overtime, feet drilled and a pay estimate (rate, overtime, per diem). The calendar shades hitch days. End-of-hitch report as a text or PDF.
- **Drill mode** on Home: Start a shot (saves the entry pit where you stand), Next rod, Longer / shorter, Exit pit here. Pipe for each shot is its length plus the extra per shot in Settings (10 ft by default).
- **Hours**: lunch comes off automatically at clock-out (amount and minimum shift set in Settings). Fix or add missed hours in Money > Hours.
- **Back button** closes what is open, then goes to the previous screen, and only leaves the app from Home.
- **Walk the bore**: at each rod, save the locator depth (and pitch) at your GPS spot. The map draws the real path and the shot shows a depth profile.
- **Voice rod log (hands-free)**: open a shot, tap Voice log. Press the headset's play/pause button (or the big button), hear a beep, say "rod 12, 4 foot 6". The phone saves it with GPS and reads it back. Also: "pitch minus 2", "note crossing gas", "undo", "read back", "how deep", "stop". Nothing listens until a button is pressed.
- **Too-close warning**: mark paint or flags as a gas, power, fiber, water or sewer marker. The phone buzzes and speaks when you walk inside the set distance (15 ft by default). Heads-up only: phone GPS can be off by 10 to 30 ft.
- **Satellite view** and **Save area offline** on the map (street map, zoom 13 to 16, up to 500 tiles, per the OpenStreetMap tile rules).
- **Plan tomorrow and Load the truck**: what is left after today, which reels to load from the shop, tools not on the truck, missing 811 ticket.
- **Rain in the planner**: free Open-Meteo forecast. Shots that land in rainy hours are marked.
- **Receipts read from the photo** (on the phone, no internet): store, date, total and type are filled in for you to check.
- **End-of-day text to the boss**: offered at clock-out, or from any calendar day. Opens your texting app with the summary filled in.
- **End-of-job PDF report** from the Jobs screen: shots, rod-by-rod depths, as-built GPS points, hours and photos.
- **Old data comes along.** On first start the new app copies in everything the old app saved on the phone (jobs, shots, markers, hours, crew, equipment, pipe reels, contacts, photos, receipts). The old record stays untouched, and a full copy is kept inside the new data too.

## BoreLabs Supervisor (companion app)

A separate app for supervisors in `supervisor/`: crews' progress, hours, rigs, rotations, calendar and map from crew sync (no locations), plus fast redlines and one-tap as-built sheets. See [supervisor/README.md](supervisor/README.md). It is built by the same workflow (second APK) and published for iPhone at `/supervisor/` on the same Pages site.

## Download a test APK

1. Open the [Actions tab](https://github.com/luischairez12-ui/BoreLabField/actions) and pick **Build BoreLab Field Android APK**.
2. Open the latest successful run and download **BoreLab-Field-v1.5.2-Debug-APK**.
3. Unzip it and install `app-debug.apk`. It uses the same test signing key as earlier builds, so it installs over the old app and keeps its data.

This is a debug/test build, not a Play Store release.

## Crew sync (whole crew on one set of jobs)

Up to a whole crew shares jobs, shots, markers, hours, notes, gear and photos, on Android and iPhone. Each phone works with no signal and catches up when it gets signal. Pay, per diem, receipts and settings stay on each person's own phone. Runs on Google Firebase's free plan: setup steps in [docs/crew-sync.md](docs/crew-sync.md), database rules in `firestore.rules`, connection in `web/js/crew-config.js` (crew sync stays off while that is `null`).

## iPhone (web app, no App Store)

The same app runs on iPhone from Safari and installs to the Home Screen. After the first open it works with no signal.

**One-time setup (on a computer or the GitHub app):** in this repo go to **Settings > Pages**, set **Source** to **GitHub Actions**. Every push to `main` then publishes `web/` with the **Publish BoreLab Field for iPhone** workflow. The address shows at the top of the Pages settings (normally `https://<your-github-name>.github.io/<repo-name>/`).

**On the iPhone:** open that address in **Safari** (not Chrome) while you have signal, tap **Share**, then **Add to Home Screen**. Open it from the new icon from now on.

What is different from the Android app:
- **Backup** is a file: Settings > Save backup, then Save to Files or Drive. Home reminds you after 3 days. The file restores on either phone, so an Android Drive backup moves everything to the iPhone.
- **PDF reports** open as a page; tap Print / Save PDF, then Share > Save to Files.
- Not on iPhone: automatic Drive backup, headset-button voice log, reading receipts from the photo, searching inside saved manuals.
- Data lives in the Home Screen app. Deleting the icon deletes the data, so keep backups.
- `web/sw.js` keeps the app working offline. Bump its `VERSION` (it must match `versionName` in `app/build.gradle`, a test checks) whenever a file in `web/` changes, and list new files in `FILES` (a test checks that too).

## How the code is laid out

- `web/` is the whole app screen, written once. Gradle copies it into the APK at build time (there is no second copy to keep in sync).
  - `web/js/main.js`: pull-out tab, tile menu, + button, switching screens
  - `web/js/screens/`: one file per screen
  - `web/js/store.js`: saved data; `web/js/migrate.js`: importing the old app's data
  - `web/js/planner.js`: the shot planner (no screen code, tested in Node)
  - `web/js/backup.js` with `app/src/main/java/.../DriveBackupBridge.java`: Google Drive backup
- `app/`: the Android shell (camera, GPS, PDF manuals, file picker, Drive backup bridge).
- `tests/`: `node --test tests/*.test.mjs`

To preview in a browser: `cd web && python3 -m http.server 8000`, then open http://localhost:8000 (Drive backup and PDF manuals only work in the phone app).

## Next

- Road distances for the planner (needs a routing service).
- Satellite imagery for offline use and a commercial release may need an Esri account.
