export default function InternalLoading() {
  return (
    <div className="w-full animate-pulse space-y-5">
      <div className="space-y-2 border-b border-border pb-4">
        <div className="h-3 w-36 rounded bg-subtle" />
        <div className="h-7 w-64 rounded bg-subtle" />
        <div className="h-4 w-96 max-w-full rounded bg-subtle" />
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="surface-card h-28 p-5">
            <div className="h-3 w-28 rounded bg-subtle" />
            <div className="mt-5 h-7 w-20 rounded bg-subtle" />
          </div>
        ))}
      </div>
      <div className="surface-card h-72 p-5">
        <div className="h-4 w-48 rounded bg-subtle" />
        <div className="mt-4 space-y-3">
          <div className="h-9 w-full rounded bg-subtle" />
          <div className="h-9 w-full rounded bg-subtle" />
          <div className="h-9 w-full rounded bg-subtle" />
          <div className="h-9 w-5/6 rounded bg-subtle" />
        </div>
      </div>
    </div>
  );
}
