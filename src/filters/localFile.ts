import { pathToFileURL } from 'url'

const PREFIX = 'local-file://'

export const toLocalFileURL = (filePath: string) => PREFIX + pathToFileURL(filePath).pathname

// Older versions stored the raw path (e.g. "local-file://C:\sounds\a b.mp3"), which is no longer a valid URL
export const normalizeLocalFileURL = (url: string) => {
  if (!url.startsWith(PREFIX)) return url
  const stored = url.slice(PREFIX.length)
  if (/^\/[^\s"<>\\^`{}|#?]*$/.test(stored)) return url
  return toLocalFileURL(stored)
}
