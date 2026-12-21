<p align="center">
  <img src="macos/Tickover/Assets.xcassets/AppIcon.appiconset/icon_128x128@2x.png" width="128" height="128" alt="Tickover icon" />
</p>

<h1 align="center">Tickover</h1>

<p align="center">Track your working time and always know how much overtime you have banked.</p>

Tickover is a native macOS menu bar app with a self-hosted server and an installable web app for your
phone. Track time yourself, or read your entries from Clockify.

## Features

- Enter your Clockify API key in-app (stored in the macOS Keychain)
- Analyze overtime for a custom date range
- Set the hours you work on each weekday (8 hours Monday to Friday unless you change it), and add a change with a start date when your hours change, so earlier days keep their old target
- Zoomable daily/weekly chart with cumulative overtime
- Menu bar item with periodic overtime updates
- Track time yourself (start/stop, add and edit entries) and keep the entries on your own server,
  or read them from Clockify
- Launch at login

## How it works

- `macos/`: the native app (Swift, AppKit). It owns the menu bar item, the window, the Keychain,
  launch at login, and fetching/caching Clockify time entries (`macos/Tickover/Clockify`).
- `src/mainview/`: the dashboard UI (HTML/CSS/TypeScript), shown in a `WKWebView`. It talks to the
  native app through `src/mainview/bridge.ts`; the available requests are typed in `src/shared/rpc.ts`.

- `server/`: the optional self-hosted time tracking server (Bun + SQLite, run with Docker Compose).
  The app talks to it in `macos/Tickover/TimeTracking`. It also serves a mobile web UI
  (`src/web/`), which reuses the dashboard's views with an HTTP transport instead of the native bridge.

The Xcode build bundles the web UI with Bun (`scripts/build-web.sh`), so the app has no runtime
dependencies.

App data lives in `~/.tickover/` (preferences and a time entry cache).

## Prerequisites

- macOS 14 or later
- Xcode (the full app from the App Store; the Command Line Tools alone are not enough)
- Bun: https://bun.sh/docs/installation
- For regenerating icons: `brew install librsvg` (or ImageMagick)

## Setup

```sh
bun run setup
```

This installs dev dependencies and the pre-commit hook (formatting via oxfmt).

## Run (Development)

Open `macos/Tickover.xcodeproj` in Xcode and press Run.

Debug builds enable the Web Inspector for the dashboard (Safari → Develop menu).

## Build

```sh
bun run build
```

The app is written to `build/DerivedData/Build/Products/Release/Tickover.app`.

Other commands:

- `bun run typecheck`: type-check the web UI and the server
- `bun run format:check`: check the formatting (CI runs this and the type check on every pull request)
- `bun run format`: format source
- `bun run generate-icons`: regenerate the app icon from `icon-source.svg`

## Install

Download `Tickover.zip` from the [latest release](https://github.com/adrianjost/Tickover/releases/latest)
and unzip it, or build the app yourself (see Prerequisites and Build). Then:

1. Move `Tickover.app` to `/Applications`.
2. Open it. The download isn't notarized by Apple, so macOS blocks the first launch: choose
   Open Anyway in System Settings → Privacy & Security, or run
   `xattr -dr com.apple.quarantine /Applications/Tickover.app`. On first launch it asks where
   your time entries are. The self-hosted server is preselected (see "Self-hosted time tracking"
   below); to read from Clockify instead, choose Clockify.
3. Create a Clockify API key: in Clockify, open your profile menu → Preferences → Advanced →
   Manage API keys → Generate new, and copy the key (it is only shown once).
4. Paste the key into the API key field. It is stored in the Keychain.
5. Go back to the overview. The dashboard shows your overtime for this year (pick another range
   at the top left), and the menu bar shows the total. Turn on Open at login in the settings if
   you like.

Downloaded releases update themselves: they check for a new release daily, install it in the
background and ask to restart. "Check for Updates…" in the menu bar menu checks right away. Apps you
build yourself don't update; replace them with a newer build.

## Self-hosted time tracking

The default: track time in the app and keep the entries on your own server, for example a NAS. Then
you don't need Clockify at all. The app can also read your time entries from Clockify instead.

### Run the server

You only need Docker and the Compose file, not the repo. On the machine:

```sh
mkdir time-tracking && cd time-tracking
curl -fsSLO https://raw.githubusercontent.com/adrianjost/tickover/main/server/docker-compose.yml
docker compose up -d
```

This runs the prebuilt image `ghcr.io/adrianjost/tickover-server` (for x86 and
ARM). It is rebuilt on every change to `main`. On a NAS you can also paste the Compose file into its
container manager.

The server listens on port 8787 and stores everything in one SQLite file, `data/time-tracking.db`
next to the Compose file. Back up that folder to back up your entries.

The server runs as the unprivileged user `bun` (uid 1000) and takes over the `data` folder when it
starts. The Compose file also makes the container's file system read-only, removes all permissions
except the ones needed for that handover and limits it to 512 MB of memory. If you use your own
Compose file or container manager, copy those settings.

To update:

```sh
docker compose pull && docker compose up -d
```

To build the image yourself instead, run this in the repo and then `docker compose up -d` as above:

```sh
docker build -f server/Dockerfile -t ghcr.io/adrianjost/tickover-server .
```

### Accounts

Nobody can sign up on their own: you create the accounts on the server. Each account has its own
time entries and its own timer.

To add an account, run this in the folder with the Compose file while the server is running:

```sh
docker compose exec time-tracking bun server.ts user add <name>
```

It asks for a password (at least 8 characters; it is shown while you type). The person can then sign
in with that name and password in the app or on the web page. Names are not case-sensitive.

The other commands work the same way:

| Command                                                              | What it does                                                 |
| -------------------------------------------------------------------- | ------------------------------------------------------------ |
| `docker compose exec time-tracking bun server.ts user list`          | List all accounts                                            |
| `docker compose exec time-tracking bun server.ts user passwd <name>` | Set a new password and sign out all of that person's devices |
| `docker compose exec time-tracking bun server.ts user remove <name>` | Delete the account and all its time entries                  |

Everyone can also change their own username and password on the web page, under Settings.

A device stays signed in until it signs out, its password changes, or it isn't used for 60 days.
After 10 wrong passwords for one username within 15 minutes, that username can't sign in for the
rest of those 15 minutes (30 per IP address). Behind a reverse proxy, every request seems to come
from the proxy, so set `TRUST_PROXY=true` to count by the address in `X-Forwarded-For` instead.
Only set it when the proxy sets that header, as clients could otherwise pick any address.

Without Docker Compose, use `docker exec -it <container> bun server.ts user add <name>`. On a NAS
without SSH, open a terminal for the container in its container manager and run
`bun server.ts user add <name>` there.

### Use it on your phone

The server also hosts a mobile web page at its address (e.g. `http://192.168.1.10:8787`). Sign in to
start and stop the timer, add, edit and delete entries, and see your overtime balance for a range and
for the current week.

Install it like an app: on iOS, Share → Add to Home Screen; in Chrome and Edge, the install button in
the address bar or menu. Once installed, it also opens and works without a connection. Start and
stop the timer and add, edit or delete entries as usual; the page saves the changes on the device
and sends them to the server when it can reach it again (a badge at the top shows how many are
still waiting). While offline, it shows the entries it saw last.

If timers were started on two devices, for example one while offline, the earlier timer ends when
the later one starts, so no tracked time is lost. Otherwise the last change sent wins.

Installing and offline use need HTTPS (for example through your NAS's reverse proxy), as browsers
only allow them on secure pages. Over plain `http://` the page works as before, online only.

### Move your entries from Clockify

Each user can copy their Clockify history to the server themselves. While an account has no entries,
the web page offers the import right away; later, open Settings (the gear at the top) → Import. Choose
Clockify and paste a Clockify API key. The server copies all finished entries from your
default Clockify workspace, with their project and tags as labels (`project:Bugfixing`, `tag:Meeting`).
The app doesn't show labels yet, but the server keeps them, the export includes them, and importing
again adds them to entries copied before. Entries imported before are skipped, so importing twice adds nothing.
Entries whose time you already tracked on the server (overlapping by more than a minute) are skipped
too, so nothing is counted twice. A running Clockify timer is not imported. The key is only used for
the import and not stored. The server needs internet access to reach Clockify.

### Export your entries

On the web page, Settings → Export → CSV or JSON downloads all your time entries. The
CSV has start and end date and time in your browser's time zone, the duration, and the exact times in
ISO 8601, the project and all labels, which most time tracking tools can import. The JSON lists the
same entries with their IDs and labels
and works as a backup: Settings → Import → Backup restores it, into the same or another account.
Entries whose time is already on the server are skipped, so restoring twice adds nothing.

### Connect the app

In Settings, choose Self-hosted server as the data source, enter the server address
(e.g. `http://192.168.1.10:8787`), your username and password, and click Sign in. The Clockify API key
stays saved, so you can switch between both data sources at any time.

Plain `http://` works for IP addresses, `.local` names and single-word hostnames on your network.
Any other hostname needs HTTPS (for example through your NAS's reverse proxy). Use HTTPS when the
server is reachable from outside your home network, as passwords and session tokens are sent with
the requests.

Once connected:

- Start and stop the timer from the toolbar or from the menu bar item's menu, which can also continue the last timer after a stop by mistake. While the timer runs,
  the menu bar shows a dot and its length in front of your overtime, e.g. `● 1:25 · +12h 30m`.
- The timer also works without a connection: the app keeps the change and sends it once the server
  can be reached again. Everything else needs the server.
- The list button in the toolbar opens your time entries. Click an entry to change or delete it, or
  use "Add entry" for time you forgot to track. An end time earlier than the start time counts as the
  next day.
- The overtime is calculated from these entries, counting each entry on the day it started.
- Your working hours, including changes over time, are stored on the server too, so the app and the web UI agree.

### API

Entries have `labels`: a list of names. A prefix like `project:` or `tag:` gives a label its kind;
labels are created when first used. `POST /api/login` with `{username, password}` returns a session token. All other `/api` requests
need it as `Authorization: Bearer <token>`. Request bodies must be JSON with
`Content-Type: application/json`. Times are ISO 8601.

| Request                                               | Purpose                                                                                                                             |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/login` `{username, password}`              | Sign in; returns `{token, username}`                                                                                                |
| `POST /api/logout`                                    | End this session                                                                                                                    |
| `POST /api/username` `{username}`                     | Change your username                                                                                                                |
| `POST /api/password` `{currentPassword, newPassword}` | Change the password; signs out other devices                                                                                        |
| `GET /api/me`                                         | The signed-in user, and if they have entries                                                                                        |
| `GET /api/work-hours`                                 | Working-hour schedules (`{schedules}`), each `{from, hours}`: a start date (null for the first) and hours per weekday, Monday first |
| `PUT /api/work-hours` `{schedules}`                   | Replace them; one without a start date, 7 numbers from 0 to 24 each                                                                 |
| `GET /api/labels`                                     | Your labels (`{id, name, color}`)                                                                                                   |
| `GET /api/entries?from=…&to=…`                        | Entries overlapping the range                                                                                                       |
| `POST /api/entries` `{start, end, labels?}`           | Add an entry                                                                                                                        |
| `PUT /api/entries/:id` `{start, end, labels?}`        | Add or replace an entry under your own UUID; a running one ends a timer that started earlier                                        |
| `PATCH /api/entries/:id` `{start?, end?, labels?}`    | Change an entry                                                                                                                     |
| `DELETE /api/entries/:id`                             | Delete an entry                                                                                                                     |
| `GET /api/timer`                                      | The running entry, if any                                                                                                           |
| `POST /api/timer/start` / `POST /api/timer/stop`      | Start or stop the timer                                                                                                             |
| `POST /api/import/clockify` `{apiKey}`                | Copy entries from Clockify                                                                                                          |
| `POST /api/import/backup` `{entries}`                 | Restore a JSON export                                                                                                               |

## Signing and distribution

Local builds are ad-hoc signed, so the app is blocked by Gatekeeper on other Macs.

Debug builds and the releases CI publishes are signed with a designated requirement that only
checks the bundle identifier (`macos/Signing.req`). Choosing "Always Allow" on the Keychain prompt
once therefore holds across rebuilds and updates. `bun run build` keeps the default requirement.

### Releases and updates

Pushing a tag like `v0.2.0` runs `.github/workflows/release.yml`, which builds the app with
`scripts/build-mac-release.sh` and publishes `Tickover.zip` and `appcast.xml` as a GitHub release.
Installed apps read the appcast of the latest release through [Sparkle](https://sparkle-project.org)
and only install an update whose EdDSA signature matches `SUPublicEDKey` in `macos/Info.plist`.
The matching private key is the `SPARKLE_PRIVATE_KEY` repository secret. If it is lost, generate a
new key pair, update both, and reinstall the app once by hand.

To distribute, set your team under Signing & Capabilities in Xcode (Developer ID Application),
then archive and notarize via Product → Archive → Distribute App → Direct Distribution.

Launch at login only replaces the LaunchAgent of older versions when the app runs from
`/Applications`.
