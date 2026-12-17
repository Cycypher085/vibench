// The 「演示」 panel at the bottom left of the Coordinator stories: plays the next thing the server would
// push. Only in the stories, not part of a page.

export function DemoPanel({ label, next, idle, onNext }: { label: string; next: string | null; idle: string; onNext: () => void }) {
  return (
    <aside
      aria-label="演示"
      style={{
        position: 'absolute',
        left: 12,
        bottom: 12,
        width: 256,
        padding: '10px 12px',
        borderRadius: 12,
        background: '#1d1d1d',
        color: '#f3f3f3',
        font: '12px/1.5 -apple-system, "PingFang SC", sans-serif',
        boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
        zIndex: 60,
      }}
    >
      <div style={{ opacity: 0.6, marginBottom: 6 }}>{label}</div>
      {next ? (
        <button
          type="button"
          onClick={onNext}
          style={{
            width: '100%',
            textAlign: 'left',
            padding: '6px 8px',
            borderRadius: 8,
            background: '#3a3a3a',
            color: 'inherit',
          }}
        >
          下一步：{next}
        </button>
      ) : (
        <div>{idle}</div>
      )}
    </aside>
  );
}
