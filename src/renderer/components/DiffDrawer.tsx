import { memo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Code2,
  FileDiff,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';
import type { DiffFileEntry, WorkspaceDiffResult } from '@shared/types';
import type { Dict } from '../i18n';

type DiffDrawerProps = {
  open: boolean;
  cwd: string;
  diff: WorkspaceDiffResult | null;
  loading: boolean;
  dict: Dict;
  onClose(): void;
  onRefresh(): void;
  onOpenInEditor(cwd: string): void;
  onReviewWithAi(diff: WorkspaceDiffResult): void;
};

function renderDiffLines(rawDiff: string) {
  if (!rawDiff) return null;
  const lines = rawDiff.split(/\r?\n/);
  return (
    <pre className="diff-code">
      {lines.map((line, i) => {
        if (
          line.startsWith('diff --git') ||
          line.startsWith('index ') ||
          line.startsWith('--- ') ||
          line.startsWith('+++ ')
        ) {
          return (
            <span key={i} className="dl dl-meta">
              {line}
            </span>
          );
        }
        if (line.startsWith('@@')) {
          return (
            <span key={i} className="dl dl-hunk">
              {line}
            </span>
          );
        }
        if (line.startsWith('+')) {
          return (
            <span key={i} className="dl dl-add">
              {line}
            </span>
          );
        }
        if (line.startsWith('-')) {
          return (
            <span key={i} className="dl dl-del">
              {line}
            </span>
          );
        }
        return (
          <span key={i} className="dl">
            {line}
          </span>
        );
      })}
    </pre>
  );
}

const DiffFileItem = memo(function DiffFileItem({
  file,
  dict,
  defaultExpanded,
}: {
  file: DiffFileEntry;
  dict: Dict;
  defaultExpanded: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);

  return (
    <div className="diff-file">
      <button
        type="button"
        className="diff-file-head"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <span className={`diff-status status-${file.status === '?' ? 'U' : file.status}`}>
          {file.status}
        </span>
        <span className="diff-path mono" title={file.path}>
          {file.path}
        </span>
        <span className="diff-counts mono">
          {file.additions > 0 ? <span className="dc-add">+{file.additions}</span> : null}
          {file.deletions > 0 ? <span className="dc-del">-{file.deletions}</span> : null}
        </span>
      </button>
      {expanded ? (
        <div className="diff-file-body">
          {file.diff ? renderDiffLines(file.diff) : <div className="menu-empty">{dict.diffFileUnavailable}</div>}
        </div>
      ) : null}
    </div>
  );
});

const DiffDrawer = memo(function DiffDrawer({
  open,
  cwd,
  diff,
  loading,
  dict,
  onClose,
  onRefresh,
  onOpenInEditor,
  onReviewWithAi,
}: DiffDrawerProps) {
  if (!open) return null;

  return (
    <aside className="diff-drawer" aria-label={dict.diffTitle}>
      <div className="diff-head">
        <div className="diff-head-title">
          <FileDiff size={15} />
          <span>{dict.diffTitle}</span>
          {diff && diff.files.length > 0 ? (
            <span className="diff-summary mono">
              <span className="dc-add">+{diff.totalAdditions}</span>
              <span className="dc-del">-{diff.totalDeletions}</span>
            </span>
          ) : null}
        </div>
        <div className="diff-head-acts">
          <button
            type="button"
            className="icon-btn sm"
            onClick={onRefresh}
            disabled={loading}
            title={dict.diffRefresh}
            aria-label={dict.diffRefresh}
          >
            {loading ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
          </button>
          <button
            type="button"
            className="icon-btn sm"
            onClick={() => onOpenInEditor(cwd)}
            title={dict.openInEditor}
            aria-label={dict.openInEditor}
          >
            <Code2 size={13.5} />
          </button>
          <button
            type="button"
            className="icon-btn sm"
            onClick={onClose}
            title={dict.close}
            aria-label={dict.close}
          >
            <X size={14} />
          </button>
        </div>
      </div>

      {diff && diff.files.length > 0 ? (
        <div className="diff-subbar">
          <span className="diff-branch mono">{diff.branch ?? 'HEAD'}</span>
          <button
            type="button"
            className="diff-review-btn"
            onClick={() => onReviewWithAi(diff)}
          >
            <Sparkles size={12} />
            <span>{dict.diffReviewWithAi}</span>
          </button>
        </div>
      ) : null}

      <div className="diff-body">
        {loading && !diff ? (
          <div className="pkg-state">
            <Loader2 size={16} className="spin" />
          </div>
        ) : !diff ? (
          <div className="pkg-state">{dict.diffUnavailable}</div>
        ) : !diff.isGitRepo ? (
          <div className="pkg-state">{dict.diffNotGit}</div>
        ) : diff.files.length === 0 ? (
          <div className="pkg-state">{dict.diffClean}</div>
        ) : (
          diff.files.map((file, idx) => (
            <DiffFileItem key={`${file.status}:${file.path}`} dict={dict} file={file} defaultExpanded={idx < 3} />
          ))
        )}
      </div>
    </aside>
  );
});

export default DiffDrawer;
