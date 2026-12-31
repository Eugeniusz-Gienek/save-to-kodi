# Save to Kodi

A Firefox extension that downloads the YouTube video you're watching to your Kodi's music video library. Nothing has to play
on the TV.

Kodi does the work, with my add-on *YouTube Cast Receiver* (0.13.0 or newer) from
[my Kodi repository](https://github.com/Eugeniusz-Gienek/kodi-addons): it downloads the video on the Kodi box, names and
tags it and adds it to the library. This extension only sends it the link and shows how far it is.

- the button in the toolbar (or Alt+Shift+K) opens a small window: *Download to Kodi* for the video in the open tab, the
  progress, the queue and what was finished lately
- or with one click and no window in between, if you switch that on in the settings
- right-click a link to a video, or its tab: *Download to Kodi*
- a video that's in the library already is only downloaded again when you say so
- a note when it's done, or when something went wrong

## Setting it up

1. In Kodi: *Settings > Services > Control > Allow remote control via HTTP*, with a user name and a password.
2. Install *YouTube Cast Receiver* and *yt-dlp for YouTube Cast Receiver* from the repository above.
3. Enter Kodi's address, user name and password in the extension's settings and press *Save and check*. Firefox asks
   whether the extension may talk to that address.

## What it can see

The tab you click the button in (which video it is and its title), the links you use its menu on, and your Kodi. The link and the title go to your Kodi and
nowhere else. Kodi's address and password are kept in the Firefox profile.

## Building

`tools/build.py` makes `save-to-kodi.xpi`. Firefox from Mozilla only installs signed extensions, so to use your own build
there, load it from `about:debugging` or have it signed (`npx web-ext sign --channel unlisted`). Firefox built from source
on Gentoo takes it unsigned from its own folder:

```sh
sudo install -Dm644 save-to-kodi.xpi \
  "/usr/lib64/firefox/browser/extensions/save-to-kodi@eugeniusz-gienek.github.io.xpi"
```

After a restart it's in *Add-ons*, switched off until you switch it on.

## License

GPL-3.0-or-later. Not connected with Kodi or YouTube.
