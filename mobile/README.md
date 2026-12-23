# Guitar Lab Mobile

Standalone iPhone/iPad app, with Android planned.
Home follows the Pi layout. Songs opens the scrollable offline library. Tools opens
Guitar tuner, Metronome, Fretboard Map and Find the Note. Lessons opens
saved HTTPS song lesson links online. Practice opens warm-ups and fitness,
routines, chord drills, notes and scales, rhythm exercises and a free practice timer.
Back returns to the previous menu. One-minute results and free practice totals
stay on the device. Scales can use generated backing or a local audio file.
The build uses Python 3 and pack-practice.py to bundle the shared exercise
pages and artwork offline. Run mobile/practice-check.cjs with Node, Playwright
and Chrome for layout, routine navigation and simulated microphone checks.
The metronome uses four beats per bar with a first-beat accent, 40–220 BPM,
and stops when leaving the screen or sending the app to the background. Choose Tuner to open the offline guitar tuner. It uses the Pi's live
tuning controller, neck renderer, artwork and six presets with the native
iOS microphone. Opening Tuner starts listening. Tap a string for manual
mode or to recheck a confirmed string. Back stops capture and
returns to the previous screen. The Pi microphone script supplies tuning tables and
note names only. Mobile replaces the network adapter before use.
 Touch answers and browser
reference tones are enabled. Find the Note supports opt-in native iOS microphone
capture. Play one note at a time. Pitch detection runs locally and sends
frequency readings to the quiz. Headphones help avoid speaker bleed.
Run `dotnet run --project mobile/PitchChecks` to test synthetic notes and noise.
The browser checks simulate the microphone bridge. Verify permission, real
guitar response and Silent mode playback on the phone.
The app ID is provisional. Intel simulator build verified. Real guitar validation is pending.

## Mobile practice layouts

One Minute Changes, Change after a Bar and Strumming Timing use responsive
phone and tablet screens. Setup stays separate from the live exercise. Tap a
chord card to select its root, type and shape; Back retains the selection without
an extra confirmation button. Recent pairs is on both chord exercise setup pages.
Timing, Audio and chord selection each have their own page. During a round,
Pause/Resume freezes the exercise clock and scoring; Stop ends the unfinished round.
Existing microphone detection, saved history and strumming patterns are retained.

Tuner stays in Tools, starts listening automatically and keeps its wooden guitar
neck, frets and strings. Its tuning, automatic-string mode and reference tone are
under the tuning row. Back leaves that settings page before leaving the tuner.
Portrait Chord Focus uses larger lyrics with more space between lines and a
scrollable lyric area above the fretboard.

Fretboard Map and Find the Note show the wooden fretboard with their essential
actions. The Settings icon opens separate display, notes/scales and sound pages.
Back retains those choices. Find the Note offers Tap notes and Play guitar;
opening Settings pauses microphone answers and returning resumes the selected
input mode. Note hit areas, scoring, reference tones and native pitch detection
still use the shared controllers. Pi pages are unchanged by these mobile layouts.

Run `node mobile/check.cjs` from the repository root with Playwright and Chrome
available to exercise the packaged web content offline at eight viewport sizes.
This browser check does not exercise MAUI or iOS audio.

Open [GuitarLab.Mobile.code-workspace](GuitarLab.Mobile.code-workspace) in VS Code.
The workspace includes this folder and the existing Pi app source for reference.
Both belong to the same Git repository: <https://github.com/ofirasp/glab>.
VS Code Source Control uses that repository's existing `origin` connection.

## Shared song data

Choose the same writable cloud folder on each device at first launch or in **Settings → Cloud folder**.
The app creates `GuitarLab/library.json` there. Selecting GuitarLab itself or a legacy library with a catalog reuses it.
Place one subfolder per song inside the library folder. **Songs → Import** uses that location automatically.
Song sync runs on connection, entering Songs and returning to it from the background. Allow the provider time to download files.

Each installation writes a separate `Practice/<writer>.json` snapshot. Scores merge by session,
routines by ID (including deletion markers), and preferences by their latest change. The app checks on launch,
foreground and opening Practice. Folder changes leave the old library intact and share local practice data with the
new folder. Folder permissions, live sessions and microphone calibration remain local. Existing installations automatically use their saved song folder for practice sync.

The version 1 library uses library.json and Songs/<id>.zip packages made by
pack-library.py from verified Pi snapshots. Imports check SHA-256 before
switching the active revision in Documents/SongCache. The importer also
accepts loose song files at the folder root. Song Studio 2.4.38 checks the connected Pi about every 20 seconds while the
browser tunnel is running. The Mac publishes new and updated Pi packages to
the shared folder. Sync does not propagate deletions.

Shared song notes and favorite stars travel both ways. Each client writes
its own Edits/<writer>.json file. Edit times are UTC milliseconds, compared
separately per field and song. Writer ID breaks ties. Keep device clocks
synchronized. The Mac infers Pi edits from changed values and the song or
library-use modification time, so multiple changes between polls may share
the time of a later save. The phone queues edits locally until the folder
is available. My notes, preferred shapes, capo and zoom remain local.
The relay requires the Mac to be awake and connected. iCloud transfers
may take longer than one poll. Reopen an active song to load updated media.

Expand the sheet toolbar and tap Chords to browse or look up a chord.
Tap a detected chord directly on the PDF for alternate shapes, capo and
replacement choices. Unindexed scans support manual lookup only.

Tap a title to open its sheet. Use the microphone icon for original or
backing audio, drag the time slider to seek, or set A and B for a practice loop.
The PDF scrolls continuously. Follow uses the Pi's continuous chord positions
and alignment when available, with saved cues as a fallback. Chord Focus opens
the Pi fretboard with lyrics extracted from the PDF. PDF View returns to the sheet.
The chevron opens the PDF selector, count-in toggle, loop and sheet controls.
Main and Auto PDF share one library entry when their stems and recordings match.
The five-second count-in can be skipped or cancelled.
The three transport shortcuts restart the track and move five seconds backward or forward.
In portrait, Chord Focus shows extra lyric lines above a shorter fretboard.

Notes pauses playback and opens in reading mode. Edit opens the keyboard for
personal notes. Images displays offline attachments with pan and zoom. Riffs
opens saved tabs with page navigation and looped song excerpts. Use the
top-right selector for PDF, Animate, Notes or Text tab. Animate and Notes
require extracted notes. Text tab appears when the riff has saved tab text.
The selection is remembered per riff. Switching views keeps audio running. The Pi remains
the source for the original notes, images and riff definitions.

Chord Match sits beside the backing switch and listens locally when enabled.
Use headphones. The app resamples input to 16 kHz for the Pi ChordDetector,
checks the detected name against the timeline and colors matched segments.
Pausing ends matching. Validate microphone routing and scoring with a real guitar.
Run dotnet run --project mobile/PitchChecks to check generated notes and chords. Playback keeps the screen awake. Editing cues and publishing
changes back to the Pi are outside this build.

## Planned implementation

- .NET MAUI HybridWebView for the existing HTML/CSS/JavaScript screens.
- BlazorWebView where reusable Razor components are appropriate.
- Extract portable C# song, timing and editing logic into shared libraries.
- Replace Pi HTTP calls with local mobile services; offline playback must not
  depend on a running Pi or Mac.
- Platform-specific audio and microphone services, with visuals following the
  audio clock; verify timing on real devices.
- iCloud Drive access on iPhone/iPad and Google Drive access on Android, behind
  a common storage interface with downloaded local copies.
- Preserve song IDs, revisions, manual corrections and the portable library format.
- Keep cloud providers independent: iCloud and Google Drive do not automatically
  synchronise with each other.

Song Studio on Mac remains the preparation tool for YouTube imports, backing
audio and heavy processing. Its planned destinations are Pi, iCloud and Google
Drive, with separate completion status. Existing Pi functionality stays in its
current project; mobile work starts in this folder.

## Development setup

Use VS Code with Microsoft's .NET MAUI, C# Dev Kit and C# extensions.
The workspace also recommends GitHub Pull Requests for optional GitHub UI tools.
Git fetch/push authentication is separate from signing into that extension.

A runnable project requires a supported .NET SDK and matching MAUI workloads.
iOS builds additionally require a compatible Xcode installation and Apple
signing setup; Android builds require the Android SDK and supported Java tools.
Those toolchains and extension activation must be verified before claiming a
mobile build is ready. Do not upgrade or retarget the Pi project as part of this
workspace setup.

Before implementing the complete app, validate audio/animation synchronisation,
microphone capture, PDF rendering and offline cloud-folder access on devices.

## Intel Mac simulator

Use Xcode 26.0.1 with iOS 26.0 Universal Simulator and a .NET 10 SDK with
the maui-ios workload. Run from the repository root. Set DOTNET to the path
of the workload-enabled executable if the default SDK is different.
Keep build output outside synced Documents folders because Finder metadata
can prevent code signing.

```sh
bash mobile/build-intel-simulator.sh
```

The script stages sources in a temporary directory, verifies the executable
and signature, and prints the app path. With one iOS 26 simulator booted,
pass that path to `xcrun simctl install booted "$app"` then run
`xcrun simctl launch booted com.ofirasp.guitarlab`.

This build targets Intel simulators only. It cannot be installed on a physical device.

## Import from an existing iCloud library (build 30)

In Files or Finder, open iCloud Drive → Guitar Lab → Import. Add one
folder per song. The folder name becomes its title. Wait for all source
files to finish syncing before importing. Example layout:

    Guitar Lab/
      library.json
      Songs/
      Import/
        Artist - Title/
          song.mp3
          chords.pdf
          lyrics.txt
          simple.pdf
          backing.mp3

Only the MP3 is required. The main MP3, main PDF and UTF-8 text file
may have other names. Use the exact names simple.pdf and backing.mp3
for the alternate tracks. A simple PDF needs a main PDF. Keep the total
under 500 MiB and the lyrics under 256,000 bytes. Lyrics populate shared
Notes and remain in the package.

Without a main PDF, mobile builds a selectable Auto PDF from analyzed chords
and optional lyrics. Hebrew lyrics run right to left. Instrumental sections
show chord rows. Reprocess regenerates mobile drafts in the same song while
preserving supplied PDFs. To add a sheet to a previously imported audio-only
song, choose Reprocess on the song's menu.

Keep the app open through import or reprocessing. Both use local Spleeter two-stem
vocal separation with moderate playback suppression and the Pi chord and rhythm algorithms. Supplied backing
tracks are kept. Use selectable PDF text and UTF-8 lyrics.txt in performance
order, including repeats. Scanned pages cannot supply chord positions.
On physical iPhones and iPads, import and reprocess align English or Hebrew
lines to the isolated vocal track offline. Use one line per phrase. Hebrew
matching ignores vowel marks and bracketed section headers while preserving
the original display text. With no supplied text, the app looks for selectable
Hebrew lines below chords in the main PDF. For mixed languages, use the
dominant language throughout the supplied lyrics. Review line timing after
processing, especially for ad-libs and long instrumental passages. Existing
Hebrew timing is retained if a new alignment lacks sufficient evidence.
The Intel simulator uses its separate timing estimator.

### Offline models

On device, both paths use Spleeter. Moderate suppression only changes the
backing mix. Alignment uses the original isolated vocals. ASCII English
retains Speech.mlmodelc. Hebrew and lyrics containing non-ASCII letters use
Omnilingual INT8 on iOS 17 and later. On iOS 16 or for unsupported alphabets,
existing timing is retained and a new sheet can use estimated positions.
Other languages have not been validated. No models download at runtime.

The compiled models are local build inputs under App/Models, excluded from
Git. Keep Speech.mlmodelc from the existing English export. For Spleeter,
use the Deezer 2stems checkpoint (model.index and model.data files). Run
the extraction in a TensorFlow environment, then conversion with PyTorch
and coremltools in the same scratch directory:

    python /path/to/mobile/models/spleeter.py extract ./model
    python /path/to/mobile/models/spleeter.py convert
    xcrun coremlcompiler compile Spleeter.mlpackage /path/to/mobile/App/Models

Copy OmniASR_CTC_300M_int8.mlmodelc and vocabulary.json from
[aoiandroid's Core ML conversion](https://huggingface.co/aoiandroid/omniASR_CTC_300M_int8_CoreML/tree/996a669842bf7096171f166b807c928fe67bc7a9)
into App/Models. Rename vocabulary.json to omni-vocabulary.json.
The bundle excludes the former Separate and Hebrew models.

Run `dotnet run --project LyricChecks` from mobile. For the Hebrew Omni
round trip, append `-- lyrics.txt scores.f32 vocals.s16 omni`. Supply one
sung line per row, 16 kHz mono signed 16-bit vocals and one float32 row
per 20 ms in HebrewLetters order with blank last. The default three-file
mode tests legacy 32-column logits.
The Mac uses Song Studio's lyric tools and can generate a missing sheet.
It needs .NET 10, Node, Python and the Song Studio audio tools.
The finished package must fit within 512 MiB. Existing songs are left alone.

On iPhone or iPad, open Songs, connect the Guitar Lab root with the folder
icon, then tap Import, select a song folder and tap Import song. On Mac,
choose iCloud Songs → Import from iCloud on the connection screen or Upload tab and
select the song folder. Import once, then sync the other devices. Wait
for iCloud to finish syncing before publishing from another device.
Same-title imports are refused. Originals stay in Import. The Pi relay
exports Pi packages and exchanges edits for songs it knows. It does not
create new Pi songs from the cloud catalog.

Cross-platform fixture test on the development Mac:
    bash tools/mac-song-studio/import-check/run.sh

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

### Guitar Lab Pro on iOS

Free includes warm-ups and chord exercises, scales in C, G and A, preset strumming, 10-minute generated routines, one saved routine, seven days of score history, both demos and two personal songs per library. Pro unlocks every key, custom strumming, 5–60 minute generated routines, all retained score history, unlimited personal songs and saved routines, sharing and importing routines and sharing the displayed PDF. Free users can share score images without a routine link. Removing a personal song frees its slot. Free users can edit or delete their routine and create another. Importing routines requires Pro. When Pro expires, users with more than the Free allowance choose two personal songs and one saved routine to keep active. Other items stay saved and can be removed. Removing an active item frees a spot. Renewing Pro unlocks everything still saved. The import limit applies to new songs and copies, including folder imports. It does not block reprocessing an existing song.

Configure both auto-renewable subscriptions in one Guitar Lab Pro group at the same service level in App Store Connect. Set the storefront prices there. Plans.swift checks each product's billing period and uses StoreKit display prices.

| Product ID | Duration |
| --- | --- |
| `com.ofirasp.guitarlab.pro.monthly` | 1 month |
| `com.ofirasp.guitarlab.pro.yearly` | 1 year |

In App Store Connect, configure a one-week Free Trial introductory offer on Pro Yearly only. Leave Pro Monthly without an introductory offer. The app shows the trial only when StoreKit returns that offer and confirms eligibility. Test eligible and previously subscribed accounts, including switching to Monthly.

Before release, test both purchase periods, cancellation, pending approval, restore on a second device, expiry and revocation in the Apple sandbox. Check Settings → Plans & purchases and the third import from both sources. Include the subscriptions in App Review and update any review notes that describe an entirely free app. The app links to the standard Apple EULA.
