// A bare Electron main for scripts/record-lights.mjs: one window per light mode, never shown on
// screen (it paints while hidden, which is all the recorder needs). No helper, no API, no settings.
const { app, BrowserWindow } = require('electron')
const path = require('node:path')
app.whenReady().then(() => {
  const file = path.join(__dirname, '..', 'out', 'renderer', 'index.html')
  globalThis.openLights = (hash) => {
    const w = new BrowserWindow({ width: 560, height: 300, useContentSize: true, frame: false, show: false, paintWhenInitiallyHidden: true, webPreferences: { backgroundThrottling: false } })
    return w.loadFile(file, { hash })
  }
  globalThis.openLights('lights')
})
app.on('window-all-closed', () => {})
