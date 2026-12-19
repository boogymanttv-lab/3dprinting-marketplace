// Local Chromium lab probe. No consent is granted and analytics requests are blocked.
import { spawn } from 'node:child_process'
import { mkdtemp, rm, realpath } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, dirname } from 'node:path'

const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const parent = await realpath(tmpdir())
const profile = await mkdtemp(join(parent, 'printingbg-seo-'))
const browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true })
let socket
try {
  const endpoint = await new Promise((ok, fail) => {
    let output = ''
    const timer = setTimeout(() => fail(new Error('Chrome startup timed out')), 15000)
    browser.once('error', fail)
    browser.stderr.on('data', chunk => {
      output += chunk
      const match = output.match(/DevTools listening on (ws:\/\/[^\s]+)/)
      if (match) { clearTimeout(timer); ok(new URL(match[1])) }
    })
  })
  const pages = await (await fetch('http://' + endpoint.host + '/json/list')).json()
  socket = new WebSocket(pages.find(page => page.type === 'page').webSocketDebuggerUrl)
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail })
  let id = 0
  const pending = new Map()
  socket.onmessage = event => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      const { ok, fail } = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) fail(new Error(message.error.message)); else ok(message.result)
    }
  }
  const call = (method, params = {}) => new Promise((ok, fail) => {
    const requestId = ++id
    pending.set(requestId, { ok, fail })
    socket.send(JSON.stringify({ id: requestId, method, params }))
  })
  await call('Page.enable')
  await call('Network.enable')
  await call('Network.setBlockedURLs', { urls: ['*google-analytics.com*', '*googletagmanager.com*', '*analytics.google.com*', '*doubleclick.net*'] })
  await call('Network.setCacheDisabled', { cacheDisabled: true })
  await call('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 200000, uploadThroughput: 93750 })
  await call('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__seoLab = { lcp: null, cls: 0 };
    new PerformanceObserver(list => { for (const e of list.getEntries()) window.__seoLab.lcp = e.startTime }).observe({type:'largest-contentful-paint', buffered:true});
    new PerformanceObserver(list => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__seoLab.cls += e.value }).observe({type:'layout-shift', buffered:true});
  ` })
  for (const path of ['/', '/stores', '/grad/varna']) {
    await call('Page.navigate', { url: 'https://www.3dprintingbg.com' + path })
    await new Promise(ok => setTimeout(ok, 8000))
    const result = await call('Runtime.evaluate', { returnByValue: true, expression: `JSON.stringify({
      url: location.pathname, ...window.__seoLab,
      ttfb: performance.getEntriesByType('navigation')[0]?.responseStart,
      transferBytes: performance.getEntriesByType('resource').reduce((n,e)=>n+e.transferSize,0),
      ready: document.readyState
    })` })
    console.log(result.result.value)
  }
} finally {
  socket?.close()
  browser.kill()
  await new Promise(ok => browser.once('exit', ok).unref())
  const actual = await realpath(profile).catch(() => null)
  if (actual && dirname(resolve(actual)) === resolve(parent) && actual.startsWith(join(parent, 'printingbg-seo-'))) {
    await rm(actual, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
}
