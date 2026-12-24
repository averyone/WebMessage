// Launches the packaged app against a fake WebMessage tweak and checks the basics.
// Usage: node tests/smoke.js [path to executable]
const assert = require('assert')
const fs = require('fs')
const https = require('https')
const os = require('os')
const path = require('path')
const selfsigned = require('selfsigned')
const { WebSocketServer } = require('ws')
const { _electron: electron } = require('playwright-core')

const PASSWORD = 'smoke-test'
const root = path.join(__dirname, '..', 'build')
const defaults = {
  darwin: path.join(root, process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'WebMessage.app/Contents/MacOS/WebMessage'),
  win32: path.join(root, 'win-unpacked', 'WebMessage.exe'),
  linux: path.join(root, 'linux-unpacked', 'webmessage'),
}
const executablePath = path.resolve(process.argv[2] || defaults[process.platform])

const now = Date.now()
const chat = (id, author, text, date) => ({ id, author, docid: 0, text, attachment: 0, date, read: true, address: author, personId: author })
const message = (guid, personId, text, date) => ({
  id: guid, guid, name: personId, author: personId, docid: 0, authorDocid: 0, type: 'iMessage', text, date, sender: 0,
  attachments: [], group: null, chatId: personId, personId, dateDelivered: 0, dateRead: 0, subject: null, reactions: [],
})
const chats = [chat(1, 'alice@example.com', 'Hello from Alice', now), chat(2, 'bob@example.com', 'Hello from Bob', now - 1000)]

function startServer() {
  const received = []
  const avatarRequests = []
  // The tweak serves a self-signed certificate too
  const { private: key, cert } = selfsigned.generate([{ name: 'commonName', value: 'WebMessage' }], { keySize: 2048 })
  const server = https.createServer({ key, cert }, (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Allow-Headers', '*, Authorization')
    if (req.url.startsWith('/contactimg') && req.method === 'GET') {
      avatarRequests.push(req.url)
      return fs.createReadStream(path.join(__dirname, '../src/assets/profile.jpg')).pipe(res)
    }
    res.end()
  })
  const wss = new WebSocketServer({ server })
  const slow = { enabled: false }
  const send = (action, data) => wss.clients.forEach(client => client.send(Buffer.from(JSON.stringify({ action, data }))))
  wss.on('connection', (socket, req) => {
    assert(req.url.includes('auth=' + PASSWORD), 'client did not authenticate')
    socket.on('message', raw => {
      const request = JSON.parse(raw)
      received.push(request)
      if (request.action === 'fetchChats' && !slow.enabled) send('fetchChats', request.data.offset === '0' ? chats : [])
      if (request.action === 'fetchMessages') send('fetchMessages', [message('m-' + request.data.id, request.data.id, 'Earlier message', now)])
    })
  })
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, wss, send, slow, received, avatarRequests, port: server.address().port })))
}

async function until(description, check, timeout = 15000) {
  const deadline = Date.now() + timeout
  for (;;) {
    const result = await check()
    if (result) return result
    if (Date.now() > deadline) throw new Error('Timed out waiting for: ' + description)
    await new Promise(resolve => setTimeout(resolve, 100))
  }
}

async function main() {
  const mock = await startServer()
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'webmessage-smoke-'))
  const sound = path.join(userData, 'my sound #1.mp3')
  fs.copyFileSync(path.join(__dirname, '../public/receivedText.mp3'), sound)
  fs.writeFileSync(
    path.join(userData, 'config.json'),
    JSON.stringify({ password: PASSWORD, ipAddress: '127.0.0.1', fallbackIpAddress: '127.0.0.1', port: mock.port, ssl: true })
  )

  const args = ['--user-data-dir=' + userData]
  if (process.platform === 'linux') args.push('--no-sandbox')
  const app = await electron.launch({ executablePath, args, timeout: 60000 })
  const pass = name => console.log('  ok  ' + name)

  try {
    const page = await app.firstWindow()
    page.on('pageerror', error => console.log('  page error: ' + error.message))
    await page.getByText('Hello from Alice').waitFor({ timeout: 30000 })
    pass('connects and lists chats')

    const info = await app.evaluate(({ app: a }) => ({ arch: process.arch, packaged: a.isPackaged, name: a.getName() }))
    assert(info.packaged)
    pass(`runs packaged on ${process.platform} ${info.arch}`)

    const play = src =>
      page.evaluate(
        url => new Promise(resolve => {
          const audio = new Audio(url)
          audio.oncanplaythrough = () => resolve('ok')
          audio.onerror = () => resolve(audio.error.message || 'error')
        }),
        src
      )
    assert.strictEqual(await play('wm-audio://receivedText.mp3'), 'ok')
    pass('default notification sound loads')

    await page.locator('.menuBtn').first().click()
    await page.getByText('Client', { exact: true }).click()
    const label = process.platform === 'darwin' ? 'Close to menu bar' : 'Close to tray'
    await page.getByText(label).waitFor()
    const chooser = page.waitForEvent('filechooser')
    await page.getByText(/Browse/).click()
    await (await chooser).setFiles(sound)
    await page.getByText('Browse (my%20sound%20%231.mp3)').or(page.getByText('Browse (my sound #1.mp3)')).waitFor()
    await page.getByText('Save', { exact: true }).click()
    const saved = await until('sound setting', () => JSON.parse(fs.readFileSync(path.join(userData, 'config.json'))).notifSound)
    assert.strictEqual(await play(saved), 'ok')
    pass('custom notification sound can be picked and loads')
    await page.getByText('Hello from Alice').waitFor()

    // Record notifications instead of depending on the machine's notification settings
    await app.evaluate(({ Notification }) => {
      global.shown = []
      Notification.isSupported = () => true
      Notification.prototype.show = function() {
        global.shown.push(this)
      }
    })
    mock.send('newMessage', { message: [message('new-1', 'bob@example.com', 'Ping', now + 1000)], chat: [chat(2, 'bob@example.com', 'Ping', now + 1000)] })
    await page.getByText('Ping').first().waitFor()
    // The app intentionally stays quiet while its window is focused on another chat
    const focused = await page.evaluate(() => document.hasFocus())
    if (focused) await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].hide())
    mock.send('newMessage', { message: [message('new-2', 'bob@example.com', 'Pong', now + 2000)], chat: [chat(2, 'bob@example.com', 'Pong', now + 2000)] })
    await until('notification', () => app.evaluate(() => global.shown.some(n => n.title === 'bob@example.com' && n.body === 'Pong')))
    assert(mock.avatarRequests.length > 0)
    pass('incoming message raises a notification')

    await app.evaluate(() => global.shown[global.shown.length - 1].emit('click'))
    await until('chat from notification', () => page.evaluate(() => location.hash.includes('bob@example.com')))
    assert(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()))
    pass('clicking a notification opens the chat')

    // Links arrive through a different event on each platform
    const openLink = url =>
      app.evaluate(({ app: a }, link) => {
        if (process.platform === 'darwin') a.emit('open-url', { preventDefault() {} }, link)
        else a.emit('second-instance', {}, ['webmessage', link])
      }, url)
    await openLink('webmessage:alice@example.com')
    await until('chat from link', () => page.evaluate(() => location.hash.includes('alice@example.com')))
    pass('webmessage: links open the chat')

    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
    await until('window to hide', () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length === 1 && !BrowserWindow.getAllWindows()[0].isVisible()))
    pass('closing the window keeps the app running')

    // Closing reloads the page, so this link arrives before the app has reconnected, like on a cold start
    await openLink('webmessage:bob@example.com')
    await page.getByText('Hello from Alice').waitFor()
    await until('chat from early link', () => page.evaluate(() => location.hash.includes('bob@example.com')).catch(() => false))
    await new Promise(resolve => setTimeout(resolve, 1000))
    assert(await page.evaluate(() => location.hash.includes('bob@example.com')))
    pass('links opened while loading are not lost')

    // A phone with a long history takes a while to answer
    mock.slow.enabled = true
    mock.received.length = 0
    await page.reload()
    await until('chats request', () => mock.received.some(request => request.action === 'fetchChats'))
    await page.getByText('Hello from Alice').waitFor()
    mock.send('fetchChats', [chat(1, 'alice@example.com', 'Newer from Alice', now + 3000)])
    await page.getByText('Newer from Alice').waitFor()
    assert.strictEqual(await page.getByText('Hello from Bob').count(), 0)
    pass('saved chats are shown until the phone answers')

    const chatsFile = path.join(userData, 'chats.json')
    await until('chats to be saved', () => fs.readFileSync(chatsFile, 'utf8').includes('Newer from Alice'))
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(chatsFile).mode & 0o777, 0o600)
    pass('saved chats are updated and private')

    const child = app.process()
    const exited = new Promise(resolve => child.once('exit', resolve))
    app.evaluate(({ app: a }) => a.quit()).catch(() => {})
    await Promise.race([exited, new Promise((_, reject) => setTimeout(() => reject(new Error('App did not quit')), 10000))])
    pass('quit really quits')
  } catch (error) {
    app.process().kill('SIGKILL')
    throw error
  } finally {
    mock.wss.clients.forEach(client => client.terminate())
    mock.server.close()
  }
}

main().then(
  () => process.exit(0),
  error => {
    console.error(error)
    process.exit(1)
  }
)
