// Показва се мигновено при навигация, докато сървърът подготвя следващата страница
export default function Loading() {
  return (
    <div className="max-w-7xl mx-auto px-4 py-8 animate-pulse" aria-busy="true">
      <div className="h-8 w-56 rounded-lg mb-6" style={{ background: 'var(--bg3)' }} />
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {Array.from({ length: 10 }).map((_, i) => (
          <div key={i} className="rounded-2xl border overflow-hidden" style={{ background: 'var(--card)', borderColor: 'var(--border)' }}>
            <div className="aspect-[4/3]" style={{ background: 'var(--bg3)' }} />
            <div className="p-3 space-y-2">
              <div className="h-3 rounded" style={{ background: 'var(--bg3)' }} />
              <div className="h-3 w-2/3 rounded" style={{ background: 'var(--bg3)' }} />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
