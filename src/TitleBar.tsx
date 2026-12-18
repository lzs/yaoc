import { useEffect, useState, type ReactNode } from 'react';
import { Blend, Copy, Minus, Pin, PinOff, Square, X } from 'lucide-react';

function windowAction(action: 'minimize' | 'toggleMaximize' | 'close' | 'startDragging') {
  void window.openclawApi?.windowAction?.(action).catch(console.error);
}

export default function TitleBar({
  platform,
  companion,
  companionTranslucent,
  onToggleCompanion,
  onToggleCompanionTranslucency,
  children,
}: {
  platform?: string;
  companion: boolean;
  companionTranslucent: boolean;
  onToggleCompanion?: () => void;
  onToggleCompanionTranslucency?: () => void;
  children: ReactNode;
}) {
  const [maximized, setMaximized] = useState(false);
  const macOS = platform === 'darwin';
  useEffect(() => {
    const api = window.openclawApi;
    let disposed = false;
    let receivedEvent = false;
    const unsubscribe = api?.onWindowMaximized?.((value) => {
      receivedEvent = true;
      setMaximized(value);
    });
    void api
      ?.getWindowMaximized?.()
      .then((value) => {
        if (!disposed && !receivedEvent) setMaximized(value);
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, []);

  return (
    <header
      className={`topbar integrated-titlebar${macOS ? ' macos-titlebar' : ''}`}
      onMouseDown={(event) => {
        if (
          event.button !== 0 ||
          (event.target as HTMLElement).closest('button, select, input, a, [role="button"]')
        )
          return;
        event.preventDefault();
        if (event.detail !== 2 || !companion) {
          windowAction(event.detail === 2 ? 'toggleMaximize' : 'startDragging');
        }
      }}
    >
      {children}
      {!macOS && (
        <div className="window-controls" role="group" aria-label="Window controls">
          {companion && onToggleCompanionTranslucency && (
            <button
              type="button"
              className="window-control"
              aria-label="Translucent window"
              aria-pressed={companionTranslucent}
              title={
                companionTranslucent
                  ? 'Make companion window opaque'
                  : 'Make companion window translucent'
              }
              onClick={onToggleCompanionTranslucency}
            >
              <Blend size={15} aria-hidden="true" />
            </button>
          )}
          {onToggleCompanion && (
            <button
              type="button"
              className="window-control"
              aria-label="Companion mode"
              aria-pressed={companion}
              aria-keyshortcuts="Alt+Shift+M"
              title={
                companion ? 'Exit companion mode (Alt+Shift+M)' : 'Companion mode (Alt+Shift+M)'
              }
              onClick={onToggleCompanion}
            >
              {companion ? (
                <PinOff size={15} aria-hidden="true" />
              ) : (
                <Pin size={15} aria-hidden="true" />
              )}
            </button>
          )}
          <button
            type="button"
            className="window-control"
            aria-label="Minimize window"
            title="Minimize"
            onClick={() => windowAction('minimize')}
          >
            <Minus size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="window-control window-maximize"
            aria-label={maximized ? 'Restore window' : 'Maximize window'}
            title={maximized ? 'Restore' : 'Maximize'}
            onClick={() => windowAction('toggleMaximize')}
          >
            {maximized ? (
              <Copy size={12} aria-hidden="true" />
            ) : (
              <Square size={12} aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            className="window-control window-close"
            aria-label="Close window"
            title="Close"
            onClick={() => windowAction('close')}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      )}
    </header>
  );
}
