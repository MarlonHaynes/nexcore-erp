import { createContext, useContext, useState, useCallback } from 'react';
import { CheckCircle, XCircle, AlertTriangle, Info, X } from 'lucide-react';

const ToastContext = createContext(null);

let toastId = 0;

const ICONS = {
  success: CheckCircle,
  error:   XCircle,
  warning: AlertTriangle,
  info:    Info,
};

const STYLES = {
  success: 'border-emerald-800 bg-emerald-950',
  error:   'border-red-800 bg-red-950',
  warning: 'border-amber-800 bg-amber-950',
  info:    'border-indigo-800 bg-indigo-950',
};

const TEXT = {
  success: 'text-emerald-400',
  error:   'text-red-400',
  warning: 'text-amber-400',
  info:    'text-indigo-400',
};

function Toast({ toast, onRemove }) {
  const Icon = ICONS[toast.type];
  return (
    <div className={`flex items-start gap-3 px-4 py-3 rounded-lg border shadow-2xl min-w-72 max-w-96 animate-slide-in ${STYLES[toast.type]}`}>
      <Icon size={16} className={`mt-0.5 shrink-0 ${TEXT[toast.type]}`} />
      <div className="flex-1 min-w-0">
        {toast.title && <p className="text-sm font-semibold text-gray-200 leading-tight">{toast.title}</p>}
        <p className={`text-xs leading-snug mt-0.5 ${TEXT[toast.type]}`}>{toast.message}</p>
      </div>
      <button onClick={() => onRemove(toast.id)} className="text-gray-600 hover:text-gray-400 mt-0.5 shrink-0">
        <X size={14} />
      </button>
    </div>
  );
}

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const push = useCallback((type, message, title, duration = 4000) => {
    const id = ++toastId;
    setToasts(t => [...t, { id, type, message, title }]);
    if (duration > 0) setTimeout(() => remove(id), duration);
  }, []);

  function remove(id) { setToasts(t => t.filter(x => x.id !== id)); }

  const toast = {
    success: (msg, title) => push('success', msg, title),
    error:   (msg, title) => push('error',   msg, title),
    warning: (msg, title) => push('warning', msg, title),
    info:    (msg, title) => push('info',    msg, title),
  };

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="fixed bottom-5 right-5 flex flex-col gap-2 z-[100]">
        {toasts.map(t => <Toast key={t.id} toast={t} onRemove={remove} />)}
      </div>
    </ToastContext.Provider>
  );
}

// Exporting the hook beside the provider is the standard context pattern. The
// rule only concerns dev hot-reload (edits here trigger a full page reload).
// eslint-disable-next-line react-refresh/only-export-components
export const useToast = () => useContext(ToastContext);
