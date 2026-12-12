import { useEffect } from 'react';
import { CopyPlus, GitBranch, Loader2, MessageSquare, Sparkles, X } from 'lucide-react';
import type { SessionTreeNode, SessionTreeResult } from '@shared/types';
import { localizeNotice, type Dict } from '../i18n';

type BranchTreeModalProps = {
  open: boolean;
  tree: SessionTreeResult | null;
  loading: boolean;
  busy: boolean;
  dict: Dict;
  onClose(): void;
  onFork(entryId: string): void;
  onClone(): void;
};

function TreeNodeRow({
  node,
  depth,
  forkableIds,
  busy,
  dict,
  onFork,
}: {
  node: SessionTreeNode;
  depth: number;
  forkableIds: Set<string>;
  busy: boolean;
  dict: Dict;
  onFork(entryId: string): void;
}) {
  const canFork = node.role === 'user' && (forkableIds.size === 0 || forkableIds.has(node.id));
  const indent = Math.min(depth, 6) * 16;
  const preview = node.type === 'compaction'
    ? localizeNotice(node.preview, dict)
    : node.role === 'assistant'
      ? node.preview.replace(/^\[Tools: (.+)\]$/, `[${dict.toolGeneric} $1]`)
      : node.preview;

  return (
    <>
      <div
        className={`tree-row${node.isActiveBranch ? ' is-active' : ''}${node.isLeaf ? ' is-leaf' : ''}`}
        style={{ paddingLeft: `${12 + indent}px` }}
      >
        <span className={`tree-dot role-${node.role ?? node.type}`} />
        <span className="tree-icon">
          {node.role === 'user' ? <MessageSquare size={12} /> : <Sparkles size={12} />}
        </span>
        <span className="tree-preview" title={preview}>
          {preview}
        </span>
        {node.isLeaf ? <span className="tree-badge">{dict.branchLeafBadge}</span> : null}
        {canFork ? (
          <button
            type="button"
            className="tree-fork-btn"
            disabled={busy}
            onClick={() => onFork(node.id)}
            title={dict.forkFromHere}
          >
            <GitBranch size={11.5} />
            <span>{dict.forkFromHere}</span>
          </button>
        ) : null}
      </div>
      {node.children.map((child) => (
        <TreeNodeRow
          key={child.id}
          node={child}
          depth={node.children.length > 1 ? depth + 1 : depth}
          forkableIds={forkableIds}
          busy={busy}
          dict={dict}
          onFork={onFork}
        />
      ))}
    </>
  );
}

export default function BranchTreeModal({
  open,
  tree,
  loading,
  busy,
  dict,
  onClose,
  onFork,
  onClone,
}: BranchTreeModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
      if (document.querySelector('.modal-ext-ui, .img-lightbox')) return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  const forkableIds = new Set((tree?.forkMessages ?? []).map((m) => m.entryId));

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={dict.branchTreeTitle}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal modal-tree">
        <div className="modal-head">
          <div className="pkg-head-title">
            <GitBranch size={15} />
            <h2>{dict.branchTreeTitle}</h2>
          </div>
          <div className="pkg-head-actions">
            <button
              type="button"
              className="tb-btn"
              disabled={busy || loading || !tree || tree.totalNodes === 0}
              onClick={onClone}
            >
              {busy ? <Loader2 size={12.5} className="spin" /> : <CopyPlus size={12.5} />}
              <span>{dict.branchClone}</span>
            </button>
            <button
              type="button"
              className="icon-btn"
              onClick={onClose}
              title={dict.close}
              aria-label={dict.close}
            >
              <X size={15} />
            </button>
          </div>
        </div>

        <div className="tree-body">
          {loading ? (
            <div className="pkg-state">
              <Loader2 size={16} className="spin" />
            </div>
          ) : !tree || tree.roots.length === 0 ? (
            <div className="pkg-state">{dict.branchEmpty}</div>
          ) : (
            tree.roots.map((root) => (
              <TreeNodeRow
                key={root.id}
                node={root}
                depth={0}
                forkableIds={forkableIds}
                busy={busy}
                dict={dict}
                onFork={onFork}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
}
