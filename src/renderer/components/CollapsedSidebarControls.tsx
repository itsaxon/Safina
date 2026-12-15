import { MessageCirclePlus, PanelLeft } from 'lucide-react';
import type { Dict } from '../i18n';
import { modKey } from '../utils';

type CollapsedSidebarControlsProps = {
  dict: Dict;
  onToggleRail(): void;
  onNewChat(): void;
};

/**
 * The only controls that stay visible once the sidebar is folded away:
 * reopen the sidebar, and start a new conversation.
 */
export default function CollapsedSidebarControls({
  dict,
  onToggleRail,
  onNewChat,
}: CollapsedSidebarControlsProps) {
  return (
    <div className="tb-left-chrome tb-nodrag">
      <button
        type="button"
        className="icon-btn side-rail-toggle tb-rail-toggle"
        onClick={onToggleRail}
        title={`${dict.showSidebar} (${modKey('B')})`}
        aria-label={dict.showSidebar}
      >
        <PanelLeft size={17} />
      </button>
      <button
        type="button"
        className="icon-btn tb-new-chat"
        onClick={onNewChat}
        title={`${dict.newChatButton} (${modKey('N')})`}
        aria-label={dict.newChatButton}
      >
        <MessageCirclePlus size={17} />
      </button>
    </div>
  );
}
