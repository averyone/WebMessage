import { net, protocol } from 'electron'
import path from 'path'
import { pathToFileURL } from 'url'

// Must be called before the app is ready
export function registerSchemes() {
  protocol.registerSchemesAsPrivileged([
    { scheme: 'app', privileges: { secure: true, standard: true, supportFetchAPI: true } },
    // "stream" is required for <audio> to play from a custom protocol
    { scheme: 'wm-audio', privileges: { stream: true } },
    { scheme: 'local-file', privileges: { stream: true } },
  ])
}

const serveFile = (filePath: string) => net.fetch(pathToFileURL(filePath).toString())

// Resolves a requested path inside root, refusing anything that escapes it
function resolveInside(root: string, requested: string) {
  const resolved = path.resolve(root, requested.replace(/^\/+/, ''))
  return resolved.startsWith(path.resolve(root) + path.sep) ? resolved : null
}

const notFound = () => new Response(null, { status: 404 })

// Must be called once the app is ready, and before any window loads
export function registerProtocolHandlers() {
  protocol.handle('app', request => {
    const requested = decodeURIComponent(new URL(request.url).pathname)
    const filePath = resolveInside(__dirname, requested === '/' ? 'index.html' : requested)
    return filePath ? serveFile(filePath) : notFound()
  })

  protocol.handle('wm-audio', request => {
    const requested = decodeURIComponent(request.url.replace(/^wm-audio:\/\//, ''))
    const filePath = resolveInside(__static, requested)
    return filePath ? serveFile(filePath) : notFound()
  })

  protocol.handle('local-file', request => {
    // local-file:///Users/me/a.mp3 on macOS and Linux, local-file:///C:/Users/me/a.mp3 on Windows
    const requested = decodeURIComponent(request.url.replace(/^local-file:\/\//, ''))
    return serveFile(process.platform === 'win32' ? requested.replace(/^\/+/, '') : requested)
  })
}
