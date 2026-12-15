import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent as ReactDragEvent, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { GripVertical, Pin } from 'lucide-react';
import type { SidebarConfig, SidebarNavItemId } from '../ui-types';

export type SidebarCustomizeItem = {
  id: SidebarNavItemId;
  label: string;
  icon: ReactNode;
};

export type SidebarCustomizeLabels = {
  title: string;
  pinned: string;
  hidden: string;
  dragHint: string;
  done: string;
  pin: string;
  unpin: string;
  dragItem: string;
};

type Section = 'pinned' | 'hidden';
type Props = {
  anchor: RefObject<HTMLButtonElement | null>;
  navOrder: SidebarNavItemId[];
  visibleNavItems: Record<SidebarNavItemId, boolean>;
  items: SidebarCustomizeItem[];
  labels: SidebarCustomizeLabels;
  onChange(patch: Pick<SidebarConfig, 'navOrder' | 'visibleNavItems'>): void;
  onClose(): void;
};

/**
 * Sidebar shortcut organizer. Pinned items live in the rail, hidden items sit
 * under More; both lists share the persisted rail order and support dragging
 * between sections. More itself is fixed at the end.
 */
export function SidebarCustomize({
  anchor, navOrder, visibleNavItems, items, labels, onChange, onClose,
}: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const lists = {
    pinned: useRef<HTMLDivElement>(null),
    hidden: useRef<HTMLDivElement>(null),
  };
  const dragId = useRef<SidebarNavItemId | null>(null);
  const [dragging, setDragging] = useState<SidebarNavItemId | null>(null);
  const [drop, setDrop] = useState<{ section: Section; index: number } | null>(null);

  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const order = navOrder.filter((id) => id !== 'more' && byId.has(id));
  const pinnedIds = order.filter((id) => visibleNavItems[id]);
  const hiddenIds = order.filter((id) => !visibleNavItems[id]);

  const commit = (pinned: SidebarNavItemId[], hidden: SidebarNavItemId[]) => {
    const nextVisible: Record<SidebarNavItemId, boolean> = { ...visibleNavItems, more: true };
    for (const id of order) nextVisible[id] = pinned.includes(id);
    onChange({
      navOrder: [...pinned, ...hidden, 'more'],
      visibleNavItems: nextVisible,
    });
  };

  const togglePin = (id: SidebarNavItemId, section: Section) => {
    const nextPinned = pinnedIds.filter((item) => item !== id);
    const nextHidden = hiddenIds.filter((item) => item !== id);
    if (section === 'pinned') nextHidden.push(id);
    else nextPinned.push(id);
    commit(nextPinned, nextHidden);
  };

  const dropIndex = (section: Section, clientY: number): number => {
    const list = lists[section].current;
    if (!list) return 0;
    const rows = Array.from(list.querySelectorAll<HTMLElement>('.sc-row'));
    const index = rows.findIndex((row) => {
      const bounds = row.getBoundingClientRect();
      return clientY < bounds.top + bounds.height / 2;
    });
    return index < 0 ? rows.length : index;
  };

  const onDragOver = (section: Section) => (event: ReactDragEvent<HTMLDivElement>) => {
    if (!dragId.current) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const index = dropIndex(section, event.clientY);
    setDrop((prev) => prev && prev.section === section && prev.index === index
      ? prev
      : { section, index });
  };

  const onDrop = (section: Section) => (event: ReactDragEvent<HTMLDivElement>) => {
    const id = dragId.current;
    if (!id) return;
    event.preventDefault();
    const fromPinned = pinnedIds.includes(id);
    const fromSection: Section = fromPinned ? 'pinned' : 'hidden';
    const sourceIndex = (fromPinned ? pinnedIds : hiddenIds).indexOf(id);
    const targetIndex = dropIndex(section, event.clientY);
    const nextPinned = pinnedIds.filter((item) => item !== id);
    const nextHidden = hiddenIds.filter((item) => item !== id);
    let insertAt = targetIndex;
    if (fromSection === section && sourceIndex > -1 && targetIndex > sourceIndex) insertAt -= 1;
    const target = section === 'pinned' ? nextPinned : nextHidden;
    insertAt = Math.max(0, Math.min(insertAt, target.length));
    target.splice(insertAt, 0, id);
    dragId.current = null;
    setDragging(null);
    setDrop(null);
    commit(nextPinned, nextHidden);
  };

  const startDrag = (id: SidebarNavItemId) => (event: ReactDragEvent<HTMLButtonElement>) => {
    dragId.current = id;
    setDragging(id);
    setDrop(null);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-safina-nav', id);
    event.dataTransfer.setData('text/plain', id);
  };

  const endDrag = () => {
    dragId.current = null;
    setDragging(null);
    setDrop(null);
  };

  useLayoutEffect(() => {
    const place = () => {
      const el = panel.current;
      const trigger = anchor.current;
      if (!el || !trigger) return;
      const bounds = trigger.getBoundingClientRect();
      const left = Math.max(8, Math.min(bounds.right + 6, innerWidth - el.offsetWidth - 8));
      const top = Math.max(8, Math.min(bounds.top - 6, innerHeight - el.offsetHeight - 8));
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [anchor]);

  useEffect(() => {
    panel.current?.querySelector<HTMLButtonElement>('.sc-pin')?.focus({ preventScroll: true });
    const onDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !panel.current?.contains(event.target)) onClose();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      anchor.current?.focus({ preventScroll: true });
      onClose();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [anchor, onClose]);

  const close = () => {
    anchor.current?.focus({ preventScroll: true });
    onClose();
  };

  const row = (id: SidebarNavItemId, section: Section) => {
    const item = byId.get(id);
    if (!item) return null;
    const pinned = section === 'pinned';
    const action = pinned ? labels.unpin : labels.pin;
    return (
      <div key={id} className={`sc-row${dragging === id ? ' is-dragging' : ''}`} data-nav={id}>
        <span className="sc-row-ico" aria-hidden="true">{item.icon}</span>
        <span className="sc-row-label">{item.label}</span>
        <button type="button" className="sc-pin" aria-pressed={pinned}
          aria-label={`${action}：${item.label}`} title={action}
          onClick={() => togglePin(id, section)}>
          <Pin size={15} fill={pinned ? 'currentColor' : 'none'} />
        </button>
        <button type="button" className="sc-grip" draggable data-nav-grip={id}
          aria-label={`${labels.dragItem}：${item.label}`} title={labels.dragItem}
          onDragStart={startDrag(id)} onDragEnd={endDrag}>
          <GripVertical size={15} />
        </button>
      </div>
    );
  };

  const section = (id: Section, ids: SidebarNavItemId[], label: string) => (
    <div className="sc-section" data-section={id}
      onDragOver={onDragOver(id)}
      onDrop={onDrop(id)}>
      <div className="sc-label">{label}</div>
      <div className="sc-list" ref={lists[id]}>
        {ids.map((itemId, index) => (
          <Fragment key={itemId}>
            {drop?.section === id && drop.index === index ? <div className="sc-drop-line" /> : null}
            {row(itemId, id)}
          </Fragment>
        ))}
        {drop?.section === id && drop.index === ids.length ? <div className="sc-drop-line" /> : null}
      </div>
    </div>
  );

  return createPortal(
    <div ref={panel} className="side-custom-pop" role="dialog" aria-label={labels.title}>
      <div className="sc-scroll">
        {section('pinned', pinnedIds, labels.pinned)}
        <hr className="sc-divider" />
        {section('hidden', hiddenIds, labels.hidden)}
      </div>
      <div className="sc-foot">
        <span className="sc-hint">{labels.dragHint}</span>
        <button type="button" className="sc-done" onClick={close}>{labels.done}</button>
      </div>
    </div>,
    document.body,
  );
}
