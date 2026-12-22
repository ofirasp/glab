# Guitar Lab by Bina • Routine sharing

## Upload to bna.co.il

Use **GuitarLab-IIS.zip** only. Its top-level folder is **r**. Do not upload the source ZIP, this guide, or any private keys. Nothing needs to change in the Apple association file.

1. Ask your Windows hosting provider to confirm the **.NET 10 ASP.NET Core Hosting Bundle** with **AspNetCoreModuleV2** is installed on IIS. Classic ASP.NET support alone is insufficient. This is a framework-dependent, out-of-process application.
2. Back up any current /r folder. Extract the ZIP into the website root (usually httpdocs in Plesk). Verify that httpdocs/r/web.config exists. Avoid a second r folder. Leave the root web.config and .well-known untouched.
3. In IIS convert **r** to an application on bna.co.il with alias **r**, using a separate pool with No Managed Code, one worker, anonymous access and HTTPS. On managed Plesk hosting, ask the provider to do this if the control is unavailable. Set the environment to Production. Exclude /r/* from site redirects, catch-all rewrites, response caching and login requirements. Preserve the original HTTPS scheme if using a proxy.
4. Grant the pool identity Read and Execute for the application and **Modify only for r/App_Data**. Create App_Data/routines if extraction skipped the empty directory. Keep directory browsing off. Keep App_Data blocked from HTTP, including during maintenance. The service needs no database, credentials or site-wide changes.
5. In a browser open https://bna.co.il/r/demo and check the logo and download button. Check https://bna.co.il/r/brand.png and https://bna.co.il/r/demo/data. The latter should show JSON. On iPhone, type the address in a browser if the app intercepts taps.
6. Send https://bna.co.il/r/demo in WhatsApp. The page supplies a logo, name, duration and exercise count. Messaging clients choose whether to show previews and may cache them. The demo is permanent. It contains synthetic data.
7. Test writes using the updated app or use this command from the extracted r folder. This publishes the sample only.

    curl -i -H "Content-Type: application/json" --data-binary "@demo.glroutine" https://bna.co.il/r/api/routines

Expect HTTP 201 and a short URL. Open the returned URL in a browser, then tap it from WhatsApp on an iPhone running the updated build. The routine preview should appear before saving. Build 49 does not include this client. Users of older versions can download the file from a browser and import it via My Routines. The App Store button uses Apple ID 6847599849. Check public availability before promotion.

## Troubleshooting

- A 500.19, 500.31 or 502.5 warrants checking the hosting bundle, application pool, permissions and Windows Event Viewer. A 404 on /r/demo warrants checking the application alias and rewrite rules.
- If a link fails to generate, check POST access, App_Data permissions and the disk quota. The phone shares a file instead when short-link creation fails.
- Leave https://bna.co.il/.well-known/apple-app-site-association available at the root. Its existing /r/* rule covers the new URLs.

## Data, limits and maintenance

Tapping Share immediately sends a snapshot to bna.co.il, even if the user cancels the next share sheet. Anyone with the link can read it. Link previews may be fetched by messaging services. Snapshots contain routine and song IDs, titles, exercise settings and timings. No song audio, lyrics, PDFs, microphone data or practice history are included. Server access logs may contain IPs and URLs. Restrict log access and retention. Review the public privacy policy and App Store disclosures before release.

Each share creates an independent 20-character random link. Links expire after 90 days. The service rejects expired reads and removes expired files during the next hourly cleanup triggered by a new upload. If uploads stop, remove expired files using a scheduled hosting cleanup based on last modification time. To revoke a link, delete its corresponding App_Data/routines/<id>.glroutine file. Previously downloaded copies and external cached previews may remain. Back up App_Data securely and preserve file timestamps and the folder during upgrades.

Creation is anonymous. Limits are 512 KiB per routine, 200 exercises, 15 creation requests per IP per minute per process and a 512 MiB soft storage cap. Enable host disk quotas and upstream abuse monitoring. Use one IIS worker on one host. Do not expose the development environment publicly.

## Rebuild and test for developers

Use the .NET 10 SDK. Run dotnet publish -c Release -o ../publish. Copy only published files and create an empty App_Data/routines. Run python3 smoke.py ../publish against a disposable local output folder only. The smoke test writes synthetic data. The Swift script generates the supplied PNG from the existing mobile app icon on macOS and is unnecessary for deployment.
