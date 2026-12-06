# BoreLabs Supervisor

The supervisor companion to BoreLab Field. Its own app with its own icon, installed next to the Field app.
It reads crews' records through the Field app's crew sync and never shows where anyone is.

## What it does

- **Crews board:** one card per crew showing feet drilled today, this week and this hitch, the job they are on and its progress, the shot being drilled (with the rod count), who is on the clock, their trucks and machines with oil, service and breakdown flags, the day of their rotation, and when their phones last synced.
- **Crew page:** rotation (you set the first day, days on and days off for each crew), every job with shots done and feet done out of the total, each shot's rods and deepest depth, hours this week and this hitch per person, trucks and machines, notes this week and the crew list.
- **Hours:** everyone's hours across all crews for this week, last week or the hitch. Overtime is over 40 hours a week (you can change that in Settings), and a single clock-in over 16 hours is flagged red.
- **Calendar:** colored dots show which crews worked each day. Pick one crew to shade its rotation days. Tap a day to see what each crew finished, started, worked, noted and broke, with their photos.
- **Map:** every crew's bores, colored green for done, gold for drilling and dashed gray for not started, plus the gas, power, fiber, water and sewer marks the crews saved. Tap a bore to make an as-built redline from it.
- **Redlines:**
  - **As-built from GPS (one tap):** draws the bore from the crew's entry, rod readings and exit on a street or satellite map, with rod depths, utilities, a north arrow, a scale bar, a depth profile and a filled-in title block (job, crew, shot, length, pipe, deepest point, date drilled, drawn by). You can do one shot or the whole job.
  - **From a plan PDF** (pick the page) or **a photo of the plan**, or start a **blank sketch**.
  - **Tools:** pen, straight line (snaps level and square), arrow, revision cloud, box, highlighter, text, and quick stamps (HH, BOX, TIE-IN, NOT INSTALLED, RELOCATED and more, depth, today's date, each of the job's shots with its length and pipe, or your own). There's also move, erase, undo and redo, four colors and three widths.
  - One finger draws and two fingers move and zoom. Every change saves by itself.
  - **Send** turns the sheet into a PDF or a picture with a red footer (sheet name, crew, your name, date) that you can text, email or save.

## Set up

1. Install it (Android APK from the Actions tab: **BoreLabs-Supervisor-...-Debug-APK**, or on iPhone open `https://<github-name>.github.io/<repo>/supervisor/` in Safari, then Share > Add to Home Screen).
2. Settings > your name. Crews see you in their crew list as "<name> (Supervisor)".
3. Crews > Add a crew. Ask each crew for their code (Field app: Settings > Crew sync > Send code).
   Needs signal once. The crew owner can remove the Supervisor like any member.
4. On each crew page, set their rotation.

To look around before adding a real crew, tap **Try it with two sample crews**. You can remove them in Settings.

## How it fits with the Field app

- Same Firebase project and crew codes (`web/js/crew-config.js`). The database rules (`firestore.rules`) stay the same.
- It only reads. It never writes jobs, shots or hours to a crew. Redline sheets stay on the supervisor's phone and in its backup.
- It reuses Field files without changing them: `supervisor/web/js/shared/` and the vendored Firebase, Leaflet and app.css are copies. After changing one in `web/`, run `node tools/sync-shared.mjs`. A test fails if they drift apart.
- Backup covers settings, crews with their rotations, and redline sheets. On Android it can keep a file in Google Drive automatically. On iPhone use Settings > Save backup file. Crew records come back from crew sync by themselves.

## Building from a zip

Use the stand-alone zip (`BoreLabsSupervisor-vX.zip`, made with `sh tools/make-supervisor-zip.sh <out.zip>`). Its only app module is the Supervisor (`com.borelab.supervisor`). Do not build the Supervisor from a zip of this whole repo: there `:app` is BoreLab Field, and a phone would offer that APK as an update to the Field app.

## Code

- `supervisor/web/`: the web app (ES modules). `js/summary.js` does the crew math, `js/sync.js` reads crews, `js/redline/` holds the editor, the as-built drawing, the PDF in (PDF.js, vendored) and the PDF out (`pdf.js`, no library).
- `supervisor/src/`: Android shell (`SupervisorActivity`: WebView, file picker, camera, save and share, Drive backup). Gradle copies `supervisor/web` into the APK. Build with `gradle :supervisor:assembleDebug`.
- Tests: `node --test tests/*.test.mjs supervisor/tests/*.test.mjs`.
- When anything in `supervisor/web/` changes, bump the version in `supervisor/build.gradle`, `supervisor/web/sw.js` and `supervisor/web/js/version.js` (a test checks that they match) and list new files in `sw.js`.
