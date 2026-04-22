export function Spinner({ className = "w-8 h-8", label }: { className?: string; label?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 gap-3">
      <svg className={`${className} text-indigo-600 animate-spin`} viewBox="0 0 24 24" fill="none">
        <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="3" className="opacity-20" />
        <path d="M12 2a10 10 0 0 1 10 10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
      {label && <p className="text-sm text-stone-500">{label}</p>}
    </div>
  );
}
