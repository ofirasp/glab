GUITAR LAB SONG STUDIO — MAC APP

1. Open Guitar Lab Song Studio.app. Enter the Pi login (default: ofiras@glab.local) and password, then press Connect. Leave the password blank if your SSH key works. Save password is optional; when enabled it uses macOS Keychain and retries the connection next launch. Otherwise the password stays in memory for this session.
2. The main window has Upload, Edit and Backup tabs.
3. Upload: paste a YouTube / YouTube Music URL and enter the required song title. Add… selects an optional Main PDF, then becomes Add Simple…; the single × clears both selections. Without Main, an Auto PDF is generated. Click Create & Send to Pi. Existing backing-track preparation and import options remain available.
4. Edit: the app loads the songs actually on the connected Pi. Choose a song, change its practice notes and lesson URL, optionally Add images, then Save to Pi. To remove an image, select it in the saved-images list and press Remove image, then Save to Pi. Clear pending cancels pending uploads and removals before saving. PNG, JPEG, HEIC and WebP files are converted to JPEG (long edge up to 2400 pixels). Uploads are limited to 8 MB per converted image and 30 images per song.
5. Install the accompanying Pi update first. On the Pi open Song notes. Notes includes the title, lesson link and notes. Images shows the uploaded images with Previous / Next navigation, without scrolling the dialog.
6. Refresh reloads the library. Unsaved edits prompt before changing songs or refreshing. A song changed on the Pi after loading must be refreshed before saving. Notes and links may be saved before a later image fails; successfully uploaded images are removed from the pending list so you can retry those left.

The filenames are exactly:
  Song name.pdf
  Song name-original.mp3
  Song name-backing.mp3

Import into the Pi song library and Analyze chords and rhythm are on by default. Capo is the pitch shift used for chord analysis. An unclear time signature defaults to 4/4. Open Library on the Pi to see the imported song. Use the current Pi app update so Library refreshes after imports from the Mac.

The app remembers the Pi login. Save password stores an opted-in password securely in macOS Keychain; unchecking it removes the remembered login. The password is passed in memory through a private terminal channel, the same SSH method as Terminal, not command-line arguments or a password file. You may reuse it for more jobs during the same app session.

Names already present on the Pi are not replaced unless Replace matching files is enabled. Replacements keep recovery copies in:
  ~/GuitarPracticeLab/recordings/.song-studio-backups/
When the original audio changes, the Pi resets old timing/analysis as usual. Existing manual chord corrections and rhythm are kept when that original is unchanged.

If import or analysis cannot finish, sent files remain in the Pi recordings folder and the app reports what needs attention. Show details opens the processing log. Cancel stops processing; finished Mac files are kept.

Mac copies:
  ~/Documents/Codex/GuitarPracticeLabAudio/
Audio tools and models are reused from:
  ~/Documents/Codex/GuitarPracticeLabTools/

This build is for the current Mac. It uses the existing Python 3.11/3.12 and FFmpeg installation. First-time vocal-tool/model setup can download several hundred MB. No live YouTube download or real Pi transfer was performed while testing this update; the file preparation, private password channel, remote import and recovery behavior were tested with local fixtures.

Earlier release notes (current Edit actions use the shared Save to Pi footer)

Backup / Restore (2.2)
Connect normally, then choose Backup. Stop recording/playback, exit the Pi app to
Desktop and close the lesson browser before either operation. Keep them closed.
Back up Pi to Mac creates a new verified .tar.gz archive in your chosen folder.
It includes GuitarPracticeLab data (songs, PDFs, audio, images, cues, analysis,
PDF sync, loops, practice results, lessons and settings) and the Pi Chromium
profiles, including local scores/preferences and browser sessions. Mac-browser
local data and data stored in custom locations outside these roots are excluded.
Caches, builds, logs, updater backups and transient command queues are excluded.
Restore accepts these archives, checks paths, stages the files, then merges them
into the Pi home folder. Matching files are replaced; extra Pi files are kept.
Replaced files are retained under GuitarPracticeLab/backups/before-restore-*.
Restart the Pi after restoring. This is a data backup, not an SD-card OS image.
Backup files contain browser session data; keep them private.

Browser tunnel (2.2.1)
After a successful Connect, Song Studio opens a loopback-only SSH tunnel from
127.0.0.1:5081 on the Mac to 127.0.0.1:5080 on the Pi. Click Open Pi app to browse.
Keep Song Studio running; quitting it closes its tunnel. Upload, Edit and Backup
use separate jobs and do not stop the browser tunnel. Reconnect browser retries
a disconnected tunnel. If port 5081 is occupied by your old Terminal tunnel,
stop that command with Ctrl+C first. The app will not kill another tunnel.

Image previews (2.2.2)
In Edit, select a song and a saved image, then choose Preview. A resizable window
shows the full image fitted to the window, with Previous/Next navigation through
saved images (sorted by name) and pending local uploads. Saved images use the
browser tunnel; keep it connected. Previewing does not change or upload images.

Song Studio 2.3.3 — lyric timing hints (English / Hebrew)
Install the matching Pi updater first. In Edit, select a song with an original MP3 and click Prepare lyric hints (English / Hebrew). The Mac reads the song/PDF from the Pi, separates vocals, and compares independent recognition with supplied-text alignment. First use downloads local speech models; processing takes several minutes. Audio is processed on this Mac.
Only matching word chains are sent as timing hints. The current chord timeline, manual edits, notes, images and Follow cues are not replaced. On the Pi, open Songs → Tools → Analyze → Analyze chords, choose Follow PDF order, leave Use saved lyric timing hints checked, and Analyze. Restore previous analysis recovers the prior draft/manual version. Audio estimate remains available.
Lyric hints are optional and approximate; repeated choruses, unrecognized words and instrumental sections fall back to PDF/audio guidance. The lyric helper supports English fixed-width layouts and Hebrew text PDFs with right-to-left word positions. Hebrew uses separate local XLS-R and multilingual Whisper models, downloaded on first use. Scanned PDF images require readable text before lyric preparation. If the layout cannot be mapped or there are too few matching words, keep the PDF-guided result and edit it manually. Hints are bound to the recording hash and printed chord sequence, and are ignored after incompatible changes. No accuracy percentage is claimed.

Section timing: matching opening words now carry section-start markers. The matching Pi update can repeat a lyric-free instrumental PDF section until the next reliably matched sung section. Prepare older hints again to add these markers. Ordinary words remain approximate guidance; uncertain recognition still needs manual correction.

Song Studio 2.4 — riff PDF parts
Edit → Riffs → Add PDFs → Save to Pi. Each PDF becomes a separate riff part for the selected song. Up to 40 parts per song, 20 MB and 10 pages per PDF. Saved riff parts can be removed from this tab.
On the Pi: Song notes → Riffs. Refresh the list if the song was already open, review the imported frets and estimated beats, then drag the start/end handles on the track. The last segment saves automatically. Play previews the segment; Animation opens the guitar. The local riff player stays inside this segment and can loop it. PDFs with scanned tab images may need manual note entry. Riffs are included in normal library backups.

2.4.1: PDF-only riff uploads. The Pi rasterizes unusually large PDF pages at a bounded size. Binary uploads use an explicit content type; errors preserve the Pi explanation. Crop PDFs in Preview and save a separate PDF before uploading a riff excerpt. Image-only PDFs still need manual note entry.

Song Studio 2.4.3: lyric preparation tolerates small differences in PDF chord extraction. Missing or ambiguous occurrences are skipped rather than crashing or shifting later hints. Word timings remain suggestions to review. Replace the existing app with the stable-named Guitar Lab Song Studio.app and retry Prepare lyric hints after an earlier failed job.

Song Studio 2.4.4: chord-only PDF rows containing extended symbols such as Emadd11/A stay out of the supplied lyric text, and their neighboring supported chords remain available for word-to-chord mapping. The same row recognizer is used by alignment and mapping. Confidence and repeated-occurrence checks are unchanged. A completed check with too few safe matches reports that no new hints were saved; existing Pi hints and chord edits remain unchanged instead of showing a traceback. Replace the existing app using the stable filename, then prepare lyrics again.

Song Studio 2.4.5: Edit shows the selected song’s saved lyric-hint status above Prepare lyric hints. Green means current hints are saved on the Pi, with their matched-word count. Not prepared means no hints have been saved; needs preparing again means the recording/PDF no longer matches the saved hints. Unavailable checks are labeled explicitly. The indicator refreshes on selection, library refresh, reconnection and after preparation, without changing notes or starting preparation. The accompanying Pi update distinguishes outdated hints; older Pi versions can still report whether current hints exist.

Song Studio 2.4.6: automatic Hebrew/English selection, Hebrew speech alignment checked against independent Hebrew recognition, proportional RTL PDF word-to-chord mapping, and Hebrew lyric display direction. The English model and matching thresholds are retained. Lines with conflicting timing/PDF order are excluded rather than reordered. No new hints are saved when the evidence is insufficient.

Song Studio 2.4.7: Upload has separate Prepare lyric hints and Sync PDF after analysis checkboxes, both selected initially. Lyric preparation runs on the Mac after backing creation and library import, reusing the same separated vocals; it saves usable hints before Pi chord analysis. Sync PDF then runs on the Pi using the same matcher as the browser, saves PDF alignment for the imported song, and retains existing manual sync marks. Turn either option off to skip it. Sync PDF requires import and chord analysis; lyric hints require import. Install the matching Pi update first; it installs the local sync runtime. Uncertain matches remain editable in Sync PDF.

Song Studio 2.4.8: enter the required Song title under the YouTube URL, then Add the main PDF and optionally Add Simple. Local PDF filenames do not change the title. Files sent to the Pi are [title].pdf, [title]-simple.pdf (when added), [title]-original.mp3 and [title]-backing.mp3. The app checks for a matching title before audio preparation and asks before replacement; replaced files and metadata are backed up. The simple PDF stays paired with the same library song.

PDF upload: enter the song title, then optionally use Add… for the main PDF. The same button becomes Add Simple… for an optional second sheet. The × beside it clears both choices. Without a supplied main PDF, Song Studio generates an Auto PDF from the audio and recognized lyrics before importing. Auto PDF needs the matching Pi updater, supports recordings up to 15 minutes, uses a basic major/minor chord draft and may take several extra minutes. Review its words, chords and timings. The PDFs and both MP3s use the typed title. Existing titles require replacement confirmation and are backed up.

Upload displays an overall estimated percentage. Edit → Delete song… permanently removes that song's library folder and its related recordings on the Pi after confirmation; shared files used by another song are kept. Existing backup archives and files saved on the Mac are not removed.

Song Studio 2.4.11: Upload and Edit now include Lyrics…. Paste lyrics into the editor or load an RTF/TXT file. English and Hebrew wording, punctuation, line breaks and stanza breaks are retained. The text is kept as a local draft per Pi/song title and copied beside the Mac upload files. For a generated Auto PDF, the supplied words replace speech-recognized wording and are aligned to the vocals; timings and chords are still drafts. For Prepare lyric hints, independent speech recognition still checks the timings, and only unambiguous matches to printed PDF words can become hints. If supplied text produces fewer usable matches than the current prepared hints, the existing hints are kept. Expand repeated verses/choruses in full instead of writing an ellipsis. A blank lyrics editor keeps the existing automatic workflow. Loading text alone does not change anything on the Pi.

Song Studio 2.4.12: supplied lyrics are now saved as text with the song on the Pi during upload, Edit → Save to Pi and Prepare lyric hints, even if speech alignment finds no reliable hints. Chord Focus prefers that exact wording and next line at matching synced PDF positions. Unmatched text retains the PDF display. A blank editor clears the supplied source only when you explicitly chose/cleared it; songs without a chosen source keep their saved text. Existing Mac drafts can be sent without re-uploading audio: select the song in Edit and use Save to Pi. The matching Pi updater is required. Saved text is included in whole-library backup and song deletion.

Song Studio 2.4.13: the connection screen includes Save password (off initially). After a successful login, a selected password is kept in macOS Keychain; only the target and opt-in flag go in preferences. Future launches try that connection without showing the form. Missing/unavailable credentials or a failed automatic connection restore the form for correction. Unchecking Save password removes the remembered login. SSH-key logins can also be remembered without storing a password. No password is written to logs or the app's configuration files.

Pi reader: Auto PDF is now labeled Auto scroll. Mark here and Cues appear only when Auto scroll is unchecked. Scrolling resumes automatically on Play; manual PDF browsing is available while paused. The separate Follow and Resume controls are no longer displayed. Saved cue positions and PDF sync corrections are retained.

Pi app updates (2.4.14)
Use Update Pi app at the top of Song Studio. It installs the newest generated
Update Guitar Practice Lab.command or GuitarLab-Update.zip beside the Mac app,
one folder above it, or in the original update folder. A bundled update is used
when those files are unavailable. Future updates written to that same folder
are picked up automatically. Option-click the button to choose a different
update command or ZIP; that choice is remembered.
The existing Pi login is reused for SSH and administrator authorization; Save
password stores it securely in macOS Keychain for subsequent launches. No
password is written into the update file, process arguments, logs or Pi files,
and no password-free administrator rule is installed. SSH-key connections also
work when the Pi already allows the required administrator commands.
Song Studio verifies the update, sends it to the Pi, runs the existing backup
and recovery installer, and checks that the app responds before reporting
success. Progress appears below. Keep Song Studio open until it finishes, then
reload the Pi browser. Songs and saved practice data are retained.

Edit PDF versions and Save options (2.4.15)
In Edit, select the song and open PDFs. Add / replace uploads a Main or Simple
sheet independently of its audio. Uploading the same PDF keeps its edits. A
different Main PDF resets its detected chord timeline; review analysis and PDF
sync afterward. A changed Simple sheet resets only its Simple chord edits.
Previous PDFs and metadata are retained in the song's pdf-backups folder.
The Edit footer now has Prepare lyric hints and Generate Auto PDF checkboxes.
Save to Pi saves notes, images and supplied lyrics, then runs only the checked
options. There is no separate Prepare lyric hints again button in Edit.
Generate Auto PDF uses the saved chord timeline, including manual corrections,
and supplied lyrics (or recognition if none were supplied). It does not rerun
chord detection. It saves a separate Auto PDF version on the Pi and a Mac draft
in GuitarPracticeLabTools/exports. Choose Auto PDF from the song's PDF version
menu on the Pi after refreshing the library. Main and Simple sheets stay.
Lyric and PDF generation runs on this Mac and can take several minutes. If
hint preparation fails, checked Auto PDF generation can still proceed; failures
are reported without discarding saved notes, supplied lyrics or old hints.
The confirmation button inside the lyrics text window is now labelled OK.

Clean Auto PDF layout (2.4.16)
Newly generated Auto PDFs contain the song title, chords and lyrics without
uncertainty underlines, draft badges/notices or the Hebrew draft footer. Blank
stanza spacers and empty chord rows are omitted. Lyric line breaks and the
chord/timing data are retained. Regenerate an existing Auto PDF using Edit →
Generate Auto PDF → Save to Pi to apply the new appearance.

Pi update availability (2.4.17)
Update Pi app has a circular-arrows icon and appears only when the newest local
Pi updater differs from the running Pi build and is newer. Song Studio checks
after connection, after installing an update, when returning to the app and
every 30 seconds while connected. A connection error does not announce a new
update. Changes limited to the Mac app do not require a Pi update. Pi versions
from before update tracking need one update to record their installed build.

Shared Edit save and song titles (2.4.18)
Notes & images, PDFs and Riffs share the same Prepare lyric hints / Generate
Auto PDF / Save to Pi footer. Added riff PDFs and marked riff removals are
pending until Save to Pi. Clear pending undoes those pending riff selections.
Save applies notes, supplied lyrics, images and riff changes before running
the checked optional processing. Completed riff uploads/removals are removed
from the pending list individually, so retries keep unfinished work.
The song title at the top of Edit is editable and saved with Save to Pi.
Renaming preserves files, audio, riff settings, manual chords and PDF version
links. Main/Simple/Auto versions use the same displayed song title. Automatic
versions keep their internal filename marker but no longer add -auto to the
displayed title. Paired PDF versions occupy one song row in both Mac and Pi
libraries; Auto PDF remains available in the Pi's PDF version selector.
Unpaired sheets and ambiguous duplicate mains remain visible for review.

Pi reader toolbar (2.4.18)
Auto scroll and zoom appear only in PDF view, ordered Auto scroll, minus,
percentage, plus. Chords and the Original/Backing switch use icons at the
right, immediately before the rhythm-controls divider. The singer icon is
crossed out when Backing is selected. Accessible names and hover descriptions
identify both actions. Track switching retains playback position.

Overall Edit save progress (2.4.19)
Save to Pi now shows a percentage from the start, covering connection, song
details, acknowledged image/riff changes and the checked lyric/Auto PDF steps.
File progress is weighted by selected file sizes; processing progress follows
tool output within the overall save. Percentages are marked estimated and
never go backward. Only a completed save reaches 100%; failures retain the
last progress and keep unfinished riff files pending for retry.

Continuous Auto PDF spacing (2.4.20)
Generated Auto PDFs now trim unused page-bottom margins and the next page's
top margin before being saved. Their physical PDF page dimensions match the
compact content, so the Pi's continuous reader does not add large blank gaps
at page boundaries. Chords, lyrics and their horizontal positions are kept.
Regenerate an existing Auto PDF with Save to Pi to apply this layout change.

Current Pi reader and Audio settings (2.4.25)
Main/Simple/Auto PDF selection is remembered per song in the browser. The Sync
PDF editor supports both drag navigation and scrollbars. Alternate chord shapes
can be browsed with Previous/Next; playback uses the selected previewed shape.
A marked first-PDF start is retained and sent when reanalyzing through the Pi
reader, so an omitted instrumental intro does not consume the verse sequence.
Unresolved automatic positions on Main can use existing recorded Follow cues.
Audio settings fits its speaker output, microphone, pulse, fine adjustment and
actions together on the Pi landscape display. Open the small info button for
instructions. Refresh after connecting a Bluetooth speaker and use Test sound.

Editable generated lyrics (2.4.26)
When no saved/supplied text exists, Auto PDF and lyric-hint processing save the
recognized words as the song's lyrics. This also works when too few timing
hints are reliable. Existing saved text and manual local drafts are retained.
Open Edit → Lyrics… to correct the words, press OK, then Save to Pi. With no
local draft, the editor first loads saved text from the Pi. Existing older
songs without stored text need generation/preparation once to fill it.
Install the matching Pi update first. Automatic saves check the recording and
atomically fill only an empty text source; an older Pi is never allowed to
ignore that protection. Chord timelines and PDF sync are unchanged.

Signed upload capo / tuning (2.4.27)
The upload popup supports negative tuning compensation as well as capo frets.
Choose −1 for a guitar tuned half a step down, −2 for a whole step down, or a
positive capo fret. Standard/no shift is the default. This is the recorded
pitch relative to the written guitar shapes, not a song-key selector or a
playback transposition. Drop D is a separate per-string tuning.
The chosen value is sent before temporary chord analysis and Auto PDF layout,
then reused for the imported sheet's analysis. With −1, a recorded D-flat chord
is written as a D shape. Install the matching Pi update before uploading.
PDFs already generated keep their printed names until regenerated; changing
a playback/analyze setting alone does not rewrite a saved PDF.

Fresh upload form after completion (2.4.28)
After the upload worker completes successfully, URL, title and both PDF choices
clear. Capo/tuning returns to Standard and Replace matching files turns off.
The lyrics button returns to the empty next-song state; the uploaded song's
saved lyric draft is kept. Processing option checkboxes, the completion message
and Show Mac files remain. Errors, cancellation and other jobs keep the form.
This is a Mac-only change and requires no additional Pi update.

Edit refresh after upload (2.4.29)
Upload/import acknowledgements no longer change the song selected in Edit.
This keeps the visible fields and their saved baseline together, preventing
a false Discard unsaved edits warning after uploading and pressing Refresh.
Real unsaved titles, notes, images and riff changes still require confirmation.
Normal Edit save acknowledgements continue to update the selected song.
This is a Mac-only fix; it does not require an additional Pi update.

Beat-zero riffs (2.4.30)
The bundled Pi update starts the first riff note at beat 0 for new and existing
riffs. Install using Update Pi app; the migration runs when the updated app
starts. It preserves tempo, A–B, durations, techniques and highlights and keeps
recovery copies of changed metadata. Already-normalized riffs are unchanged.

Text riff tabs (2.4.31)
Edit → Riffs → Paste tab… accepts six-line text tabs (high e, B, G, D, A,
low E), alongside Add PDFs…. Name the riff, paste with its original spacing,
then Save to Pi. Pending text tabs clear only after their save is acknowledged.
The Pi creates a reference tab PDF and editable notes with highlights. Timing
is estimated from columns, starts at beat 0, and can be reviewed like PDF riffs.
The Pi Riffs list also offers Paste tab… directly. Up to 10 six-string groups
per pasted riff; frets 0–24, muted x, hammer/pull/slide and bend marks supported.

Guitar photo gallery (2.4.32)
The bundled Pi update includes four guitar backgrounds across app views.
Settings → Screen Saver → Guitar photo rotates them every 25 seconds,
fading out the old photo while fading in the next. Install with Update Pi app.

UPS monitoring (2.4.33)
The bundled Pi update adds a battery button when a Waveshare UPS Module 3S is
detected. Tap for charging/battery status, voltage, current and power. Charge
percentage is approximate. Hardware testing verified battery operation and
charging before integration. Install using Update Pi app.

Battery and controls polish (2.4.34)
The Pi battery button now shows the number inside its fill, and a bolt only
while charging. Song PDF controls open from the next-bar upper-right corner.
Chord Focus controls open from above the guitar at the upper-right corner.
The existing PDF, guitar and playback layout is retained. Install using Update Pi app.

Editable riff tabs (2.4.35)
Edit → Riffs → Add PDFs → Save to Pi extracts the readable guitar notes and
stores an editable six-string tab with each PDF. Select a saved riff and use
Edit tab… → OK → Save to Pi to update that riff without duplicating it.
Pi Song notes → Riffs → Edit → Edit tab edits the same text. Existing PDF
riffs also expose tab from their saved notes; no audio analysis is repeated.
The PDF note/timing editor remains available. Saving its edits updates tab
text. Leaving text unchanged preserves precise note timing, lengths and
PDF highlights. Changing text generates a fresh tab PDF and estimated note
timing, retaining A–B, tempo and the riff ID; the prior PDF is backed up.
Scans without readable note numbers cannot be converted automatically:
paste tab or enter the notes on the Pi first. Tabs support up to 100 groups,
240 columns per line and 50,000 characters. Stale edits are rejected.
The Pi battery button is the last header item in every app view; its status
dialog includes Power settings, without returning to the main screen.

Riff JPG/PNG imports (2.4.36)
Mac Edit → Riffs → Add files… accepts PDF, JPG, JPEG and PNG together.
Save to Pi reads image tab numbers locally with macOS Vision. No cloud
recognition, new Pi OCR package or extra sign-in is required. Crop clearly
around a straight, printed six-string tab. The original image is retained
inside a searchable reference PDF; the Pi prepares editable text tab and
notes using the usual riff workflow. Review recognition and estimated timing
on the Pi, or choose Edit tab… on the Mac after saving. Handwritten, skewed or
unclear images may require corrections or pasted tab. Unreadable images are
saved for manual note entry and show a warning. Limits: 20 MB per input,
60 megapixels before downsampling, one image per riff, 40 parts per song.
Recognized references are cached locally for byte-identical upload retries.

Light-gray tab recognition (2.4.37)
Printed gray staff rules and repeat-bar fragments are handled during image
recognition. Retry the original image with Add files… then Save to Pi after
updating the Pi. An existing empty draft with the same name is repaired in
place, retaining its identity, segment and tempo, with its previous reference
backed up. Riffs with notes are never replaced by a different incoming file.
The recognition cache is versioned so earlier failed results are not reused.

IMPORT FROM ICLOUD
Use iCloud Songs → Import from iCloud on the connection screen or Upload tab. Choose a
song folder directly inside iCloud Drive/Guitar Lab/Import. Use an existing
Guitar Lab library. The folder name is the title. Include one MP3 and
optionally chords.pdf, simple.pdf, backing.mp3 and UTF-8 lyrics.txt.
The shared library receives the supplied files, with lyrics in Notes.
Originals are kept. Sync on your phone after iCloud finishes uploading.
Import from one device at a time. The YouTube-to-Pi workflow is unchanged.

Keep the app open through import or reprocessing. Both use local HTDemucs
vocal separation and the Pi chord and rhythm algorithms. Supplied backing
tracks are kept. Use selectable PDF text and UTF-8 lyrics.txt in performance
order, including repeats. Scanned pages cannot supply chord positions.
Mobile uses shorter audio segments and English vocal alignment. Where word
timing is unavailable, the player can follow printed rows using chord times.
The Mac uses Song Studio's lyric tools and can generate a missing sheet.
It needs .NET 10, Node, Python and the Song Studio audio tools.
The finished package must fit within 512 MiB. Existing songs are left alone.

Managing shared songs
On mobile, open Songs and tap ••• beside a shared song. On Mac, open
iCloud Songs and choose a song from the list. Reprocess reads the saved
package and replaces the same library entry. It requires original audio.
Supplied backing tracks are kept. Reprocessing uses the packaged files,
so changes made later in Import are not picked up.

Remove song requires confirmation. Devices running these versions drop
the entry on the next sync. Mac 2.4.46 and mobile build 34 queue removal
of the matching Pi song when Song Studio connects. A newer Pi edit blocks
automatic deletion. Review it in Edit. Earlier cloud-only removals remain
cloud-only. The Import folder is unchanged.
Previous packages are kept under Guitar Lab/Recovery as ID-based ZIPs.
Wait for sync to finish before changing a song on another device.

2.4.48 — Connect Song Studio to the Pi. iCloud Songs → Sync requests an
immediate check. The connected relay also checks automatically. New mobile
and Mac imports are copied as processed packages. No analysis or audio
conversion runs. Matching IDs are skipped. A conflicting title or audio
hash is reported for review instead of creating a second song. Existing
Pi songs are not replaced by this import. Refresh the Pi Library to view.

2.4.49 — Chord and start-time corrections
Install the matching Pi update and mobile build 36 or later. In the player
open Song Notes → Edit chords & timing. Select a change, edit its name or
start in seconds, and save. Main and simple sheets have separate timelines.
The most recent saved timeline for each sheet wins, even after working
offline. Keep device clocks automatic. Sync before starting another edit.
Audio processing and device-specific playback latency settings are unchanged.

2.4.50 — Bar corrections
Install the matching Pi update before syncing. Bar timing uses a separate timestamp from chord changes. The last rhythm edit wins for the recording.
