# Guitar Practice Lab

Guitar Practice Lab is a touchscreen app for practising with chord sheets, backing tracks, and guitar exercises. The kiosk is designed for a 7-inch, 800 × 480 display. It was originally set up on a Raspberry Pi 3 Model B and now runs on a Pi 4 Model B using the same 32-bit Raspberry Pi OS Trixie card. The app uses .NET 10, ASP.NET Core, and HTML and JavaScript practice screens.

## Downloads

Get the ready-to-run files from the [latest GitHub release](https://github.com/ofirasp/glab/releases/latest):

- [Song Studio for macOS](https://github.com/ofirasp/glab/releases/latest/download/Guitar-Lab-Song-Studio-macOS.zip) — unzip and open the app on your Mac.
- [Pi updater for Mac](https://github.com/ofirasp/glab/releases/latest/download/Update-Guitar-Practice-Lab.command) — run this on your Mac to update the Pi over SSH.
- [Pi update ZIP](https://github.com/ofirasp/glab/releases/latest/download/GuitarLab-Update.zip) — alternative update package.

Install the Pi update before using Song Studio’s Edit and image-management features. The Mac app is built for Intel macOS 11 or later; its processing worker requires Python 3.11 or 3.12 and FFmpeg. Source and build instructions are in [tools/mac-song-studio](tools/mac-song-studio/README.txt). The current source builds **Song Studio 2.4.37**; release downloads may lag behind source changes. Build the Pi update before building the Mac app so its bundled fallback contains the same code.

## Battery / UPS-only 3D case

The latest battery power-supply enclosure is [V19 · UPS-only case](hardware/ups-battery-case-v19/README.md). It attaches behind the existing display and contains the UPS and batteries, with no speakers or amplifier.

- Print the [display-side body STL](hardware/ups-battery-case-v19/STL/01_display_case_body.stl) and [UPS back-cover STL](hardware/ups-battery-case-v19/STL/02_UPS_back_cover.stl) as a matching pair.
- Editable [STEP parts and assembly](hardware/ups-battery-case-v19/CAD), [builder and parameters](hardware/ups-battery-case-v19/source), and [digital validation](hardware/ups-battery-case-v19/validation.json) are included.
- V19 has the opposite low switch/adapter openings, centred output on the sloped cover, shortened UPS spacers, Ø4.8 mm display mounts, recessed M2 screw heads and Ø3 × 5 mm insert pockets. Use the fasteners and print orientations in its README. Geometry was digitally checked; actual components, connector bodies and hinge clearance still require a dry fit.

## Home screen

The planned iPhone/iPad and Android version has a separate
[mobile VS Code workspace and architecture plan](mobile/README.md). Mobile
implementation has not started; the Pi app remains in its existing project.

| Menu | What's inside |
| --- | --- |
| **Songs** | Import chord PDFs and MP3s, switch between original and backing audio, and follow timed cues. **FullScreen** offers PDF + Chords and Chord Focus. **Split view** restores the playback panel. |
| **Tools** | Live Guitar Tuner, metronome, Fretboard Map and Looper. |
| **Lessons** | Open JustinGuitar or GuitarZero2Hero, save lesson links with notes, and revisit them later. |
| **Practice** | **1 Minute Changes**, **Change After a Bar**, **Scales**, **Find the Notes**, **Guess the Chord**, **Chord Clean Check**, **Strumming Timing**, **Warm-up & Fitness**, **Routines**, and **Free practice**. |

**Shut down** asks for confirmation and powers off the Pi. Each request belongs to the current desktop session, so a saved request cannot run again after a restart. **Sleep screen** covers the kiosk with a black saver while keeping the display signal active. **Exit to Desktop** closes the practice kiosk.

The main menu uses an amber acoustic photo; other views use seafoam electric, cherry semi-hollow and blue electric photos beneath dark, readable surfaces. Guitar neck diagrams and PDF pages keep their teaching surfaces.

The top-right icons open Settings, Sleep screen, Exit to Desktop and Shut down. Exit to Desktop uses the desktop-session helper and closes only the dedicated kiosk browser. The main screen is independent of a live Blazor circuit, so reconnect failures cannot disable the button. Desktop errors appear beside the controls and allow retry. In **Settings → Screen Saver**, choose Black, Clock, or Guitar photo and preview the style before saving. Guitar photo cycles through four original guitar photos every 25 seconds with a gentle fade-out/fade-in transition. Rotation runs only while that saver is visible; Black and Clock retain their existing behavior. The idle timeout defaults to 10 minutes and can be set from 1 to 60 minutes using the listed presets. On the Pi's Wayland desktop, the helper activates the kiosk saver after the configured time without input when playback permits. App audio and generated backing tracks request a screen wake lock. The helper also checks media playback reported by Chromium through MPRIS before showing the saver. Touch the display to wake it. The backlight stays on in this mode.

## UPS battery monitoring

With a connected Waveshare UPS Module 3S, a rounded battery button appears in the header. Its fill contains the charge number, with a bolt while charging; tap for the approximate percentage and detailed readings. Tap it for charging/on-battery/idle status, battery voltage, current and power. Readings refresh every five seconds and are shared across clients. The status dialog keeps a compact, non-overlapping layout on song and practice screens. The displayed percentage is **an approximate voltage-based estimate**, starting from the manufacturer's 9–12.6 V formula; it is not a fuel gauge or runtime prediction. Low estimates receive an amber indicator. Monitoring disappears on systems without a UPS; a lost connection after a successful reading is shown explicitly, with automatic retries.

**Display calibration:** the charge number is smoothed with a rounding dead band; voltage and current remain live. The charging label and bolt use a small dead band and three consistent readings near zero current, while clear charging/discharging changes respond immediately. The bolt indicates charging current, rather than detecting the adapter plug. An optional `ups-calibration.json` in the Pi’s lesson-browser settings folder applies a measured current/voltage correction to the displayed estimate, reducing the jump when plugging or unplugging. Calibration belongs to that UPS and its batteries, rather than the updater. A confirmed charge-complete test can also save a per-device full-voltage reference: the charger remains connected, the UPS output is on, and the Pi/display load is disconnected; then the Pi is reconnected to record the corresponding load-corrected sensor voltage. The BAT connector is switched, so switching the UPS output off cannot measure the battery voltage there. The reference defines 100% for this setup; intermediate percentages remain approximate voltage estimates rather than measured remaining amp-hours. Recalibrate after changing the batteries or charger. Shutdown thresholds and low-battery dimming retain the original readings. Low estimates also appear immediately in the display. A monitoring gap over two minutes starts a fresh display estimate. Checks: `tests/UpsChargeDisplayChecks`, `ups-monitor-api.test.py` and `ups-monitor-ui.test.cjs`.

The reader uses GPIO I²C bus 1, INA219 address `0x41`, and the module's 10 mΩ shunt. It reads voltage and signed shunt registers without changing calibration or configuration. Python 3 and `python3-smbus` are required; the updater installs the latter. Enable I²C on the Pi and connect module SCL → Pi physical pin 5, SDA → physical pin 3, with shared ground and 3.3 V I²C logic. Power wiring is separate. See the [Waveshare instructions](https://www.waveshare.com/wiki/UPS_Module_3S).

Hardware verification on the configured Pi 4 confirmed discharge at about 10.45 V / −0.59 A and charging at about 10.87 V / +1.3 A. Battery-only operation and the production read-only reader were checked before integration. Automated checks use a temporary SMBus fixture and browser, including missing-device, timeout, lost-connection and recovery cases. Settings → Power enables low-battery protection (on by default, threshold 15%, adjustable with up/down buttons from 5–50%). After three low, discharging samples, a two-minute warning appears above every view and the screen saver. The Pi owns the countdown independently of browser navigation, and requests an orderly desktop shutdown when it expires. Charging, recovery to three percentage points above the threshold, disabling protection or an unavailable/stale sensor cancels the warning. Cancel shutdown suppresses the current discharge episode until charging or recovery. Power settings are saved on the Pi. Tests use simulated batteries and an injected shutdown action; they never shut down the test machine.

Settings → Power also offers **Shut down after no activity**, off by default. Choose 5–180 minutes using up/down buttons (one minute per tap), and apply it **On battery only** or **Always, including plugged in**. The default is 30 minutes on battery only. Physical input, app interaction and playback reset idle time; playback must have stopped for the full selected period. The final two minutes show an idle-shutdown warning, cancelled by interaction or playback. Missing desktop/playback state blocks idle shutdown; battery-only mode also requires a fresh discharging UPS reading. After updating, restart the Pi once to load the desktop input/playback watcher. Settings remain separate from the screen-saver timeout. Brief monitoring gaps do not restart the entire idle period; shutdown waits for fresh readings, and a prolonged monitoring gap cancels the warning. Idle status reports the last check and whether it is waiting for activity, battery use or desktop monitoring.

Power settings use three separated rows. The brightness slider controls supported display backlights from 5–100%. Optional battery dimming reduces the chosen level by the selected percentage below 20% battery, and restores it after charging or recovery to 23%. The battery dialog links directly to Power settings; the battery button stays at the upper right across app views.

## Songs and timed PDF following

Import a PDF in **Songs → Tools** and attach an MP3. The player supports original and backing versions, volume and mute, speed, A/B loops, and song notes. A matching `-backing.mp3` in the Pi's recordings folder can be found automatically when attaching the corresponding `-original.mp3`. When importing from a Mac, both matching MP3s can be selected together.

In **Library**, tap a song's star to set or unset it as a **favourite**. Choose **A–Z** or **Recently played** above the list. Favourites always come first; each group follows the selected order, with A–Z for songs that have never played. Playback history updates when audio actually starts, including riff playback, rather than when opening a song. Favourites, recent history and the last sort choice are saved on the Pi and included in library backups. Search works with either order. Swipe up or down through the continuous list; the up/down paging buttons have been removed. Mouse-wheel and keyboard scrolling also work, and reopening the library keeps the browsing position. The 800 × 480 layout still fits five complete song rows, including two-line titles, with a clear gap between each star and title.

Choose **Main**, **Simple**, or **Auto PDF** from the PDF-version menu when alternatives exist. The selection is remembered per song in the current browser. Song Studio's **Edit → PDFs** can add or replace Main and Simple independently. A matching `-simple.pdf` beside the original in the Pi's recordings folder is also discovered automatically. Paired versions share one library entry, audio, notes and riffs.

**Auto scroll** follows the saved PDF alignment during playback. Turn it off to expose **Mark here** and **Cues** for manual positioning. With **Record Follow**, tap or hold the down arrow while listening, then pause for one second to capture a cue. Playback resumes following from its current time; manual PDF browsing, dragging and scrollbars are available while paused. Existing cue times remain saved. Different PDF layouts may require their own alignment.

Tap a detected chord name or the **Chords** icon to browse fingerings with Previous/Next or look up a replacement chord. Choosing an alternate also supports shape browsing; **Use this chord** saves the exact previewed voicing for playback and matching. Diagrams start with standard E A D G B E tuning. Capo and preferred shapes are remembered per song in the browser. Poppler reads chord text from text PDFs; scanned sheets may need manual lookup.

The app builds continuous reading copies for multi-page PDFs when PyMuPDF is available, and keeps the original files. Hebrew song titles start the PDF view at the right edge. Other titles start at the left edge.

The Songs header has icon shortcuts for **Library** and **Notes**, with tooltips and accessible names. Expand the song controls to find **Tools** beside **Chords**. The original-vocals/backing icon sits immediately left of **Chord Match** in the lower playback bar and stays visible with controls collapsed in PDF and Chord Focus. The back/play/forward controls stay together; Chord Match highlights while active. Song Tools has four tabs: **Files**, **Audio**, **Playback** and **Analyze**. **Record & Review** and **Microphone timing** are in Audio; **Analyze chords**, **Edit chord timeline**, **Sync PDF** and **Rhythm** are in Analyze. Closing an analysis tool returns to the tools dialog.

**Notes** opens from the header icon. The title and notes are read-only until you tap **Edit**, so touching them does not open the keyboard. The close X is at the top right; unsaved edits offer Save & close, Discard or Keep editing. The lesson is a **Watch lesson** button, rather than a URL field. The Images tab displays reference images in natural filename order (2 before 10). Previous/Next sits above the image, separate from Close. Zoom from the fitted size up to 300% with −/+ controls, pan the enlarged image by touch, and use Fit to see the full image again. Changing images resets zoom to Fit. The dialog fits an 800 × 480 display without scrolling its frame.

**Analyze chords** compares the original MP3 with the main PDF’s chord names and estimates a timeline. Reanalyze a song to replace an older estimate after updating the analyzer. Chord matching listens throughout each current chord section and counts a confident match once per section. Its **Last score** and **Personal best** are stored in that browser. Completed runs with seeking or looping save a last score, while uninterrupted runs can qualify for a personal best. **Record & Review** captures a take of up to 60 seconds while the song and Follow continue. Replay the guitar alone or with backing, or download the take as WAV.

### Auto PDF sync and chord corrections

Use **Auto scroll** to align the chord timeline with printed PDF positions. This is separate from **Auto PDF**, the generated chord-and-lyric sheet. Sync PDF supports next/previous navigation, seeking from the start, skipped sections, repeated chord bars and direct selection of the correct printed chord. Selecting a different chord on the PDF corrects that timeline section. Hebrew chord lines are followed from right to left. The editor supports touch dragging and visible scrollbars while correcting matches.

In Edit chord timeline, use Prev/Next to select a section, Split at bar to separate a long detection, and Hear section to preview the complete section. Done saves; Cancel discards. Saving migrates unchanged PDF anchors to the revised timeline rather than clearing all sync work. Automatic chord/rhythm extraction remains approximate; confirm and correct estimates by ear.

Supplied lyrics preserve their wording on matching PDF rows. When a PDF position is available, both lyric rows use that position; sparse word-timing cues cannot replace its next line. The current/next preview keeps the printed line order, including rows missing from the supplied transcript and unchorded continuations, so a partial transcript cannot skip the line that becomes current next.

## Fullscreen chords and rhythm

For a song with analyzed chords, **Chord Focus** shows only the current voicing on a horizontal guitar, a moving vertical bar playhead, playback controls and match feedback. The current and upcoming chord/bar cards remain below the guitar. Current and next lyric lines use supplied lyrics at matched PDF positions, reliable timing hints, or available synced PDF text. Their reserved area keeps the guitar and wording stable as chord names change. **PDF View** restores the sheet. Both player modes expose playback speed. Voicings use preferred saved shapes when available.

The beat strip displays two bars on a fixed grid. Chord sections are labeled and split within a bar, so two chords lasting half a bar each appear as two halves. The diagram rounds estimated change positions to displayed pulses to avoid tiny fragments. Completed pulses are green, the current pulse is yellow, and future pulses are dim. In 6/8, six pulses are grouped 3 + 3, with accents on 1 and 4.

Open **Song tools → Analyze → Rhythm** to set up the beat grid.

1. Use **Analyze Rhythm** for an estimated tempo and possible time signature. Confirm the result by ear. **½ tempo** and **2× tempo** correct half-time or double-time estimates.
2. To set tempo by tapping, choose **Tap beat 1 each bar** or **Tap every beat**. Bar tapping is the default and requires a selected time signature. Two taps give an initial BPM, and further taps refine it. The display shows the tap count, measured interval, and BPM.
3. In 6/8, BPM counts dotted-quarter beats. Tap twice per bar in every-beat mode, on 1 and 4, or once per bar in bar mode.
4. Use **Preview clicks** to check the tempo, then **Save rhythm**. The numeric touch keypad supports decimal BPM values.
5. During playback, tap **Bar starts now** exactly on beat 1. **✓ Bar synced** and the saved time confirm alignment. If the grid gradually drifts, adjust the tempo and synchronize again.

Automatic tempo, meter, chord names, and bar alignment are estimates. A saved tempo and bar start determine the displayed beat grid.

## Live tuner and practice exercises

In **Tools → Guitar Tuner**, choose a tuning from the dropdown. Each visit starts with **Auto string** and **Standard tuning**, with Drop D, Half Step Down, Whole Step Down, DADGAD, and Open G also available. The selected tuning determines the string labels, reference tones, and target pitches. In-tune strings turn green and play a confirmation chime. Green strings stay confirmed until you tap their circle to restore its neutral color and tune again. The tuner shows a checkmark when all six strings are in tune.

- **1 Minute Changes** shows both chord diagrams before Start. Choose each chord's root and type and use the arrows to select its shape. The exercise assumes standard tuning with no capo. **Recent** restores both chords and their selected shapes. The app uses the saved microphone and counts a stable match before moving to the other chord. Completed rounds save on the Pi, and the app shows the pair’s last score and personal best. Recognition is experimental and works best with clean guitar sound and headphones.
- **Change After a Bar** alternates a chord pair at the chosen tempo, meter and number of changes. The one-bar count-in sounds even with exercise clicks off. Both chord diagrams stay visible while playing. Results separate chord-change matches from strum timing, with early/late feedback and saved browser history. The beat grid stays fixed. A swinging visual metronome is centered above both chord shapes during practice. Its swing endpoints align with the exercise beat clock, beat 1 has a stronger gold flash, and BPM/meter are shown below. It works with clicks off and stops on cancel or completion; reduced-motion settings keep the pulse without the swing. **Pattern** opens an arrow-based editor: tap eighth-note slots to cycle rest (—), down (↓) and up (↑), or choose a preset. The live strip shows the selected strokes. In quarter-note meters each beat has two eighth slots; in compound meters each pulse is already an eighth note. Timing scoring expects only the selected strums, not rests. Direction is a visual guide, not inferred from the microphone. The last selection and eight recent patterns are saved per browser, with recent choices shown for the current time signature. Results retain the pattern and compare matching setups separately.
- **Guess the Chord** offers an end-of-round result and feedback before the final popup.
- **Follow the Notes** highlights scale notes on the beat with a count-in, tempo control, and optional reference tones. It supports major and minor pentatonic in all 12 keys. For the open C major pattern, choose **C → Major → Open position**. The up-and-down sequence starts at the A string, fret 3, and passes through open low E before returning to C.
- **Play Along** shows a scale beside a generated chord loop, an MP3 from the Pi’s `recordings/Scale-Backing-Tracks` folder, or a local audio file. The built-in loop follows the selected key and scale. Choose the key yourself for recorded tracks.
- **Fretboard Map** shows five fret positions at a time through fret 24. Tap to hear a note, highlight a pitch or scale, switch between note names and intervals, or use **Find the Note** to practise identifying positions. Open-string circles sit beside the nut. Enable **Use mic** in Find the Note to answer by playing the requested note in any octave using the saved Pi microphone. A stable correct note advances the question. **Hear target** plays a reference tone, with feedback for muted or zero volume.

- **Chord Clean Check** checks the notes of a chosen shape one string at a time. Use the arrows to change shapes and set the tuning and capo to match your guitar.
- **Strumming Timing** scores strums as on time, early, late, or missed. It starts with a silent visual beat and also offers audible clicks.
- **Looper** records the guitar from the Pi microphone. Stop, name and save the take, then replay it on a loop or delete it from the list. The input peak reading warns when captured samples reach maximum level. Playback has its own volume slider, and short edge fades reduce clicks at the loop boundary.

The live microphone tools use a USB microphone on the Pi and `alsa-utils`. Capture runs on the Pi through ALSA. If the default device fails, try the USB microphone's `plughw:CARD=…,DEV=…` entry. Completed 1 Minute Changes scores are saved on the Pi. Bar Changes, Strumming Timing and song Chord Match also keep their results in the current browser profile. Clearing browser data removes those browser-only scores. Looper saves audio when you name and save a take.

### Audio timing calibration

Open **Settings → Audio** from the gear icon, or Microphone timing in the song's Audio tools. Select the Pi speaker output, refresh after connecting a Bluetooth speaker, and use **Test sound** to check it. Pair/connect Bluetooth in the Pi desktop first. The speaker, microphone, pulse, fine adjustment and action buttons fit together on the 800 × 480 landscape screen. The small **ⓘ** button opens the guidance.

For microphone calibration, wear headphones, select the microphone, wait through four count-in pulses, strum once with each of the eight slow STRUM beeps, then **Apply correction**. Fine adjustment changes the correction in 10 ms steps. The correction is saved per microphone in the browser profile and used by Bar Changes and song Chord Match. Recalibrate after changing the output. Calibration uses the same timestamped capture path and strum detector as Bar Changes.

Standalone Strumming Timing keeps its original raw-stream clock and does not apply the chord-stream correction. This avoids shifting the previously working exercise by a correction measured through a different capture path. Timing and recognition tests use simulated audio; they do not establish accuracy on every microphone or guitar.

External links from every Pi app view (including exercise references, PDFs and programmatic link opens) are routed to the dedicated normal browser window, rather than opening a new tab inside the fullscreen kiosk. Its **← Practice** tab returns to the app without a keyboard. Desktop/Mac browsing keeps its normal link behavior. A failed browser launch shows a closable message and leaves the app visible.

## Lessons

Open **Lessons → Add Lesson** to save a URL with a title and notes. On the Pi, a lesson opens in a separate Chromium window. Its **← Practice** tab offers **Save current lesson** to capture the active lesson's title and address, and **Return to Practice** to close the lesson window. Website sign-in and playback are handled by Chromium in its dedicated lesson profile.

To attach a lesson, open **Lessons → Edit → Link to song**, search or scroll the touch-friendly song picker, select a song and save. The saved row uses the song’s name. Song Notes shows Watch lesson, and opening it pauses song playback. Notes text is available in the editor rather than repeated in every list row.

Song Studio can also save the lesson URL directly. Existing song links appear automatically in Lessons without making a duplicate URL entry. Editing a song-linked lesson updates the song’s URL and notes. Choosing No song detaches the link and retains a saved lesson. Remapping validates both song revisions and preserves the target song’s practice notes.

## Song Studio for Mac

Connect with the Pi login (default `ofiras@glab.local`) and password, or leave the password empty to use a working SSH key. **Save password** is optional: it stores the password in macOS Keychain and tries connecting automatically next time. A failed automatic connection brings the form back. Without that option, the password stays in memory for the current session.

The main window has **Upload**, **Edit** and **Backup** tabs.

- **Upload:** paste a YouTube/YouTube Music URL and enter the required song title. **Add…** chooses an optional Main PDF; the same button then becomes **Add Simple…**. The single × clears both choices. Without a Main PDF, an Auto PDF is generated during upload. Filenames use the typed title: `Title.pdf`, `Title-simple.pdf`, `Title-original.mp3` and `Title-backing.mp3`. Existing titles require replacement confirmation and keep recovery copies. **Capo / tuning** accepts −12 to +12 semitones: 0 is standard, negative values compensate for a guitar tuned lower, and positive values represent capo frets. Select it before uploading: an automatically generated PDF uses it for the written chord shapes. For example, −1 writes a recorded D♭ chord as a D shape; this does not change playback pitch or specify the song’s key. Drop D is a separate per-string tuning, not this uniform shift. Existing PDFs need regeneration to change their written chord names. After a completed upload, URL, title and selected PDFs clear for the next song, capo/tuning returns to Standard, and replacement turns off. Saved lyric drafts remain associated with the uploaded song. Processing options, completion status and output-file access remain. Failed/cancelled jobs retain their inputs. Upload acknowledgements update the library cache without changing the current Edit selection or creating a false unsaved-edits warning. Refresh still warns when the form contains real pending changes.
- **Processing options:** import, chord/rhythm analysis, lyric hints and PDF sync have separate checkboxes. The Mac creates backing audio and prepares optional lyric hints; chord analysis and PDF sync run on the Pi. Overall estimated progress covers the selected work. Install the matching Pi update, including its local sync runtime.
- **Edit:** choose a song, change its title, notes or lesson link, and use **Notes & images**, **PDFs** or **Riffs** for attachments. All three tabs share **Prepare lyric hints**, **Generate Auto PDF** and **Save to Pi**. Save applies pending details, images and riff uploads/removals, then runs the checked processing options. It also shows overall estimated progress. Completed transfers are cleared individually so unfinished work can be retried.
- **Lyrics…:** paste words or load an RTF/TXT file, then press **OK**. This accepts the text locally; Save to Pi or upload stores it with the song. English and Hebrew wording and line breaks are retained. Supplied text improves the source wording; timing still depends on audio evidence. Include repeated verses and choruses in full. Saved lyric-hint status distinguishes current, missing and outdated hints. When no saved or supplied lyrics exist, recognized words from Auto PDF or lyric-hint processing are saved as editable lyrics, even when timing matches are insufficient. Existing text is kept. Edit → Lyrics… loads the Pi text when there is no local draft, so you can correct the words and Save to Pi. Older songs without stored text need lyric preparation or Auto PDF generation once to populate it.
- **Generate Auto PDF:** on Save, uses the saved chord timeline and supplied lyrics, or recognition when none were supplied. It replaces the existing Auto version with recovery copies, keeping Main/Simple and the displayed song title. It does not rerun chord detection. New sheets have compact page margins, RTL Hebrew, and no draft notices, uncertainty underlines or empty spacer rows.
- **Delete song…:** after confirmation, removes the song and its related Pi data. Shared recordings used by other songs, existing backup archives and Mac files are retained.

PNG, JPEG, HEIC and WebP reference images are converted on the Mac to JPEG up to 2400 pixels on the long edge. The Pi accepts up to 30 images per song, 8 MB per converted image. A conflicting Pi revision must be reloaded before saving; unrelated changes can be refreshed safely without overwriting the edited fields.

**Update Pi app** appears with an update icon only when a newer local updater is available. It reuses the connected login and runs the existing backup/recovery installer. Keep Song Studio open until it finishes, then reload the Pi browser. The app prefers the latest generated updater in its known update folder and includes a bundled fallback. **Open Pi app** uses the local browser tunnel described below.

Build the Pi updater first, then build the native app on a Mac:

```bash
python3 tools/mac-song-studio/build.py /path/to/output
```

The build uses Swift/AppKit and creates an ad-hoc signed `Guitar Lab Song Studio.app` and ZIP with stable filenames. First-time audio/lyric processing downloads local models. Automated checks use fixtures and temporary APIs; they do not establish universal transcription accuracy. More details are in [the Mac app README](tools/mac-song-studio/README.txt).

## Run locally

Install the .NET 10 SDK. Use the Linux ARM SDK on 32-bit Raspberry Pi OS. The Pi needs ALSA utilities for capture, FFmpeg for audio, Poppler for PDF rendering, and PyMuPDF for continuous reading copies.

```bash
sudo apt-get update
sudo apt-get install -y alsa-utils ffmpeg poppler-utils python3-pymupdf git curl
dotnet run --project src/GuitarPracticeLab.Web --no-launch-profile --urls http://127.0.0.1:5080 --environment Development
```

Run the `dotnet` command from the repository root and open `http://127.0.0.1:5080/`. The app serves local HTTP. Keep it on the Pi or a trusted private network because the library has no login layer. Shutdown and screen sleep requests are restricted to the local kiosk origin.

## Update an existing Pi installation

The updater expects the source project at `~/GuitarPracticeLab/GuitarPracticeLab.Web` and a `guitar-practice-lab` system service that uses `~/GuitarPracticeLab/published`. It checks source compatibility, backs up the current deployment, builds the new version, and rolls back if startup fails. Library data lives outside the published app.

From the repository root, build the Mac installer and ZIP:

```bash
python3 tools/chord-update/build-update.py /path/to/output \
  --analysis-report /tmp/song-analysis-audio-report.json
```

For analyzer changes, first run the full recording replay described in the [corpus instructions](tests/fixtures/song-analysis/README.md); the report must match the packaged source. On the Mac, use Song Studio’s **Update Pi app** or run **Update Guitar Practice Lab.command**. The default SSH destination is `ofiras@glab.local`. Set `GPL_PI_TARGET` to override it. You can also run `bash tools/chord-update/install.sh` from a checkout on the Pi.

**Restart the Pi once after installing** to load the desktop helper. The updater installs `~/.config/autostart/guitar-lab-lessons.desktop`, which starts `Desktop/desktop-session.py` in the logged-in desktop session. The installer includes the Wayland screen blanking and media status tools.

## Data and utilities

Back up the library and practice data separately from the code.

| Default location | Contents |
| --- | --- |
| `~/GuitarPracticeLab/song-library` | Imported PDFs and MP3s, metadata, notes, lesson URLs, reference images and cues |
| `~/GuitarPracticeLab/recordings` | Loose recordings and matching simple PDFs |
| `~/GuitarPracticeLab/lessons/links.json` | Saved lesson links and notes |
| `~/GuitarPracticeLab/chord-practice/results.json` | Completed 1 Minute Changes scores |
| `~/GuitarPracticeLab/loops` | Saved Looper recordings |
| `~/GuitarPracticeLab/lesson-browser` | Desktop helper state |

Storage overrides include `GUITAR_SONG_LIBRARY`, `GUITAR_RECORDINGS_ROOT`, `GUITAR_LESSONS`, `GUITAR_CHORD_PRACTICE`, `GUITAR_LOOPS_ROOT`, and `GUITAR_LESSON_BROWSER`. The web service and desktop helper must use the same bridge location.

- [Pi kiosk startup and recovery tools](tools/pi-kiosk/README.txt)
- [Mac Song Studio](tools/mac-song-studio/README.txt) — Upload/Edit desktop companion.
- [Mac backing-track tools](tools/mac-backing/README.txt). Demucs runs on the Mac to generate instrumental backing tracks for playback on the Pi.
- [Pi updater details](tools/chord-update/README.md)

## Checks

```bash
node tests/scales.test.cjs
node tests/fretboard-notes.test.cjs
node tests/chord-shapes.test.cjs
python3 -B tests/desktop-power.test.py
python3 tests/chord-installer.test.py
dotnet run --project tests/PdfChordChecks
dotnet run --project tests/ChordPracticeChecks
dotnet run --project tests/SongAnalysisChecks -- --report /tmp/song-analysis-report.json
dotnet run --project tests/LessonUrlChecks
```

The `*-ui.test.cjs` and `auto-follow.test.cjs` tests use Playwright. The desktop power tests simulate shutdown and screen blanking, and the chord detector tests use synthetic audio.

Additional checks for the current song-management and timing features:

```bash
node tests/bar-changes-engine.test.cjs
node tests/guitar-strum-timing.test.cjs
node tests/timing-adjustment.test.cjs
node tests/pdf-chord-alignment.test.cjs
node tests/reported-sync-regressions-ui.test.cjs
node tests/audio-output-settings-ui.test.cjs
python3 tests/mac-song-studio.test.py
python3 tests/mac-shared-edit-save.test.py
python3 tests/edit-save-progress.test.py
GPL_TEST_DOTNET=/path/to/dotnet python3 tests/song-studio-edit-api.test.py
```

The API check uses the compiled Debug application and temporary storage. UI checks include `song-notes-images-ui.test.cjs`, `song-lesson-links-ui.test.cjs`, `global-audio-settings.test.cjs` and `bar-changes-ui.test.cjs`; set `GPL_TEST_CHROME` to your local Chrome binary and make Playwright available through Node. Mac image conversion and password-terminal tests need macOS facilities.

Bar Changes separates Tempo and Changes with Time signature between them. Each value has 44px arrows on opposite sides. Tap changes by 1; holding repeats after 400 ms and accelerates to aligned steps of 5 after one second and 10 after two seconds. Release, cancellation, focus loss and page hiding stop the repeat, without an extra release click.

Change After a Bar uses a symmetric timing allowance of up to ±180 ms. At faster tempos and closely spaced eighth notes, the window narrows to stay below half the distance between expected strums. Results display the applied window alongside calibration and average offset. Standalone Strumming Timing and microphone attack sensitivity are unchanged.

Sync PDF displays correction errors inside its side panel instead of adding a third grid item that displaces the PDF. Manual slash-chord timeline corrections such as Fmaj7/G and C/G are accepted and retain their exact names. Supported slash chords also participate in automatic analysis, with pitch and bass evidence; automatic estimates still need review.

Playback controls use matching icons throughout the app, including restart, seek, play/pause and stop. Chord Match sits first in the song player row. Back arrows sit at the top left, including One Minute Changes; dialog close controls use a top-right X while preserving their save and discard actions.

Sync PDF corrections, skipped detections, repeated-bar positions, reading direction and Auto/Manual mode are saved in the Pi song library. Other browsers load the same settings when opening the song. Existing browser corrections migrate on first opening if no shared copy exists; refresh the other browser after editing. Manual recorded Follow cues are preserved.

The song player’s Chord Match icon starts practice directly with the configured microphone and normal playback countdown. Microphone setup stays in Settings → Audio. Song Notes shows personal bests and recent chord/timing scores; the final results popup offers Play again.

### Back up and restore Pi data

Open Song Studio’s **Backup** tab after connecting to the Pi. Exit the Pi app to the desktop, close its lesson browser, and stop recordings before backup or restore. **Back up Pi to Mac** saves a new verified archive to your chosen Mac folder. It includes songs and media, images, notes, cues, chord/rhythm analysis, PDF sync corrections, loops, practice results, lessons, settings, and Pi browser profiles (including local scores and preferences). Mac-browser data and custom storage outside the default Pi folders are excluded, as are caches, builds, logs, old backups and transient commands.

**Restore Mac backup to Pi** validates and stages an archive before merging its files into the Pi. Files absent from the archive remain; matching files are replaced with safety copies under `~/GuitarPracticeLab/backups/before-restore-*`. Restart the Pi afterward. Backups contain browser session data and should be kept private. They restore app data, not the operating system.

Song Studio 2.2.1 automatically opens a browser SSH tunnel after Connect. **Open Pi app** opens `http://127.0.0.1:5081/`; keep Song Studio running to keep the tunnel open. Quitting closes the app-owned tunnel. If an old Terminal tunnel already uses port 5081, stop it first with Ctrl+C, then choose **Reconnect browser**. Forwarding binds only to the Mac loopback interface.

Song Studio 2.2.2 adds **Preview** beside the saved-image selector in Edit. The resizable preview window fits each image and offers Previous/Next through saved images and pending uploads. Saved images load through the app’s browser tunnel; previews leave song data unchanged.

Chord analysis includes supported slash chords and compares pitch templates with a note-count-normalized score, so an extended chord does not win simply by containing more notes. A weak PDF progression preference helps ambiguous transitions without forcing exact sheet order; brief opening attack flicker is suppressed. Analysis remains an estimate and must be reviewed, especially over dense accompaniment. Existing estimates change only when Analyze Chords is run again; review PDF sync after reanalysis.

Analyzer regression checks cover six recordings across original, available backing and combined inputs, plus PDF-guided drafts, with reported-point checks, full-passage spans and twelve-key invariance checks. Brown Eyed Girl still has known opening/progression problems. The current goal is a useful automatic draft with manageable manual editing, without a fixed percentage requirement. Review audible progression/timing and edit effort across songs, preserve original results and manual corrections, and use lyric hints conservatively. Confidence scores and PDF-order similarity do not establish accuracy. The [practical review criteria](tools/chord-update/QUALITY.md) and [corpus instructions](tests/fixtures/song-analysis/README.md) describe regression review and optional independent measurements.

When a duration-matched backing track is attached, chord analysis combines its pitch evidence with the original to reduce vocal masking. If the backing is unavailable or invalid, it uses the original alone. Brief same-root suspensions (such as A–Asus4–A) have a lower transition penalty so smoothing does not automatically erase them.

After detecting audio changes, analysis uses the local PDF chord sequence to resolve identical pitch sets and weak suspension/added-tone alternatives. For example, C → Gsus4 → C on the sheet can clarify a weak G/Gsus4 detection and merge a false short fragment inside the Gsus4 section. Strongly different tones and distinct slash basses are preserved. A weak fragment of at most three analysis windows may merge into a neighboring chord when its audio fit is close and the PDF progression supports it. There is no blanket minimum chord duration: genuine short printed changes remain.

Offline analysis estimates a stable recording-wide tuning offset from the opening minute. A substantial concentrated offset (at least 20 cents) adjusts its pitch templates and bass interpretation without changing audio speed, sample positions, capo or playback. Small/unclear offsets leave standard-pitch analysis unchanged. Live microphone detection keeps its existing tuning behavior.

Dadd11 and madd11 are supported in timeline validation, analysis and diagrams, with the fifth optional for guitar voicings. Short added-fourth and sixth embellishments use a lower same-root transition penalty; strong bass-root evidence can support a chord when its third is masked. Testing on Linger recovers the intro alternations but does not establish reliable verse transcription; review is still required.

### Extraction substitutions

**Songs → Tools → Analyze → Analyze chords → Extraction rules** adds per-song manual replacements such as Dadd11 → D. **Save & apply** updates every occurrence in the current timelines and future analyses while retaining the original extracted names, chord times, and manual Follow cues. Removing a manual rule restores the source names without discarding unrelated timeline edits. Rules are saved on the Pi and shared between browsers.

When analyzing the **Simple** PDF, the app also compares chord rows with the regular PDF and infers consistent same-root simplifications automatically. These substitutions apply only to Simple analysis. The richer regular chord templates remain available during audio analysis; detected names are then simplified for the target sheet. Different roots, mismatched rows, and inconsistent mappings are not guessed. Linger's paired PDFs produce Dadd11 → D, A6 → A and Dsus2 → D. Automatic rules are listed read-only in Extraction rules; manual rules can override them. No second PDF import is required when the matching `-simple.pdf` is already beside the regular file in recordings.

## Editable PDF-guided analysis drafts

Songs → Tools → Analyze → Analyze chords now offers **Follow PDF order** (default) and the previous **Audio estimate**. The guided decoder follows printed chord occurrences while choosing times from the audio, rather than relabelling an already-fragmented timeline. Short, genuine printed changes remain possible. This is an editable estimate, especially when the sheet omits an intro/repeat or differs from the recording.

Reanalysis keeps a previous version. **Restore previous analysis** recovers it without clearing manual Follow cues or PDF sync data. An earlier manually corrected version is retained across repeated automatic runs; active extraction rules still apply. The restore endpoint checks the recording/PDF identity and rejects stale edits.

Song Studio **Edit → Prepare lyric hints → Save to Pi** generates optional word-timing hints on the Mac. Install the Pi updater first. The helper compares isolated-vocal CTC alignment with independent Whisper recognition, maps matching word chains to printed chord occurrences, and saves the hints without replacing the timeline. Models download on first use; no audio is sent to an external transcription service. On the Pi, use **Follow PDF order → Use saved lyric timing hints → Analyze chords**. The helper selects English or Hebrew from the printed lyrics. English retains its fixed-width mapping; Hebrew uses real word bounds in right-to-left order, a Hebrew CTC speech model and multilingual Whisper. First Hebrew use downloads additional local tools/models. Conflicting backwards PDF matches are excluded, and unreliable or repeated words may yield no hints. **Load lyric hints** also accepts the generated JSON manually. Hints bind to the exact recording and chord sequence; ordinary words provide soft guidance. Song Studio 2.3.3 also marks a section’s opening word when both recognizers agree on it. The guided decoder uses those section starts as timing boundaries and can repeat explicitly lyric-free Intro/Interlude/Instrumental/Solo sections until the next matched sung section. Older hints need preparing again to include section-start markers. If an opening cannot be recognized reliably, manual correction is still needed.

Checks include `analysis-drafts-api.test.py` (temporary library), `analysis-drafts-ui.test.cjs` (800×480 touch controls), the recording corpus with an additional PDF-guided pass, and `lyric-hints-recording-api.test.py` for locally generated hints and their actual audio. The lyric pipeline has been exercised with Brown Eyed Girl; no universal transcription accuracy is claimed. Manual review remains part of the workflow.

A saved Sync PDF correction establishes the forward continuation point, including corrections on locally added next-bar entries. Later compatible detections follow the printed sequence; a mismatch stays for review instead of jumping to another verse. Explicit later corrections take precedence.

When the PDF omits an instrumental opening, a manually matched first printed chord after explicitly skipped opening detections supplies a **marked PDF start**. Reanalysis in the Pi reader sends and preserves that mark. Keep **Follow PDF order** and the saved pitch shift when reanalyzing; a sheet already in the sounding key should not receive an extra capo transposition. Repeated held chords keep their printed position. If an automatic Main-PDF match is unresolved and recorded Follow cues exist, playback uses those saved cues for that section instead of freezing. Prior timelines and sync versions remain recoverable. These safeguards are covered by the reported Night Moves/Wanted regression fixtures; they do not establish complete-song timing accuracy.

### Riffs: PDF, images and editable tabs

Song Studio **Edit → Riffs → Save to Pi** uploads separate PDF, JPG/JPEG or PNG parts to the selected song and applies pending part removals. On the Pi, Song notes → Riffs lists all part titles with Play and Edit icons. Play opens the animation immediately. Edit opens the PDF preview, editable note draft, and a segment timeline with thin teal/amber edge lines and upward drag arrows underneath. The latest segment saves automatically; no mark or save-segment buttons are needed. The horizontal neck has its headstock on the left and sixth-string low E at the bottom. Notes animate against the song; playback and optional looping stay inside the saved A–B segment. Riff playback starts immediately without the song count-in. The play icon previews A–B before note review. Speed controls in the editor and animation views adjust playback from 0.5× to 1.25× while preserving pitch; notes follow the slowed audio. Current and next markers are filled and show their fret numbers. Short techniques leave a brief H/P/S/B gesture cue so they stay readable without holding up the following notes. Bends move the string and marker together; hammer-ons land a finger, pull-offs lift the preceding finger, and slides travel from the preceding fret when that note is available. These are visual technique cues; bend pitch/depth is not encoded in the note data.

The initial importer uses readable PDF tab numbers and six-line staff geometry. Beat positions are estimates from horizontal spacing, not exact recognition of notation rhythms, rests, ties or repeats. Review notes once, add/correct durations and techniques, then close Review to save. Scanned/image-only PDFs remain available as references but may require entering notes manually. Parts support standard six-string tuning in this version. Notes use quarter-beat positions with the first sounding note at beat 0; simultaneous notes share a beat. Imports, timing refreshes and saves subtract the same initial offset from all notes. On update startup, existing riffs are normalized once, preserving relative timing, note lengths, techniques, PDF highlights, tempo and A–B markers. Changed riff revisions increase to protect against stale edits; exact original song metadata is kept in `riff-origin-backups/<id>/song.json.before` inside each affected song folder. Already-zero and empty riffs remain unchanged. Main song PDFs, chord analysis, cues and notes are unchanged by riff editing.

**Text tabs:** use Song Studio → Edit → Riffs → **Paste tab…**, then **Save to Pi**, or **Paste tab…** directly in the Pi's Riffs list. Keep all six rows in high-e/B/G/D/A/low-E order and preserve spacing. Multi-digit frets, simultaneous notes, open strings, muted notes and common h/p/b/slide marks are read into editable notes. A reference PDF and per-note highlights are generated; the original text stays with the riff. Column spacing gives an estimated rhythm, so review timing and A–B before playing. Up to 100 groups of six strings, 50,000 text characters and 3,000 notes per riff. Existing PDF uploads remain available.

**Image imports:** Song Studio reads clear, straight six-string tab images locally with macOS Vision. It handles light gray staff lines, repeat marks and two-digit frets, keeps the original image inside a searchable reference PDF, and sends it to the Pi for the editable draft. Image limits are 20 MB and 60 megapixels per file, one image per riff. Unreadable images are saved as references with a warning; recognition and rhythm still need review.

**Edit existing text:** choose a saved riff in Song Studio → Edit → Riffs → **Edit tab…**, make corrections, click OK, then **Save to Pi**. Pi note/timing edits also update the saved text. Editing text keeps the same riff identity and segment, estimates new note timing and keeps a backup of the previous reference. Stale changes are rejected.

**Playback views:** the single subtle icon at the lower right of the riff player cycles **Fretboard → PDF / image → Text tab**, skipping unavailable versions. PDF/image shows the saved riff crop with zoom, pan, pages and note highlights. Text retains its six-string spacing. View changes preserve playback, speed, volume and A–B, and the chosen view stays with the riff during that session. Replay paints beat zero immediately while audio starts, so a short first note is not skipped by a delayed browser response. When playback reaches B with looping off, it returns to A and stays paused; the next press of Play starts again. Manual pause keeps the current position.

Each part stores its PDF, notes, tempo, beats per bar and A–B segment in the song library, so existing Pi-to-Mac backups include riffs automatically. Same-name identical PDF uploads are idempotent. A corrected image/PDF retry can repair an empty draft in place, preserving its ID, segment and tempo and backing up its previous reference. A different incoming file never replaces a riff that already has notes. Tests: `tests/RiffChecks`, `song-riffs-api.test.py`, `song-riffs-ui.test.cjs` and `mac-riffs.test.py`.

Riff segment controls use thin start/end lines and upward drag handles. Listen while adjusting the selection; the latest segment is saved automatically. Review notes displays one selected note with PDF highlighting and Previous/Next navigation. Add a note with the + icon above the PDF, then tap its position and edit its string, fret, beat, length and technique. PDF zoom supports +/−/Fit and drag navigation; crop-aware rendering respects the visible PDF crop.

### Horizontal Chord Focus and riff PDF editing

Chord Focus and riff animation share a realistic rosewood fretboard, maple headstock, chrome tuning posts and live metal strings/frets, with the headstock left and low E at the bottom. In Chord Focus, when the fret range changes, a short sideways pan moves along the neck; the headstock leaves the higher-fret view and an explicit range label appears. Reduced-motion preferences use a direct change. Riff animation fits the entire selected segment’s fret range and keeps the neck still through playback, rests and seeking; current and upcoming note markers animate within that fixed range. The tuner uses the same materials and left-hand headstock, with high E at the top and low E at the bottom. Its string buttons, alternate tunings, pitch feedback and tuning confirmation retain their existing behavior. Chord Focus dots show finger numbers from the same voicing as the chord diagram; fret positions stay on the neck and fret numbers remain above it. Saved alternate shapes use their own finger assignments. Chord Focus shows only the current voicing on the fretboard, with current and upcoming names retained in the lower chord cards; the duplicate upper labels, countdown strip and beat-caption row are omitted; previous/later chord cards and open-string zero markers are omitted. Saved alternate/preferred shapes and capo labels are respected. A thin vertical playhead uses a fixed path from the same left fretboard edge to the right, independent of chord shape or muted strings. During playback it reads the media clock each animation frame; bar resets jump directly to the start instead of animating backwards. It uses the active bar timing. It restarts at each bar, including for held chords. The shape changes at saved chord boundaries, including mid-bar changes, while the sweep continues on the bar grid without a second reset. Without saved tempo/meter it falls back to the chord interval. Playback speed selectors are available in PDF, Chord Focus and reader controls and share the pitch-preserving speed setting.

Where valid saved word hints can be linked to a lyric line in the PDF, that line appears above the guitar. PDF fragments on the same visual row are joined. The saved PDF/chord timeline supplies display coverage between reliable word anchors; word-aligned cues take priority, and instrumental PDF sections show no lyric fallback. This display does not alter chord extraction or manual corrections. Existing prepared hints can be reused without rerunning preparation.

Both riff PDF viewers support Fit, zoom buttons, touch pinch, and dragging inside the view. Review displays one note with a PDF glyph highlight, previous/next navigation, and editable beat/string/fret/length/technique fields. Use the plus icon above the PDF, then tap a printed note to add it. Closing Review saves changes; there is no review-confirmation checkbox. Note positions are stored with new drafts; older drafts receive positions only when their complete string/fret sequence matches the read-only extraction, otherwise a PDF tap locates the selected note. Riff and animation volume controls share the app's saved song volume.

The tab importer supports six-string guitar. Five-string bass tab identified as B E A D G produces an explanation rather than incorrectly mapping its strings to a guitar. No saved notes are overwritten by read-only target extraction.

Song Studio 2.4.2 refreshes the song revision when only unrelated Pi fields changed and its original notes/lesson link still match. Actual note/link conflicts retain the Pi overwrite protection. App and ZIP filenames remain stable.

### Warm-up and fitness

Library and Warm-up & Fitness exercise catalogues use finger and drag scrolling. All exercises stay in the continuous list; swiping does not select an exercise or reset its timer. Previous/Next exercise actions remain, and keep the selected item in view. The Practice menu can scroll when its content exceeds the available height. The routine plan and lesson song picker also support finger scrolling.

Open **Practice → Warm-up & fitness**, then choose **Before playing**, **Without weights**, or **With weights** directly. All Practice categories share a compact category bar, a divider and a content heading. Free practice is its own selectable group; its timer appears only when that group is selected. The exercise page contains only the selected group; use the top-left Back icon to return to these choices. Each exercise includes realistic start/movement demonstrations with position labels (tap to enlarge), instructions, a suggested starting amount, and technique notes. Previous/next controls follow the group order. The exercise list uses the available height and scrolls directly under a finger; browsing keeps the current exercise and timer unchanged. Movement and rest timers are optional; selecting another exercise resets the timer. The last selected exercise is remembered in that browser. The exercise and routine views use landscape layouts, including on phones; portrait screens show a rotation prompt. All instructions and illustrations work offline; only external source links need internet access.

Before playing now offers 16 warm-up choices, grouped into whole-body, arms/wrists, hands/fingers, optional stretches and gentle guitar playing. Choose a few movements rather than completing the entire catalogue. The cross-body shoulder and overhead triceps stretches are optional after warming up. Each exercise has its own realistic illustration, movement labels, instructions and source link. The short playing warm-up starts with easy movement and progresses to gentle guitar coordination. Fitness options cover chair rises, wall press-ups, calf raises, light curls, and supported wrist movements. Start unloaded and build gradually; the guide is general exercise information rather than injury treatment. Guidance links cite BAPAM, NHS and Mass General.

### Generated practice routines

Open **Practice → Routines → Build a routine**, choose **5–60 minutes** and a focus: balanced practice, chord changes, rhythm, notes/scales, or song preparation. The generator uses a short warm-up, focused skill blocks and song application; longer sessions include 30-second recovery breaks. Short routines use fewer drill types, chord changes use one-minute rounds, and other concentration blocks stay short. The displayed block times include breaks and add up to the chosen duration. Plans explain the aim of every activity and open the existing exercise. They are structured starting suggestions, not an assessment of your playing.

The routine timer pauses at the end of each block. Use Next to move on when ready. An active routine keeps a footer visible inside each exercise: current block, timer, Previous, Play/Pause, Next and a list button for the plan. Next opens the following activity with its timer paused; recovery blocks return to the plan. When an exercise is opened from the routine, its outer Back arrow returns to the plan while retaining position and time. Opening any exercise from the regular Practice menu keeps normal Back navigation, even when a saved routine is still active. The routine footer appears only on activities opened from the routine. Exercise dialogs keep their own Back/close actions. Finish ends the routine; outside a routine, Back works normally. Opening an exercise does not start microphone capture or playback. Plans and timer state are stored in that browser. A routine already running can be replaced by Generate routine.

Song Studio 2.4.3 handles small chord-sequence differences between the Mac and Pi PDF text extractors during lyric preparation. It maps only chord occurrences that are unambiguous across all best sequence alignments, preserves the Pi occurrence indexes after gaps, and skips ambiguous repeated chords. Large disagreements produce no position hints instead of guessing. The 117-versus-118 entry failure is covered by a mapper fixture; the original failed processing job was no longer available for a full-track replay.

While riff animation or selected-part preview owns playback, the underlying song view keeps its chord, lyric, clock, playhead and PDF position still. Closing the riff player or stopping its preview refreshes the paused song view to the latest audio position. Ordinary song playback restores the normal visual updates.

Riff and reference-image zoom views hide scrollbar chrome while retaining drag/pinch navigation. Enlarged single-bar PDF crops are accepted based on six evenly spaced strings; thick barlines count once and a crop edge does not add an empty measure. Empty drafts from older extractor versions retry when opened in Edit; existing notes and manual edits are kept. Note timing is still estimated and remains editable.

For already-imported riffs with stale automatic timing, **Refresh PDF timing** re-reads beat positions and lengths only when the PDF has the same string/fret sequence. It keeps the selected tempo, A–B markers, techniques and manually placed PDF highlights, and refuses to replace added/changed note sequences. The status warns when notes extend beyond B; the user can adjust that marker while keeping tempo.

The Song library and exercise browser use continuous finger scrolling. Search and library actions remain fixed, and the library retains its browsing position when reopened or resized. Search resets to the first matching song.

Opening **Songs** from the main menu always shows the library list first. Selecting a song opens it paused; playback and its optional count-in begin only when Play is pressed. The most recent **Chord Focus / PDF View** choice is remembered on that browser across song selections and page reloads. Songs without a chord timeline display their PDF without clearing the saved view choice.

Guitar voicing checks also allow six-tone ninth chords with an added slash bass to omit the perfect fifth, while requiring the named bass, root, third, seventh and ninth. This supplies Em9/A without changing the saved chord label. All 16 distinct chords in Give A Little Bit’s PDF and saved timeline have pitch-checked shapes.

Song Studio 2.4.4 shares chord-row recognition between printed-lyric extraction and word-to-chord mapping, including minor added-eleventh slash chords. Extended symbols no longer cause neighboring supported chords to disappear. Too few reliable lyric matches completes as a no-change result; it does not upload empty hints or erase prior hints/chord edits. The voice/word confidence checks remain conservative.

The Mac Edit view checks the selected song’s saved lyric hints through the browser tunnel: saved/current with word count, not prepared, needs preparing again, or unavailable. It refreshes after preparation and reconnecting; selecting a song only reads status. No-current-hint responses from older Pi versions remain supported.

Upload options: **Prepare lyric hints** reuses the backing-creation vocals on the Mac and saves usable hints before chord analysis. **Sync PDF after analysis** asks the Pi to prepare and save PDF alignment using the shared browser matcher. Existing manual PDF matches are retained. Both options start selected and can be disabled independently; Sync PDF requires import and analysis. Install the matching Pi update (including its Node.js runtime).

List scrolling handles both touch pointers and mouse-style input from Pi displays. Drag directly over list text or buttons; a drag release does not activate the row. Short taps retain their normal actions.
