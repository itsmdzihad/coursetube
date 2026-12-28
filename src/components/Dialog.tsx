import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

interface DialogProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}

export function Dialog({ title, onClose, children, wide }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    dialog.querySelector('input')?.select();
    return () => dialog.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className={`dialog glass animate-modal-in ${wide ? 'dialog-wide' : ''}`}
      onCancel={onClose}
      onClick={(event) => {
        event.stopPropagation();
        if (event.target === ref.current) onClose();
      }}
    >
      <div className="dialog-body">
        <div className="flex items-center justify-between gap-3">
          <h2 className="min-w-0 truncate text-lg font-bold tracking-tight" id={titleId} title={title}>{title}</h2>
          <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}><X size={19} /></button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
