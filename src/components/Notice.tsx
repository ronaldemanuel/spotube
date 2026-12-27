import type { ReactNode } from 'react';

export type NoticeTone = 'info' | 'warning' | 'error';

export type NoticeProps = {
  tone: NoticeTone;
  title?: string;
  children: ReactNode;
  action?: { label: string; onClick: () => void };
};

export function Notice({ tone, title, children, action }: NoticeProps) {
  return (
    <div className={`notice notice-${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      <div className="notice-body">
        {title && <strong className="notice-title">{title}</strong>}
        {children}
      </div>
      {action && (
        <button type="button" className="btn-quiet" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
}
