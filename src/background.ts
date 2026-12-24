'use strict'

import { app, BrowserWindow, ipcMain, Tray, Menu, dialog, nativeImage, Notification } from 'electron'
import installExtension from 'electron-devtools-installer'
import path from 'path'
import contextMenu from 'electron-context-menu'
import { autoUpdater } from 'electron-updater'
import Store from 'electron-store'
import localShortcut from 'electron-localshortcut'
import AutoLaunch from 'auto-launch'
import axios from 'axios'
import * as remoteMain from '@electron/remote/main'
import { registerSchemes, registerProtocolHandlers } from './protocols'

remoteMain.initialize()
const isDevelopment = process.env.NODE_ENV !== 'production'
const isMac = process.platform === 'darwin'
const persistentStore = new Store()
const autoLauncher = new AutoLaunch({
  name: 'WebMessage',
  isHidden: true,
})
let startMinimized = process.argv.includes('--hidden')

let tray: Nullable<Tray> = null
let win: Nullable<BrowserWindow> = null
let rightClickedMessage: Nullable<object> = null
let isQuitting = false
let chatsLoaded = false
let pendingChat: Nullable<string> = null
// Notifications must stay referenced, otherwise their click handlers get garbage collected
const activeNotifications = new Set<Notification>()

// Scheme must be registered before the app is ready
registerSchemes()

contextMenu({
  prepend: () => [
    {
      label: 'Tapback',
      visible: rightClickedMessage !== null,
      click() {
        if (win) win.webContents.send('reactToMessage', rightClickedMessage)
      },
    },
  ],
})

async function loadURL() {
  if (!win) return

  if (process.env.WEBPACK_DEV_SERVER_URL) {
    // Load the url of the dev server if in development mode
    await win.loadURL(process.env.WEBPACK_DEV_SERVER_URL as string)
    if (!process.env.IS_TEST) win.webContents.openDevTools({ mode: 'undocked' })

    // Log autoUpdater in development
    // autoUpdater.logger = require('electron-log')
    // autoUpdater.logger.transports.file.level = 'info'
  } else {
    // Load the index.html when not in development
    win.loadURL('app://./index.html')
  }
}

async function createWindow() {
  // Create the browser window.
  win = new BrowserWindow({
    width: 700,
    height: 600,
    minWidth: 700,
    minHeight: 600,
    transparent:
      (persistentStore.get('acceleration', true) as boolean) &&
      ((persistentStore.get('macstyle', true) as boolean) || process.platform === 'darwin'),
    frame: !(persistentStore.get('macstyle', true) || process.platform === 'darwin'),
    fullscreenable: false,
    maximizable: !(persistentStore.get('macstyle', true) || process.platform === 'darwin'),
    useContentSize: true,
    title: 'WebMessage',
    webPreferences: {
      // Use pluginOptions.nodeIntegration, leave this alone
      // See nklayman.github.io/vue-cli-plugin-electron-builder/guide/security.html#node-integration for more info
      nodeIntegration: (process.env.ELECTRON_NODE_INTEGRATION as unknown) as boolean,
      contextIsolation: false,
      devTools: isDevelopment && !process.env.IS_TEST,
      spellcheck: true,
    },
  })

  remoteMain.enable(win.webContents)

  if (process.platform !== 'darwin') {
    win.removeMenu()
  }

  loadURL()

  win.on('close', (e: Event) => {
    if (isQuitting || !persistentStore.get('minimize', true)) {
      app.quit()
    } else if (win) {
      e.preventDefault()
      // eslint-disable-next-line @typescript-eslint/no-use-before-define
      minimizeToTray()
    }
  })

  win.webContents.on('did-fail-load', async () => {
    loadURL()
  })

  autoUpdater.on('update-available', () => {
    if (win) win.webContents.send('update_available')
  })

  autoUpdater.on('update-downloaded', () => {
    if (win) win.webContents.send('update_downloaded')
  })

  // macOS does not pass arguments to login items, it reports how the app was opened instead
  if (isMac && app.getLoginItemSettings().wasOpenedAtLogin) startMinimized = true

  if (startMinimized) {
    startMinimized = false
    win.setSkipTaskbar(true)
    win.hide()
    if (app.dock) app.dock.hide()
  }

  win.webContents.send('win_id', win.id)

  win.webContents.session.on('will-download', (event, item) => {
    event.preventDefault()
    const fs = require('fs')
    const extension = item
      .getFilename()
      .split('.')
      .pop()
    const itemURL = item.getURL()

    dialog
      .showSaveDialog({ defaultPath: item.getFilename(), filters: [{ name: extension as string, extensions: [extension as string] }] })
      .then(({ canceled, filePath }) => {
        if (canceled || !filePath) return
        const writer = fs.createWriteStream(filePath)
        const https = require('https')

        axios({
          method: 'GET',
          url: itemURL,
          responseType: 'stream',
          httpsAgent: new https.Agent({ rejectUnauthorized: false }),
        }).then(({ data, headers }) => {
          if (!win) return
          const totalBytes = headers['content-length']
          let downloadedBytes = 0
          win.setProgressBar(0.01)

          data.on('data', (chunk: Buffer) => {
            if (!win) return
            downloadedBytes += Buffer.byteLength(chunk)
            win.setProgressBar(downloadedBytes / totalBytes)
          })

          data.on('end', () => {
            setTimeout(() => {
              if (!win) return
              win.setProgressBar(-1)
            }, 500)
          })

          data.pipe(writer)
        })
      })
  })
}

function showWin() {
  if (!win) createWindow()
  else {
    win.setSkipTaskbar(false)
    win.show()
    win.setAlwaysOnTop(true)
    win.setAlwaysOnTop(false) // weird work around but it works
  }
  if (app.dock) app.dock.show()

  if (win) {
    win.on('restore', () => {
      showWin()
    })
  }
}

function openChat(personId: string) {
  showWin()
  if (win && chatsLoaded) win.webContents.send('navigateChat', personId)
  else pendingChat = personId // Sent by chats_loaded
}

function getChatFromURL(url?: string) {
  if (!url || !url.startsWith('webmessage:')) return null
  const personId = url.replace(/^webmessage:(\/\/)?/, '').trim()
  try {
    return decodeURIComponent(personId) || null
  } catch {
    return personId || null
  }
}

function registerShortcuts() {
  const keys = [1, 2, 3, 4, 5, 6, 7, 8, 9, 'N']

  keys.forEach(key => {
    localShortcut.register('CommandOrControl+' + key, () => {
      if (win) win.webContents.send('navigateTo', key)
    })
  })
}

if (!persistentStore.get('acceleration', true)) {
  app.disableHardwareAcceleration()
}

// Cmd+Q, the Dock menu and system shutdown all quit without going through our own menu.
// Without this, the window's close handler would hide the window and cancel the quit.
app.on('before-quit', () => {
  isQuitting = true
})

// macOS delivers webmessage: links through this event rather than as an argument
app.on('open-url', (event, url) => {
  event.preventDefault()
  const personId = getChatFromURL(url)
  if (!personId) return
  if (win) openChat(personId)
  else pendingChat = personId
})

// Quit when all windows are closed.
app.on('window-all-closed', () => {
  // On macOS it is common for applications and their menu bar
  // to stay active until the user quits explicitly with Cmd + Q
  if (process.platform !== 'darwin') {
    app.quit()
  }
})

app.on('activate', () => {
  // On macOS it's common to re-create a window in the app when the
  // dock icon is clicked and there are no other windows open.
  if (BrowserWindow.getAllWindows().length === 0) createWindow()
  else if (win) showWin()
})

// This method will be called when Electron has finished
// initialization and is ready to create browser windows.
// Some APIs can only be used after this event occurs.
app.on('ready', async () => {
  if (process.platform === 'win32') {
    const appId = 'com.sgtaziz.WebMessage'
    app.setAppUserModelId(appId)
  }

  if (isDevelopment && !process.env.IS_TEST) {
    // Install Vue Devtools
    try {
      await installExtension({
        id: 'ljjemllljcmogpfapbkkighbhhppjdbg', //Vue Devtools beta
        electron: '>=1.2.1',
      })
    } catch (e: any) {
      console.error('Vue Devtools failed to install:', e.toString())
    }
  }
})

// Exit cleanly on request from parent process in development mode.
if (isDevelopment) {
  if (process.platform === 'win32') {
    process.on('message', data => {
      if (data === 'graceful-exit') {
        app.quit()
      }
    })
  } else {
    process.on('SIGTERM', () => {
      app.quit()
    })
  }
}

app.commandLine.appendSwitch('ignore-certificate-errors', 'true')

ipcMain.on('loaded', () => {
  autoUpdater.checkForUpdatesAndNotify().catch(err => {
    console.error('Could not check for updates:', err)
  })
  if (win) win.webContents.send('win_id', win.id)
  registerShortcuts()
})

// Connecting resets the view, so a chat can only be opened once the list has arrived
ipcMain.on('chats_loaded', () => {
  chatsLoaded = true
  if (win && pendingChat) win.webContents.send('navigateChat', pendingChat)
  pendingChat = null
})

ipcMain.on('show_notification', (event, args: { title: string; body: string; silent: boolean; personId: string; icon?: Uint8Array }) => {
  let icon = args.icon ? nativeImage.createFromBuffer(Buffer.from(args.icon)) : nativeImage.createEmpty()
  // macOS already shows the app icon next to every notification
  if (icon.isEmpty() && !isMac) icon = nativeImage.createFromPath(path.join(__static, 'icon.png'))

  const notification = new Notification({ title: args.title, body: args.body, silent: args.silent, icon })
  const release = () => activeNotifications.delete(notification)

  notification.on('click', () => {
    release()
    openChat(args.personId)
  })
  notification.on('close', release)
  notification.on('failed', (e, error) => {
    release()
    console.error('Could not show notification:', error)
  })

  activeNotifications.add(notification)
  notification.show()
})

ipcMain.on('rightClickMessage', (event, args) => {
  rightClickedMessage = args
})

ipcMain.on('app_version', event => {
  event.sender.send('app_version', { version: app.getVersion() })
})

ipcMain.on('restart_app', () => {
  setImmediate(() => {
    isQuitting = true
    autoUpdater.quitAndInstall()
  })
})

ipcMain.on('startup_check', () => {
  if (isMac) {
    // Use the native login item API. In development this would register Electron itself.
    const openAtLogin = persistentStore.get('launchOnStartup', false) as boolean
    if (app.isPackaged && app.getLoginItemSettings().openAtLogin !== openAtLogin) app.setLoginItemSettings({ openAtLogin })
    return
  }

  autoLauncher
    .isEnabled()
    .then(function(isEnabled) {
      const optionEnabled = persistentStore.get('launchOnStartup', false)

      if (optionEnabled && !isEnabled) {
        autoLauncher.enable()
      } else if (!optionEnabled && isEnabled) {
        autoLauncher.disable()
      }
    })
    .catch(function(err) {
      console.log('Could not detect autoLauncher settings:')
      console.log(err)
    })
})

ipcMain.on('reload_app', () => {
  isQuitting = true
  app.relaunch()
  app.quit()
})

ipcMain.on('quit_app', () => {
  isQuitting = true
  app.quit()
})

function minimizeToTray() {
  if (!win) return
  win.setSkipTaskbar(true)
  win.hide()
  if (app.dock) app.dock.hide()
  chatsLoaded = false
  loadURL()
}

ipcMain.on('minimizeToTray', () => {
  minimizeToTray()
})

ipcMain.on('show_win', () => {
  showWin()
})

function registerDeepLinkProtocol() {
  // If we are running a non-packaged version of the app && on windows
  if (isDevelopment && process.platform === 'win32') {
    // Set the path of electron.exe and your app.
    // These two additional parameters are only available on windows.
    app.removeAsDefaultProtocolClient('webmessage')
    app.setAsDefaultProtocolClient('webmessage', process.execPath, [path.resolve(process.argv[1])])
  } else {
    if (!app.isDefaultProtocolClient('webmessage')) {
      app.setAsDefaultProtocolClient('webmessage')
    }
  }
}

const gotTheLock = app.requestSingleInstanceLock()

if (!gotTheLock) {
  app.quit()
} else {
  app.on('second-instance', (event, args) => {
    const personId = getChatFromURL(args.find(arg => arg.startsWith('webmessage:')))
    if (personId) openChat(personId)
    else showWin()
  })

  app.whenReady().then(() => {
    registerProtocolHandlers()
    registerDeepLinkProtocol()
    pendingChat = pendingChat || getChatFromURL(process.argv.find(arg => arg.startsWith('webmessage:')))
    createWindow()

    // "Template" images are recolored by macOS to match the menu bar
    tray = new Tray(path.join(__static, isMac ? 'trayTemplate.png' : 'trayicon.png'))

    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Open WebMessage',
        click: () => {
          showWin()
        },
      },
      {
        label: 'Quit',
        click: () => {
          isQuitting = true
          app.quit()
        },
      },
    ])

    tray.on('double-click', () => {
      showWin()
    })

    tray.setToolTip('WebMessage')
    tray.setContextMenu(contextMenu)
  })
}
