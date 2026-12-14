import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, Ellipsis, Pencil, Pin, PinOff, Trash2 } from 'lucide-react';
import type { Dict } from '../i18n';
import { SidebarMenu } from './SidebarMenu';

type Props = {
  children: ReactNode;
  dict: Dict;
  label: string;
  visible: boolean;
  pinned: boolean;
  position?: { index: number; total: number };
  onMove(index: number, direction: -1 | 1): void;
  onPin(): void;
  onRename?: () => void;
  onDelete?: () => void;
};

/** Keep long chat titles readable. Mouse, touch and keyboard share one menu. */
export function SidebarThread({
  children, dict, label, visible, pinned, position, onMove, onPin, onRename, onDelete,
}: Props) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement | null>(null);
  const actionLabel = `${label} · ${dict.moreActions}`;
  useEffect(() => { if (!visible) setOpen(false); }, [visible]);
  const actions = () => [
    ...(position && position.total > 1 ? [
      { id: 'up', label: dict.moveUp, icon: <ArrowUp size={15} />, disabled: position.index === 0,
        onSelect: () => onMove(position.index, -1) },
      { id: 'down', label: dict.moveDown, icon: <ArrowDown size={15} />, disabled: position.index === position.total - 1,
        onSelect: () => onMove(position.index, 1) },
    ] : []),
    { id: 'pin', label: pinned ? dict.unpinItem : dict.pinItem,
      icon: pinned ? <PinOff size={15} /> : <Pin size={15} />, onSelect: onPin },
    ...(onRename ? [{ id: 'rename', label: dict.renameSession, icon: <Pencil size={15} />, onSelect: onRename }] : []),
    ...(onDelete ? [{ id: 'delete', divider: true, label: dict.deleteSession, icon: <Trash2 size={15} />, onSelect: onDelete }] : []),
  ];

  return (
    <div className="thread-row" data-menu={open}
      onContextMenu={e => {
        e.preventDefault();
        anchor.current = e.currentTarget.querySelector('.thread');
        setOpen(true);
      }}
      onKeyDown={e => {
        if (e.defaultPrevented || !(e.target instanceof HTMLButtonElement) || !e.target.matches('.thread')) return;
        if (e.key === 'F2' && onRename) {
          e.preventDefault();
          onRename();
        } else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
          e.preventDefault();
          anchor.current = e.target;
          setOpen(true);
        }
      }}>
      {children}
      <button type="button" className="thread-options" aria-haspopup="menu" aria-expanded={open}
        aria-label={actionLabel}
        onClick={e => { anchor.current = e.currentTarget; setOpen(!open); }}>
        <Ellipsis size={16} />
      </button>
      {visible && open && <SidebarMenu anchor={anchor} label={actionLabel} placement="right"
        items={actions().filter(action => !('disabled' in action && action.disabled))}
        onClose={() => setOpen(false)} />}
    </div>
  );
}
