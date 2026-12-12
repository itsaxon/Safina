import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronRight } from 'lucide-react';
import './SidebarMenu.css';

type Action = {
  id: string;
  label: string;
  icon: ReactNode;
  divider?: boolean;
  checked?: boolean;
  onSelect?: () => void;
  children?: Action[];
};

type Props = {
  anchor: RefObject<HTMLButtonElement>;
  placement: 'right' | 'below';
  label: string;
  items: Action[];
  onClose(): void;
};

// Both menus escape the scrolling rail. The two panels touch so the pointer
// can cross to the submenu without leaving the active row.
export function SidebarMenu({ anchor, placement, label, items, onClose }: Props) {
  const panel = useRef<HTMLDivElement>(null);
  const child = useRef<HTMLDivElement>(null);
  const [submenu, setSubmenu] = useState<string>();
  const parent = items.find(item => item.id === submenu);
  const moveIntoChild = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const el = panel.current!;
    const rect = anchor.current!.getBoundingClientRect();
    const right = placement === 'right';
    const left = right ? rect.right + 5 : rect.left - 6;
    const below = rect.bottom + 4;
    const top = right ? rect.top - 6 : below + el.offsetHeight < innerHeight - 8
      ? below : rect.top - el.offsetHeight - 4;
    el.style.left = Math.max(8, Math.min(left, innerWidth - el.offsetWidth - 8)) + 'px';
    el.style.top = Math.max(8, Math.min(top, innerHeight - el.offsetHeight - 8)) + 'px';
    el.querySelector('button')?.focus({ preventScroll: true });

    const outside = (event: Event) => {
      if (event.target instanceof Node && !el.contains(event.target) && !anchor.current?.contains(event.target)) {
        close.current();
      }
    };
    const dismiss = () => close.current();
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    document.addEventListener('scroll', outside, true);
    window.addEventListener('resize', dismiss);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('scroll', outside, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [anchor, placement]);

  function focusChild() {
    const el = child.current;
    (el?.querySelector<HTMLButtonElement>('[aria-checked="true"]') || el?.querySelector('button'))?.focus();
  }

  useLayoutEffect(() => {
    const sub = child.current;
    if (!sub) return;
    const rect = panel.current!.getBoundingClientRect();
    sub.style.left = (rect.right + sub.offsetWidth <= innerWidth - 8 ? rect.right - 2 : rect.left - sub.offsetWidth + 2) + 'px';
    sub.style.top = Math.min(rect.top, innerHeight - 8 - sub.offsetHeight) + 'px';
    if (moveIntoChild.current) focusChild();
    moveIntoChild.current = false;
  }, [submenu]);

  function dismiss() {
    anchor.current?.focus({ preventScroll: true });
    onClose();
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    const button = event.target as HTMLButtonElement;
    const inChild = child.current?.contains(button);
    const menu = inChild ? child.current! : panel.current!;
    const buttons = Array.from(menu.querySelectorAll<HTMLButtonElement>(':scope > button'));
    const current = buttons.indexOf(button);
    if (event.key === 'Tab') {
      dismiss();
      return;
    }
    if (event.key === 'Escape' || event.key === 'ArrowLeft') {
      if (inChild || submenu) {
        panel.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]')?.focus();
        setSubmenu(undefined);
      } else dismiss();
    } else if (event.key === 'ArrowRight' && button.hasAttribute('aria-haspopup')) {
      button.click();
    } else if (['Home', 'End', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1
        : (current + (event.key === 'ArrowUp' ? -1 : 1) + buttons.length) % buttons.length;
      if (!inChild) setSubmenu(undefined);
      buttons[index]?.focus();
    } else return;
    event.stopPropagation();
    event.preventDefault();
  }

  function row(item: Action) {
    const expanded = item.id === submenu;
    return (
      <Fragment key={item.id}>
        {item.divider && <hr />}
        <button
          type="button" role={item.checked == null ? 'menuitem' : 'menuitemradio'} tabIndex={-1}
          data-action={item.id} aria-checked={item.checked}
          aria-haspopup={item.children ? 'menu' : undefined}
          aria-expanded={item.children ? expanded : undefined}
          onMouseEnter={event => {
            if (item.checked != null) return;
            if (child.current?.contains(document.activeElement)) event.currentTarget.focus({ preventScroll: true });
            setSubmenu(item.children ? item.id : undefined);
          }}
          onClick={() => {
            if (item.children) {
              if (expanded) focusChild();
              else {
                moveIntoChild.current = true;
                setSubmenu(item.id);
              }
            } else {
              dismiss();
              item.onSelect?.();
            }
          }}
        >
          {item.icon}<span>{item.label}</span>
          {item.children && <ChevronRight size={14} />}
          {item.checked && <Check size={15} />}
        </button>
      </Fragment>
    );
  }

  return createPortal(
    <div ref={panel} className="side-shortcuts sidebar-menu" role="menu" aria-label={label} onKeyDown={keyDown}>
      {items.map(row)}
      {parent?.children && (
        <div ref={child} className="side-shortcuts sidebar-menu" role="menu" aria-label={parent.label}>
          {parent.children.map(row)}
        </div>
      )}
    </div>, document.body,
  );
}
