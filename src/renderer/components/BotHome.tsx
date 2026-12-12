import { useState, type ReactNode } from 'react';
import { AlarmClock, FolderOpen, GitBranch, ListTodo, Settings2 } from 'lucide-react';
import type { BotConfig } from '@shared/bot';
import { MESSAGES, type Dict } from '../i18n';
import { getPi } from '../api';
import type { BotTaskLink } from '../bot-jobs';
import { basename, errorText } from '../utils';
import { BotAvatar } from './BotProfile';

type Props = {
  config: BotConfig;
  cwd: string;
  dict: Dict;
  onTask(link: BotTaskLink): void;
  onFolder(cwd: string | undefined): void;
  onPanel(): void;
  composer: ReactNode;
};

export function BotHome({ config, cwd, dict, onFolder, onTask, onPanel, composer }: Props) {
  const zh = dict === MESSAGES.zh;
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [confirm, setConfirm] = useState(false);
  async function folder(worker: boolean) {
    setError('');
    setPending(true);
    try {
      const api = getPi();
      const next = worker ? await api.bot!.createWorker(cwd) : await api.pickFolder?.();
      if (next) { onFolder(next); setConfirm(false); }
    } catch (err) {
      setError((zh && worker ? '无法创建独立工作区，请确认目录是已有提交的 Git 仓库。' : '') + errorText(err));
    } finally { setPending(false); }
  }
  return <div className="bot-home">
    <div className="bot-compose">
      <BotAvatar avatar={config.avatar}/>
      <h1>{config.name}<small title={zh ? '在普通对话开头输入 @pi 新建智能体对话' : 'Start a chat with @pi to create a bot job'}>@pi</small></h1>
      <p>{config.purpose || (zh ? '为我分配任务，或告诉我需要长期记住的偏好。' : 'Give me a job or tell me what to remember.')}</p>
      {config.enabled ? <>
        <div className="bot-scope">
          <button title={cwd} disabled={pending} onClick={() => void folder(false)}>
            <FolderOpen size={14}/><span>{basename(cwd) || cwd}</span></button>
          {cwd !== config.cwd && <button disabled={pending} onClick={() => onFolder(undefined)}>{zh ? '默认目录' : 'Default folder'}</button>}
          <button onClick={() => { setError(''); setConfirm(!confirm); }} disabled={pending} aria-expanded={confirm}>
            <GitBranch size={14}/>{zh ? '独立工作区' : 'New worktree'}</button>
        </div>
        {confirm && <div className="bot-confirm">
          <p>{zh ? '从当前 Git 提交创建独立分支和目录，不包含未提交的更改。工作区会保留在本机。' :
            'Create a branch and folder from the current Git commit. Uncommitted edits stay here. The new folder remains on this computer.'}</p>
          <button disabled={pending} onClick={() => setConfirm(false)}>{zh ? '取消' : 'Cancel'}</button>
          <button className="bot-primary" disabled={pending} onClick={() => void folder(true)}>{zh ? '确认创建' : 'Create worktree'}</button>
        </div>}
        {error && <p role="alert">{error}</p>}
        <div ref={node => { if (node) node.inert = pending || confirm; }} className="bot-composer-wrap">{composer}</div>
        <div className="bot-quick" ref={node => { if (node) node.inert = pending || confirm; }}>
          <button onClick={() => onTask({view:'board', cwd})}><ListTodo size={15}/>{zh ? '分配任务' : 'Assign a task'}</button>
          <button onClick={() => onTask({view:'schedule', cwd})}><AlarmClock size={15}/>{zh ? '新建自动化' : 'New automation'}</button>
        </div>
      </> : <button className="bot-primary" onClick={onPanel}><Settings2 size={14}/>{zh ? '已停用 · 打开智能体面板' : 'Disabled · Open bot panel'}</button>}
    </div>
  </div>;
}
