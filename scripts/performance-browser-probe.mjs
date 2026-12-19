// Repeatable Chromium lab measurements. Analytics and third-party tracking are blocked.
import { spawn } from 'node:child_process'
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

const base = process.argv[2] || 'https://www.3dprintingbg.com'
const output = process.argv[3]
const chrome = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'
const parent = await realpath(tmpdir())
const profile = await mkdtemp(join(parent, 'printingbg-perf-'))
const browser = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank'], { windowsHide: true })
let socket
try {
  const endpoint = await new Promise((ok, fail) => {
    let stderr = ''
    const timer = setTimeout(() => fail(new Error('Chrome startup timed out')), 15000)
    browser.once('error', fail)
    browser.stderr.on('data', chunk => {
      stderr += chunk
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/)
      if (match) { clearTimeout(timer); ok(new URL(match[1])) }
    })
  })
  const pages = await (await fetch('http://' + endpoint.host + '/json/list')).json()
  socket = new WebSocket(pages.find(p => p.type === 'page').webSocketDebuggerUrl)
  await new Promise((ok, fail) => { socket.onopen = ok; socket.onerror = fail })
  let id = 0, requests = new Map()
  const pending = new Map()
  let traceComplete
  socket.onmessage = event => {
    const message = JSON.parse(event.data)
    if (message.method === 'Tracing.tracingComplete') traceComplete?.(message.params.stream)
    if (message.id && pending.has(message.id)) {
      const { ok, fail } = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) fail(new Error(message.error.message)); else ok(message.result)
    }
    const p = message.params
    if (message.method === 'Network.requestWillBeSent') {
      let url
      try { const u = new URL(p.request.url); url = u.origin + u.pathname } catch { url = 'other' }
      requests.set(p.requestId, { url, start: p.timestamp, type: p.type })
    }
    if (message.method === 'Network.responseReceived') {
      const r = requests.get(p.requestId)
      if (r) {
        r.type = p.type
        r.cached = !!(p.response.fromDiskCache || p.response.fromMemoryCache || p.response.fromServiceWorker)
        const headers = Object.fromEntries(Object.entries(p.response.headers).map(([k,v]) => [k.toLowerCase(),v]))
        r.vercelCache = headers['x-vercel-cache'] || null
        r.serverTiming = headers['server-timing'] || null
      }
    }
    if (message.method === 'Network.loadingFinished') {
      const r = requests.get(p.requestId)
      if (r) { r.bytes = p.encodedDataLength; r.ms = Math.round((p.timestamp - r.start) * 1000) }
    }
  }
  const call = (method, params = {}) => new Promise((ok, fail) => {
    const requestId = ++id
    pending.set(requestId, { ok, fail })
    socket.send(JSON.stringify({ id: requestId, method, params }))
  })
  await call('Page.enable')
  await call('Network.enable')
  await call('Network.setBlockedURLs', { urls: ['*google-analytics.com*','*googletagmanager.com*','*doubleclick.net*','*analytics.google.com*'] })
  await call('Network.setBypassServiceWorker', { bypass: true })
  await call('Network.emulateNetworkConditions', { offline:false, latency:150, downloadThroughput:200000, uploadThroughput:93750 })
  await call('Emulation.setDeviceMetricsOverride', { width:390, height:844, deviceScaleFactor:2, mobile:true })
  await call('Emulation.setCPUThrottlingRate', { rate:4 })
  await call('Page.addScriptToEvaluateOnNewDocument', { source: `
    window.__perfProbe = { lcp:null, cls:0, long:[] };
    new PerformanceObserver(list => { for (const e of list.getEntries()) {
      const el=e.element; window.__perfProbe.lcp={ time:e.startTime, url:e.url,
        element:el ? el.tagName.toLowerCase() + (el.id ? '#'+el.id : '') +
          (typeof el.className==='string' && el.className ? '.'+el.className.trim().split(/\\s+/).slice(0,3).join('.') : '') : null };
    }}).observe({type:'largest-contentful-paint',buffered:true});
    new PerformanceObserver(list => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.__perfProbe.cls+=e.value }).observe({type:'layout-shift',buffered:true});
    new PerformanceObserver(list => { for (const e of list.getEntries()) window.__perfProbe.long.push([e.startTime,e.duration]) }).observe({type:'longtask',buffered:true});
  ` })
  const results = []
  const paths = process.env.PERF_PATHS ? JSON.parse(process.env.PERF_PATHS) : ['/', '/stores', '/grad/varna']
  const runs = Number(process.env.PERF_RUNS || 5)
  for (const path of paths) for (let run = 1; run <= runs; run++) {
    await call('Network.clearBrowserCache')
    for (const visit of ['cold','warm']) {
      const captureTrace = !!process.env.PERF_TRACE_OUTPUT && path === paths[0] && run === 1 && visit === 'cold'
      if (captureTrace) await call('Tracing.start', {
        categories:'devtools.timeline,blink.user_timing,loading,v8', transferMode:'ReturnAsStream',
      })
      requests = new Map()
      // Navigate away first so a repeat is a full navigation, not a same-document change.
      await call('Page.navigate', { url:'about:blank' })
      await call('Page.navigate', { url:base + path })
      const deadline = Date.now() + 30000
      let ready = false
      while (Date.now() < deadline) {
        await new Promise(ok => setTimeout(ok, 500))
        const r = await call('Runtime.evaluate', { returnByValue:true, expression:
          'location.pathname === ' + JSON.stringify(path) + ' && document.readyState === "complete"' })
        if (r.result.value) { ready = true; break }
      }
      if (!ready) throw new Error('Navigation timed out: ' + path)
      await new Promise(ok => setTimeout(ok, 2500))
      const r = await call('Runtime.evaluate', { returnByValue:true, expression: `(() => {
        const p=window.__perfProbe, n=performance.getEntriesByType('navigation')[0];
        const f=performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null;
        const ttfb=n?.responseStart ?? 0, lcp=p.lcp?.time ?? null;
        // A later request for the same URL can occur after the LCP paint.
        const resource=p.lcp?.url && lcp != null
          ? performance.getEntriesByName(p.lcp.url).filter(e => e.responseEnd <= lcp + 2).at(-1)
          : null;
        const start=resource ? Math.max(ttfb,resource.startTime) : ttfb;
        const end=resource ? Math.max(start,resource.responseEnd) : ttfb;
        return { ttfb, fcp:f, lcp, element:p.lcp?.element, lcpUrl:p.lcp?.url ? new URL(p.lcp.url).pathname : null,
          lcpParts:lcp == null ? null : [ttfb,start-ttfb,end-start,Math.max(0,lcp-end)],
          cls:p.cls, blocking:p.long.filter(([s])=>s >= (f ?? 0)).reduce((a,[,d])=>a+Math.max(0,d-50),0),
          domInteractive:n?.domInteractive, load:n?.loadEventEnd };
      })()` })
      const metrics = r.result.value
      if (captureTrace) {
        const complete = new Promise(ok => { traceComplete = ok })
        await call('Tracing.end')
        const stream = await complete
        let content = ''
        for (;;) {
          const part = await call('IO.read', { handle:stream })
          content += part.base64Encoded ? Buffer.from(part.data, 'base64').toString('utf8') : part.data
          if (part.eof) break
        }
        await call('IO.close', { handle:stream })
        const events = JSON.parse(content).traceEvents
        const summary = {}
        const names = new Set(['RunTask','EvaluateScript','FunctionCall','ParseHTML','Layout','Paint','UpdateLayoutTree','RunMicrotasks'])
        for (const e of events) if (e.ph === 'X' && (names.has(e.name) || /hydrat/i.test(e.name))) {
          const row = summary[e.name] ??= { count:0, durationMs:0 }
          row.count++; row.durationMs += (e.dur ?? 0) / 1000
        }
        await writeFile(process.env.PERF_TRACE_OUTPUT, JSON.stringify(summary, null, 2))
      }
      const network = [...requests.values()].filter(r => r.url !== 'other')
      const resources = {}
      for (const item of network) {
        const group = resources[item.type] ??= { count:0, bytes:0, ms:0 }
        group.count++; group.bytes += item.bytes ?? 0; group.ms += item.ms ?? 0
      }
      results.push({ path, run, visit, ...metrics, resources,
        documentCache:network.find(r => r.type === 'Document')?.vercelCache ?? null,
        serverTiming:network.find(r => r.type === 'Document')?.serverTiming ?? null,
        waterfall:network.filter(r => r.type === 'Document' || r.type === 'Script' || r.type === 'Stylesheet' || r.type === 'Fetch' ||
          r.url?.includes(metrics.lcpUrl ?? '___')).map(({url,type,ms,bytes,cached})=>({url,type,ms,bytes,cached})) })
      console.log(path, run, visit, 'LCP', Math.round(metrics.lcp ?? 0), 'TTFB', Math.round(metrics.ttfb))
    }
  }
  if (output) await writeFile(output, JSON.stringify(results, null, 2))
} finally {
  socket?.close()
  browser.kill()
  if (browser.exitCode === null) await new Promise(ok => { browser.once('exit', ok); setTimeout(ok, 4000).unref() })
  const actual = await realpath(profile).catch(() => null)
  if (actual && dirname(resolve(actual)) === resolve(parent) && actual.startsWith(join(parent, 'printingbg-perf-'))) {
    await rm(actual, { recursive:true, force:true, maxRetries:5, retryDelay:300 })
  }
}
