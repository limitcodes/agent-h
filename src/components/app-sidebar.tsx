import type { ChatSessionSummary } from "../lib/types";

type AppSidebarProps = {
  workspaces: string[];
  activeWorkspace: string | null;
  chats: ChatSessionSummary[];
  activeSessionFile: string | null;
  onOpenFolder: () => void | Promise<void>;
  onSelectWorkspace: (workspace: string) => void | Promise<void>;
  onSelectChat: (sessionPath: string) => void | Promise<void>;
  onNewChat: () => void | Promise<void>;
};

export function AppSidebar({
  workspaces,
  activeWorkspace,
  chats,
  activeSessionFile,
  onOpenFolder,
  onSelectWorkspace,
  onSelectChat,
  onNewChat,
}: AppSidebarProps) {
  return (
    <aside className="sidebar-shell">
      <div className="sidebar-card">
        <div className="sidebar-header">
          <div>
            <p className="eyebrow">agent-h</p>
            <h1>Pi Coding Agent</h1>
          </div>
          <button className="ghost-button" onClick={onOpenFolder} type="button">
            Open Folder
          </button>
        </div>

        <section className="sidebar-section">
          <div className="section-header">
            <h2>Workspaces</h2>
          </div>
          <div className="stack-list">
            {workspaces.length === 0 ? (
              <p className="empty-copy">Open a folder to start a local workspace.</p>
            ) : (
              workspaces.map((workspace) => (
                <button
                  className={workspace === activeWorkspace ? "list-button active" : "list-button"}
                  key={workspace}
                  onClick={() => onSelectWorkspace(workspace)}
                  type="button"
                >
                  <span className="line-clamp">{workspace}</span>
                </button>
              ))
            )}
          </div>
        </section>

        <section className="sidebar-section fill">
          <div className="section-header">
            <h2>Chats</h2>
            <button className="ghost-button" onClick={onNewChat} type="button">
              New Chat
            </button>
          </div>
          <div className="stack-list fill">
            {chats.length === 0 ? (
              <p className="empty-copy">Your pi sessions will show up here for the active folder.</p>
            ) : (
              chats.map((chat) => (
                <button
                  className={chat.path === activeSessionFile ? "chat-button active" : "chat-button"}
                  key={chat.path}
                  onClick={() => onSelectChat(chat.path)}
                  type="button"
                >
                  <span className="chat-title">{chat.name || chat.firstMessage || "Untitled chat"}</span>
                  <span className="chat-meta">{chat.messageCount} messages</span>
                </button>
              ))
            )}
          </div>
        </section>
      </div>
    </aside>
  );
}
