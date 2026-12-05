export default function Loading() {
  return (
    <div className="max-w-6xl mx-auto px-4 py-8 animate-pulse" aria-busy="true">
      <div className="grid md:grid-cols-[1fr_380px] gap-6">
        <div className="rounded-2xl aspect-[4/3]" style={{ background: 'var(--bg3)' }} />
        <div className="rounded-2xl border p-6 space-y-4" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
          <div className="h-3 w-24 rounded" style={{ background: 'var(--bg3)' }} />
          <div className="h-6 w-4/5 rounded" style={{ background: 'var(--bg3)' }} />
          <div className="h-8 w-32 rounded" style={{ background: 'var(--bg3)' }} />
          <div className="h-40 rounded-xl" style={{ background: 'var(--bg3)' }} />
          <div className="h-12 rounded-xl" style={{ background: 'var(--bg3)' }} />
        </div>
      </div>
    </div>
  )
}
