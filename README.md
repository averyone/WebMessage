# WebMessage
A messaging client, meant to work with the [WebMessage tweak](https://github.com/sgtaziz/WebMessage-Tweak) for jailbroken iOS devices.

## Donating
If you would like to support my work, you can donate using [this link](https://paypal.me/sgtaziztweaks).

## Screenshots
![Screenshot 1](https://i.imgur.com/AiZ1GbR.png)

![Screenshot 2](https://i.imgur.com/ioMiXOn.png)

## Requirements
* **Mac:** macOS 13 or later, Apple Silicon or Intel
* **PC:** Windows 10 or later, 64-bit

## Installing on a Mac
1. Open the `.dmg` that matches your Mac (`arm64` for Apple Silicon, `x64` for Intel) and drag WebMessage to Applications.
2. Open it. Builds that are not signed with an Apple Developer ID are blocked the first time: go to **System Settings > Privacy & Security**, scroll down and click **Open Anyway**.
3. Allow **local network** access when asked. WebMessage cannot reach your iPhone over Wi-Fi without it. You can change this later under **Privacy & Security > Local Network**.
4. Allow **notifications** when asked.

## Development
You need [Node.js 22](https://nodejs.org) (22.12 or later) and [Yarn 1](https://classic.yarnpkg.com).

### Install dependencies
```
yarn install
```

### Run with hot reload
```
yarn serve
```

### Build for Mac or PC
Pick the platform with the command. Installers are written to `build/`.

| Command | Builds | Run it on |
| --- | --- | --- |
| `yarn build:mac` | `.dmg` and `.zip`, for Apple Silicon and Intel | Mac |
| `yarn build:win` | `.exe` installer | Windows |
| `yarn build:all` | Both of the above | Mac |
| `yarn build` | The platform you are on | Any |

GitHub Actions also builds both platforms on every push. Download them from the **Artifacts** section of a run in the **Actions** tab.

### Test a build
Launches the packaged app against a fake iPhone and checks connecting, notifications, links and quitting.
```
yarn test:smoke
```

### Signing the Mac app (optional)
Builds are signed ad-hoc by default, which is enough to run them yourself. Auto-update on macOS needs a real Developer ID certificate. To use one, set these before running `yarn build:mac`:

* `CSC_LINK` and `CSC_KEY_PASSWORD` (certificate file), or `CSC_NAME` (certificate in your keychain)
* `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD` and `APPLE_TEAM_ID` to notarize
