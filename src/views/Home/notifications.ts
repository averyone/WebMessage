import { ipcRenderer } from 'electron'
import { reactive } from 'vue'
import { RouteLocationNormalizedLoaded, useRoute } from 'vue-router'
import { Store, useStore } from 'vuex'
import * as remote from '@electron/remote'
import axios from 'axios'

interface NotificationOptions {
  title: string
  message: string
  sound: boolean
}

let route: Nullable<RouteLocationNormalizedLoaded> = null
// eslint-disable-next-line @typescript-eslint/no-explicit-any
let store: Nullable<Store<any>> = null

const state = reactive({
  notifSound: null as Nullable<HTMLAudioElement>,
})

const fetchAvatar = async (docid: string) => {
  const url = `${store?.getters.httpURI}/contactimg?docid=${docid}&auth=${encodeURIComponent(store?.state.password)}`
  const { data } = await axios.get<ArrayBuffer>(url, { responseType: 'arraybuffer', timeout: 5000 })
  return new Uint8Array(data)
}

const sendNotification = async (options: NotificationOptions, messageData: { authorDocid: string; personId: string }) => {
  // The main process handles the case where there is no usable avatar
  const icon = await fetchAvatar(messageData.authorDocid).catch(() => undefined)

  if (!store?.state.systemSound) state.notifSound?.play()
  if (document.hasFocus() && remote.getCurrentWindow().isVisible() && route?.params.id != messageData.personId) return

  ipcRenderer.send('show_notification', {
    title: options.title,
    body: options.message,
    silent: !options.sound,
    personId: messageData.personId,
    icon,
  })
}

export { state, sendNotification }

export default () => {
  store = useStore()
  route = useRoute()

  return { state }
}
