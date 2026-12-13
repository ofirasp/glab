# Guitar Lab Mobile

Workspace preparation for a standalone iPhone/iPad app, with Android planned.
This folder currently contains the workspace and architecture plan; it does not
yet contain a runnable mobile application.

Open [GuitarLab.Mobile.code-workspace](GuitarLab.Mobile.code-workspace) in VS Code.
The workspace includes this folder and the existing Pi app source for reference.
Both belong to the same Git repository: <https://github.com/ofirasp/glab>.
VS Code Source Control uses that repository's existing `origin` connection.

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
