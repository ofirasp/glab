# Guitar Lab Android preview

Build from this directory with Python 3, Poppler (pdftoppm), .NET 10 with the Android workload,
JDK 21 and the Android SDK (platform 36). Set DOTNET_ROOT, JAVA_HOME and
ANDROID_HOME if installed outside the defaults in build.sh.

```sh
./build.sh android-arm64
./build.sh android-x64
adb -e install -r bin/Debug/net10.0-android/android-x64/*-Signed.apk
```

Use the arm64 debug APK for a compatible phone. The x64 build targets an
Intel emulator. Neither build is signed for distribution. The Google Play package ID is com.ofirasp.guitarlab.

The app packages the mobile screens, practice exercises and both demo songs
from the existing source tree. The Android host provides pre-rendered demo sheets,
audio playback and microphone input. It has no network permission.
Songs → Add supports MP3, optional PDF and TXT or pasted lyrics. Chords and tempo
are analyzed locally. Spleeter creates the backing and vocal tracks on the phone,
and chord analysis uses the separated music. Supplied backing tracks are kept.
Hebrew and other non-English lyrics follow the singing. English timing is estimated.

### Offline models

Models/Spleeter.onnx is a local build input, excluded from Git. Extract the weights
as described under Offline models in ../README.md, then run in the same folder:

    python /path/to/mobile/models/spleeter.py onnx

Copy Spleeter.onnx to Android/Models. Separator.cs is a port of GLSeparate in
App/OnDeviceAudio.m. Keep both in step so the phones produce the same tracks.

The four omnilingual files in Models are local build inputs too. Make them with
../models/omnilingual.py, which names the source files. LyricSpeech.cs mirrors
GLSpeech. It times Hebrew and other non-English lyrics, as on iPhone. English
lyrics, and lyrics that cannot be matched confidently, keep estimated times.

## Google Drive and other folders

Settings → Sync between devices → Connect Google Drive requests Google
authorization only when tapped. Use the same account on both Android devices.
The app opens or creates My Drive/GuitarLab, remembers its folder ID and uses
the existing library, media and practice sync format. Disconnect switches back
to the local library. It leaves the remote files and Google grant in place.

Enable the Drive API and configure Google Auth Platform in one project. Register
Android clients for com.ofirasp.guitarlab.preview with the preview certificate
and com.ofirasp.guitarlab with the Google Play app signing certificate. Check
each installed APK with apksigner verify --print-certs. Include test accounts
while the consent screen is in testing. Library sync requests drive.file only.

Songs → + → Choose files opens Android Files. Choose a local MP3 or select
Google Drive from the Files menu. Long-press the recording to select related
files together, then tap Select. Guitar Lab matches one song at a time,
regardless of selection order. For Song.mp3, include Song.pdf, Song.txt and
Song-backing.mp3 as needed. A single PDF, a single TXT and backing.mp3 also
work. Review the matches before saving. You can add a PDF or paste lyrics
during review. Imports access only the files selected and leave sync settings
unchanged. Browse synced folder remains available for a connected Android
document tree.


Choose cloud folder connects a writable Android document tree. The
provider must support persistent access, reading, writing, creating and renaming.
The provider handles the network. Choosing local storage alone cannot sync devices.
Select the same shared parent or GuitarLab folder on each device. Test with a
separate folder first. Changes from simultaneous writers can conflict.
The app keeps local copies for playback. Uninstalling removes local data.

## Google Play subscriptions

Use two auto-renewing subscriptions in com.ofirasp.guitarlab. Use Play's regional prices for other currencies.

| Subscription ID | Base plan ID | Billing period | US price |
| --- | --- | --- | --- |
| com.ofirasp.guitarlab.pro.monthly | monthly | Monthly | $4.99 |
| com.ofirasp.guitarlab.pro.yearly | yearly | Yearly | $39.99 |

Activate both base plans. Add trial-7-days to yearly only. Select new customer acquisition, never had any subscription in this app, and a single one-week free trial phase. Activate the offer in the yearly plan's regions.

Install the internal build through Google Play using a license tester. Verify the free week on the yearly checkout sheet, cancellation, purchase, restore after reinstall, expiration and Free selections. Test monthly separately. A returning subscriber should see the standard price. An emulator without Play can only test unavailable billing and simulated UI states.

The app queries Play on launch and resume and acknowledges purchased subscriptions on device. No entitlement is stored in the shared library. For production hardening, add server-side purchase verification and renewal notifications. Pro users can share PDFs, share routine links and paste a link in My Routines. Score images work on Free.

Smoke test after installing: open Songs, select a demo, dismiss the tour,
play, check elapsed time and chord changes, switch to backing, pause and
return. Open Practice, try Scales, and test microphone permission on hardware.

## Google Play internal testing

Increment ApplicationVersion for every upload. With the SDK environment
variables and PATH from build.sh, build the release with the following command.

```sh
dotnet build GuitarLab.Android.csproj -c Release -r android-arm64 \
  -p:AndroidSdkDirectory="$ANDROID_HOME" -p:JavaSdkDirectory="$JAVA_HOME"
```

The project lists all four Android ABIs for Release. The explicit RID avoids
resolving the Mac host runtime. Check the ABI folders in the resulting AAB.
Sign the unsigned com.ofirasp.guitarlab.aab under
bin/Release/net10.0-android/android-arm64 using jarsigner with the registered
Guitar Lab upload key. Keep credentials outside the repository. Verify with
jarsigner and bundletool before uploading to the internal testing track.
Google Play holds the distribution signing key.

## Song images and riffs

Open a song, tap Notes, then Images or Riffs. Add a photo with the camera or
system picker. The riff editor accepts six-line ASCII tabs, manual notes and
images of straight, high-contrast six-line tabs. Check detected frets and
timing before saving. Cloud edits use ImageEdits and RiffEdits. Existing iOS
clients consume image changes through their desktop package exchange.

For a separate phone test build use `PhonePreview=true ./build.sh android-arm64`. This generates a standalone Release APK under `bin/Release/net10.0-android/android-arm64/` with the models embedded.
This installs as com.ofirasp.guitarlab.preview with its own app data.

### Incoming routines (build 13)

The Play app handles HTTPS links on bna.co.il for /r/demo and /r/ followed
by a 20-character routine ID. Host tools/RoutineLinks/assetlinks.json at
https://bna.co.il/.well-known/assetlinks.json with the Play app signing
certificate. Do not publish the preview or upload certificate there.

Open or share a .glroutine file with read access from a content provider.
The server uses application/vnd.guitarlab.routine. Android providers may
report application/octet-stream instead, so check the display name and
enforce a 512 KiB limit before parsing. The adult gate precedes reading the
routine. Previewing does not save anything. Import and update require Pro.
Test both a cold launch and a second intent while the app is running.

On Samsung My Files, tap a downloaded .glroutine in Downloads. My Files
can send a blank MIME type with content://media/external/file/<id>.
A path-specific VIEW filter handles this path. Only display-name metadata
is checked before approval. Verify the preview and cancel without saving.
Repeat using long press → Share → Guitar Lab. Other file types on the same
path must never open a routine preview or request adult approval.
