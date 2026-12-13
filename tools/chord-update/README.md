# Chord analysis and practice update

Analyzer changes use [practical cross-track review](QUALITY.md); numerical comparisons are optional. Lyric assistance remains experimental, with known Brown Eyed Girl errors still under investigation.

Run `bash tools/chord-update/install.sh` on the Pi from the repository root.
The installer also works from the standalone update ZIP's extracted directory.
It supports the current Pi source version copied into this repository, and repeat
installation of the same update. Unexpected source changes stop installation
before overwriting app files.

The standalone Mac `.command` launcher must sit next to
`GuitarLab-Chord-Update.zip`. It transfers the update and runs the Pi installer.
SSH authentication is shared across transfer/install so the Pi SSH password is
normally needed once. Sudo may separately request the Pi password. No password
is stored. Keep the Pi and Mac on the same network; don't disconnect power while
installation is running.

The install backs up the changed/new files and the previous published app
under `~/GuitarPracticeLab/backups/chord-shapes-*`. It builds before stopping the
service and restores the previous source/deployment if startup fails. The song
library, recordings, notes and cues stay in their existing directories.

After installing, close and reopen the kiosk browser to load updated scripts.
Tap an underlined chord or **Chords**, then choose **Standard E A D G B E** if that
matches the guitar. Other tuning hides diagrams. Use Previous/Next to browse
positions; the last selected shape and capo choice are saved per song in that
browser. Frets are relative to the capo. This does not transpose chord names.

Detection requires a text PDF. Scanned PDFs, split glyphs, embedded chord images,
and some font encodings need manual chord lookup; OCR is not included. Unknown
chord spellings show an explicit message rather than an invented diagram.

Follow turns on automatically on every playback start/resume when the song has
saved cues. Manual Follow off and manual PDF navigation still work during the
current playback. A new Play action turns it back on. Songs without cues stay off.

To build a single-file Mac installer, run:
`python3 tools/chord-update/build-update.py /path/to/output`
Then double-click `Update Guitar Practice Lab.command`. It contains the complete
update payload; no separate ZIP needs to be downloaded. This updates either the
original Pi source or the previous chord-popup version, while rejecting unknown
local edits. Reopen the Pi browser after installation.

The cumulative update now includes **Practice → 1 Minute Changes**. A connected
Pi microphone and ALSA capture permissions are needed. Confirm standard tuning
with no capo; use headphones and a quiet room. Completed sixty-second results
save on the Pi under `~/GuitarPracticeLab/chord-practice`, outside publishing.
Detection is experimental and must be checked against your real guitar/microphone.
Synthetic tests and a full simulated capture round passed; real Pi microphone
accuracy has not been measured in this session.

Lessons update: restart the Pi once after this installer finishes. It adds a
standard desktop autostart entry for the lesson-browser helper. The helper opens
lesson sites in a dedicated Chromium window; its **← Practice** tab contains a
large Return button. Existing kiosk startup scripts are unchanged. Closing the
lesson browser reveals the original app window. On a Mac, close the ordinary
lesson popup to return. Saved links and per-song lesson URLs stay on the Pi.

Save a lesson without a keyboard: browse to the actual lesson in the Pi lesson
browser, tap its **← Practice** tab, then **Save current lesson**. The preview
shows the current lesson title and address. Tap **Return to Practice** to return
to the app; the link appears in Lessons → Saved lessons. Saving again preserves
existing notes and titles without duplicating the link. Restart the Pi once after
installing this update. This capture feature runs only in the dedicated Pi lesson
browser, using a small extension with tabs/storage permissions; it remembers tab
titles and addresses for the current browser session, without reading page content,
cookies or passwords. Ordinary Mac lesson popups still use manual link entry.

Practice now includes **Follow the Notes** and **Play Along**. Both offer all
12 keys in major and minor pentatonic scales, with a standard-tuning fretboard
and root-note markers. Follow the Notes has ascending, descending and up/down
sequences, a four-beat count-in, tempo controls, optional reference notes and
manual stepping. Targets advance on the beat; these exercises do not use the
microphone or score accuracy. Play Along offers a generated root/fifth groove
that follows the selected key, attached song-library backing tracks, or an
audio file selected on the current device (not uploaded). Imported recordings
are not analysed or transposed: choose their matching scale/key yourself.
Volume, mute, pause, reset and recording looping work without a keyboard.
Playback pauses when the page is hidden. Recording tempo remains unchanged.

Checks: `node tests/scales.test.cjs` and the Playwright touchscreen/audio test
`node tests/scale-practice-ui.test.cjs`. UI tests use a generated WAV and a
fixture library; real Pi speaker playback has not been verified here.

**Practice → Fretboard Map** shows five fret positions at a time, from open
strings through fret 24. Tap notes for reference sounds and string/fret details;
highlight a pitch class, include sharps/flats, filter major/minor pentatonic
scales, or switch note names to intervals relative to the selected root.
Scale filters include their accidentals automatically. **Find the Note** hides
labels, asks for a note available in the current fret range and scale, accepts
any matching octave, and counts correct answers and taps for the current quiz.
Correct answers advance after a short delay; Skip does not affect the score.
Changing range/filter chooses a new question. Quiz scores are not persisted.
These are tap-based exercises with reference audio, not microphone recognition.
Use standard tuning with no capo. Volume/mute and a touch Help dialog are included.

Checks: `node tests/fretboard-notes.test.cjs` validates all keys, filters and fret
ranges; `node tests/fretboard-map-ui.test.cjs` tests touchscreen navigation,
filters, quiz feedback, score and layout in an isolated browser.

Auto PDF Follow preview: Songs → Tools → Analyze → Analyze chords, then Sync PDF. Review uncertain sections or tap a printed chord to correct a section, then Use Auto PDF Follow. Tools → Playback → PDF follow switches back to Manual recorded follow. Bar-start/rhythm edits apply live. Re-sync after PDF, chord-timeline or alternate-chord edits. Sync is stored in this browser; recorded cues are unchanged.

Import can find a uniquely named original MP3 in recordings and offers capo selection plus automatic chord/rhythm analysis. Unidentified meter defaults to 4/4. Existing audio, manual chord corrections and saved rhythm are preserved on reimport.

The song control panel includes an Auto PDF checkbox (off = recorded Manual Follow). Sync PDF can clear a section correction or all PDF sync corrections without deleting Follow cues. Library refreshes when opened, including songs imported from Mac Song Studio.

Analyze chords now defaults to Follow PDF order. The previous Audio estimate remains selectable. Restore previous analysis recovers an earlier version; manually corrected versions survive repeated automatic drafts. Song Studio 2.4.6 → Edit → Prepare lyric hints (English / Hebrew) saves optional hints without replacing the timeline. Then use Analyze chords on the Pi. Load lyric hints can import a prepared JSON file manually. Review and edit estimated times; word hints are not exact chord-change boundaries.

Song Studio uploads can now request server-side Sync PDF after chord analysis. This update installs Node.js for the Pi-side runner, which uses the same JavaScript matcher and storage identity as the browser. Automatic preparation creates a new Auto PDF setup only when that identity has no saved setup; existing anchors, skips, repeats and follow mode are retained. The Mac can also prepare lyric hints from its already-separated vocals before analysis. These are separate upload checkboxes.

PDF version selection is remembered separately for each song in the Pi browser.
Main, Simple and Auto PDF choices survive reopening and browser reloads; delayed
Simple discovery restores the saved choice without changing the audio track.
An unavailable saved version falls back to the opened sheet.

Sync PDF editing now shows horizontal/vertical scrollbars and supports mouse-style
Pi touch dragging as well as native touch. Dragging over a printed chord pans
without saving it; a deliberate tap still saves the match. Wheel and scrollbar
navigation remain available. The alternate chord chooser includes Previous/count/
Next shape browsing; Use this chord saves the exact previewed voicing. Chord Focus
uses the displayed PDF's shape preference, including Auto versions, and updates
when the shape changes while paused. Chords and vocals/backing actions have a
spaced divider. Exercise list paging arrows are paired together above the list.

Exercise list pages now fill the available height with complete measured rows
and section headings. The former three-choice cap and vertical centering have
been removed; arrow paging and exercise/timer selection stay independent.

A saved first-PDF match following explicitly skipped opening detections is now
kept when reanalyzing on the Pi. The printed verse cannot be consumed during
that ignored instrumental lead-in; the ordinary analyzer path is unchanged
without a marked start. Invalid/impossible starts do not replace saved analysis.
Held detections reuse their printed position, and repeated printed holds do
not block the next distinct chord. If an automatic position is unresolved on
the main PDF, the reader can continue with its existing recorded Follow cues
instead of freezing; the review action stays available. Original timelines
and prior sync identities remain recoverable.

Audio settings keeps speaker selection, microphone timing, the pulse and fine
adjustment visible together in landscape. Instructions are available through
the small info button. The same layout is used in Songs and global settings.

Generated lyric text can now fill an empty saved lyric source, with recording
identity/revision checks. Existing text is retained atomically. This text is
editable in Song Studio; saving it does not create verified timing hints or
modify chord/PDF sync. The response advertises support so older Pi builds
cannot silently overwrite a manual source when receiving automatic text.

Temporary Auto PDF analysis accepts the same −12…+12 shift range as saved
song analysis. This lets Song Studio compensate lower guitar tunings before
rendering a new sheet, while keeping the recording unchanged. The analyzer's
feature extraction and decoding are unchanged by this range-validation update.

Riffs now start their first sounding note at beat 0 on import, timing refresh
and save. On first startup the same uniform shift is applied to every existing
riff that starts after zero. Relative spacing, lengths, techniques, highlights,
BPM and A–B markers are retained. Changed riff revisions increase; stale edits
are rejected. Exact pre-migration metadata is stored under each song's
`riff-origin-backups/<id>/song.json.before` (not indexed as another song).
Repeated startups leave corrected and empty riffs alone.

Pasted six-line guitar tabs can now create riffs alongside uploaded PDFs.
The importer preserves the source text, builds a landscape reference PDF,
and supplies editable notes/highlights starting at beat 0. Column-based timing
is an estimate. Supports up to ten groups, frets 0–24, x, h/p/b and slides.
The Pi Riffs list has Paste tab…; Song Studio 2.4.31 queues pasted tabs for
the shared Save to Pi action, acknowledging successful parts individually.

Four original guitar photos add amber acoustic, seafoam electric, cherry
semi-hollow and cobalt electric backgrounds across the app. Guitar photo
screensaver cycles in that order every 25 seconds with a 1.2-second opacity
crossfade, after decoding the next photo. Rotation stops on wake, hidden
documents and other saver styles. Reduced-motion disables drift and fading.
PDFs and live guitar neck diagrams retain their existing teaching surfaces.

UPS monitoring: a header battery control shows an approximate charge estimate;
tap for charge/discharge/idle, voltage, current and power. The read-only INA219
reader uses bus 1/address 0x41 and the Waveshare 3S 10 mΩ shunt. Readings are
cached for five seconds. Missing hardware stays hidden; a lost connection
after detection is shown and retried. The percentage is a voltage estimate,
not a fuel gauge. This feature does not switch power or shut the Pi down.
The updater installs python3-smbus; enable GPIO I²C separately if needed.

Battery display: the rounded button contains only the charge number inside
the gauge, with a bolt when charging. Details retain the approximate percentage.
The song controls arrow sits at the next-bar top-right in PDF mode, and above
the guitar at the top-right in Chord Focus. The existing layouts remain intact.

Compact arrow follow-up: 28 × 24 CSS pixels, with a smaller
chevron and visible separation above chord progress in the PDF view.

Song tools placement: expanded PDF controls sit below the chord bars, followed
by a six-pixel gap before the PDF. In Chord Focus the tools sit below the arrow
and lyric heading, immediately above the guitar. Collapsing removes the tool row.

Low-battery protection: Settings → Power now stores an enabled switch and a 5–50% threshold on the Pi (default: on, 15%). Three consecutive low discharging samples start a 120-second countdown managed by the server, with a modal warning above the screen saver. Charging, recovery, missing/stale readings or disabling protection cancel it. Cancel shutdown suppresses that discharge episode. Expiry uses the existing desktop-session poweroff bridge, with session/replay protection and error reporting. Simulated timing, API and browser tests never execute a real shutdown.

Power threshold selection uses up/down buttons in 1% steps, with a read-only percentage and disabled end stops at 5% and 50%; no text entry or on-screen keyboard is needed.

Chord Focus current/next lyric preview now preserves the PDF row identity when applying supplied wording. Partial transcripts cannot skip a printed lyric line or insert an unrelated source line into the next-row preview. Checked against copied Wonderful Tonight frames at 1:17 and 1:21; saved lyrics, PDF sync and chord timing are unchanged.

Power now offers optional idle shutdown: 5–180 minutes in one-minute up/down steps, default off / 30 minutes / battery only. Choose battery only or always (including charger). The dedicated desktop input watcher and all-player playback check combine with app interaction and generated playback reports. The final two minutes show a warning; interaction/playback cancels it. Unknown desktop state blocks shutdown, and unknown battery state blocks battery-only mode. Restart the Pi once after this update so the desktop helper publishes the new idle state. Low-battery protection remains independent. Tests simulate time and shutdown, with no actual poweroff.

All external links in the Pi app now use the dedicated normal browser profile and its ← Practice return tab, including Warm-up/Fitness reference links and window.open calls. No external link opens a new fullscreen kiosk tab. Tested with the actual exercise source link and simulated separate-browser API; no external website was opened during automated tests.

Chord Focus now gives an available PDF position priority for both current and next lyrics, including during reliable but sparse word-timing cues. This prevents a later word anchor from briefly replacing the next printed line. Reproduced the Wild World 1:35–1:41 video sequence before the fix; the corrected replay and earlier Wonderful Tonight sequence both pass. No song data or timing was changed.

Idle shutdown recovery: transient missing battery/desktop samples no longer reset the full inactivity period. Short gaps retain the countdown while blocking shutdown until fresh status returns; a gap of 15 seconds cancels the warning without pretending that the user interacted. Desktop timestamps tolerate the writer’s finer clock precision. Idle status now includes its last check, observed idle seconds and an explicit waiting/paused reason. Regression tests include recurring missing samples throughout both idle time and the warning.

## Editable riff tabs and shared battery position

Readable riff PDF imports now also save six-string tab text. Existing riffs
expose text from their saved notes without re-extracting or reanalyzing songs.
Both Song Studio and the Pi edit the same riff ID with revision checks.
Pi PDF note/timing edits update tab text; accepting unchanged text preserves
exact timing and highlights. Changed text renders a new tab PDF and estimated
notes, keeps A–B and tempo, and retains the previous PDF as a backup. Image-only
scans still need manual notes or supplied tab. Battery controls are the final
header item across views, and their dialog links directly to Power settings.

Battery header spacing correction: preserve the existing right-side action
groups when the battery is last, including hidden/active practice timer
badges, warm-up guidance, lesson actions and routine totals.

## Display brightness in Power settings

The brightness slider adjusts a supported Linux display backlight immediately
and saves its base percentage separately from pending shutdown options. Optional
battery dimming reduces that base by a chosen 1–90% at 20% battery or below,
after three fresh low readings. Charging or recovery to 23% restores the base;
a 5% minimum and hysteresis prevent a dark screen or percentage flicker.
Missing battery readings retain an existing dim level. Dimming works even when
low-battery shutdown is disabled. The Pi owns monitoring across view changes.
Unsupported backlights are reported without interfering with shutdown settings.

Power settings now groups display brightness, low-battery shutdown and idle
shutdown into three full-width rows with horizontal separators, fitting the
800×480 Pi screen. Slider and shutdown behavior are unchanged.

Open Esus4 now prefers 022200 with separate fingers 2, 3 and 4 on the A,
D and G strings, and open low E, B and high E, matching the supplied diagram.

Added preferred G/D xx0433 and xx0787, plus A/D xx0655, matching the supplied
diagrams. Each uses an open D bass and muted low E/A; the lower G/D and A/D
forms use a two-string barre, and the higher G/D uses separate fingers.

Emadd11/A now prefers the open x02000 voicing. Added-note names accept Add,
add or ADD consistently in the chord-shape viewer (including EmAdd11/A).
The open A bass, minor third G and added A are retained; no seventh is implied.

Riff imports now recognize pale gray staff rules, including the light six-line
style used in screenshot tabs. Retrying a corrected PDF/image conversion with
the same riff name may repair an empty draft in place. Existing notes and
concurrent edits remain protected; identity, segment, tempo and the previous
reference PDF are preserved. Song Studio 2.4.37 also filters repeat-bar stubs
from image recognition and invalidates its earlier recognition cache.

Riff playback now offers Fretboard, PDF / image and Text tab views. Only
available references are listed. The PDF/image option uses the saved riff
crop, never the song's full PDF, with zoom, touch pan and page navigation.
Playback follows note highlights and pages when positions are available.
Switching views preserves playback, speed, A–B and volume. Text tab is
read-only here; editing remains in Edit tab. The chosen view stays with
that riff for the current session.

Riff view control: one subtle overlapping-sheets icon at the lower right,
above the volume controls, cycles Fretboard → PDF / image → Text tab,
skipping unavailable views. It shares the existing status row and adds no
header row. Its tooltip describes the current and next view. Playback and
the selected segment stay unchanged.

Song controls: Tools is now beside Chords inside the expanded controls,
with no duplicate header button. The original-vocals/backing icon sits
immediately left of Chord Match in the lower playback bar and stays
available with controls collapsed, in PDF and Chord Focus views.

Riff replay now paints its reset position before starting audio, and follows
the audio clock while playback startup is pending. A delayed browser play
response no longer leaves the previous ending note on screen or skips short
opening notes. Animation and PDF highlights share this fix. An older start
request cannot stop a newer playback session. No saved notes or timing are
modified. Regression checks cover a half-beat opening at 92.1 BPM with a
500 ms delayed play response, in both animation and cropped PDF modes.

When riff playback finishes with looping off, the player returns to the
saved segment start and stays paused. Its clock, seek position and note
highlights reset together, ready for the next press of Play. Manual pause
keeps its position; looping continues to repeat the selected segment.

Song library favourites and ordering: tap the star to set or unset a
favourite. Choose A–Z or Recently played; favourites always sort first.
Only actual song/riff audio playback records play history. All preferences
and the last order are saved on the Pi, separately from song.json, so
notes, lyrics, timelines and Mac edit revisions are unaffected. Backups
include the preferences; deleting a song removes its play/favourite file.

Library row spacing: favourite stars retain a 36 px touch target, with a
clear gap before the song title. Compact rows fit five complete songs at
800 × 480, including two-line titles; search, sort, Open and full-page
navigation remain available without scrolling the dialog frame.

Battery status dialog: use its own compact content layout on the song
screen, preventing the reader’s general dialog grid from stretching and
overlapping voltage, current, power and explanatory text. Other app views
keep the same status layout and direct Power settings button.

Battery charge display: apply the optional per-device load correction from
`ups-calibration.json` in the lesson-browser settings folder, then smooth
short voltage fluctuations with a 45-second filter and rounding dead band.
The measured calibration is not shipped as a universal battery profile.
The file contains `resistanceOhms` (0–1.5) and ISO `measuredAt`; install it
before restarting the service. `GUITAR_UPS_CALIBRATION` can override its path.
Missing/invalid files fall back to the voltage estimate. This improves the
plug/unplug display rather than measuring actual remaining capacity. Raw
voltage/current/state and shutdown/dimming inputs remain unchanged. A low
reading is displayed immediately; gaps over two minutes reset the filter.

Charging indicator: near-zero current uses separate 40 mA entry / 15 mA
exit thresholds and three distinct readings before changing the displayed
charging/idle state. Clear current changes of 100 mA or more respond
immediately. This prevents flicker around the original 30 mA boundary.
The raw state and battery-protection decisions remain unchanged. The bolt
shows charging current; it does not assert physical adapter presence or
full charge. Monitoring loss still removes the bolt immediately.

Optional full-charge reference: `fullVoltage` (12.0–12.8 V) and ISO
`fullMeasuredAt` establish the device's measured charge-complete endpoint.
Values without a valid measurement time fall back to 12.6 V. Record the
reference from a verified charge-complete setup, not from the latest
maximum percentage. It maps the corrected voltage from 9 V to the saved
endpoint; intermediate values remain voltage estimates, not capacity tests.
The BAT connector is switched: remove the Pi/display load with the UPS
output still ON for a no-load check. Switching OFF makes BAT fall to zero
and cannot reveal cell voltage. The device calibration remains separate
from updates; raw low-battery protection and dimming are unchanged.

Chord Focus: the numbers inside fretted dots now use the chord diagram's
finger assignments (1–4), rather than the fret positions. Neck positions,
fret headings, barre and muted-string markings are preserved. Fingering
changes also refresh a cached drawing when the fret positions are identical.
Playback timing and saved chord analyses are unchanged.

Exit to Desktop now uses the session-bound desktop HTTP action, matching
Sleep and Shut down. The helper terminates only Chromium using the kiosk
profile, preserving lesson and normal browser windows. The kiosk wrapper
no longer opens an interactive server circuit just for its desktop button;
its controls therefore survive a web-service restart. The template Reload
bar stays hidden even while styles are unavailable. Request failures remain
inline and retryable. Restart the desktop helper after installing this update
(or restart the Pi once) to activate the new exit action.

### Finger scrolling for lists

The song library and Warm-up & Fitness catalogue now use continuous native
finger scrolling in place of their up/down paging buttons. The library retains
five complete rows at 800 × 480, search, favourite-first sorting and its browsing
position when reopened. Practice can scroll on shorter screens. Routine plans
and the lesson song picker were also checked with real browser touch gestures.
Swiping across choices does not open a song, toggle a favourite, select an
exercise or restart the active exercise timer. This is a browser-assets update;
reopen the Pi app browser after installation.

### Pi drag-scrolling fallback

Lists now handle pointer drags directly, including displays that expose a finger
as mouse input. The shared handler covers song/exercise lists, Practice, routine
plans and lesson lists/pickers, with short momentum and drag-release click
suppression. True touch drags also work across row buttons, including transfer
of their implicit pointer capture. Scrollbars and mouse wheels remain usable.
