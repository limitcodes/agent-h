import type { UiMessage } from "../lib/types";

type ChatThreadProps = {
  activeWorkspace: string | null;
  messages: UiMessage[];
  isStreaming: boolean;
  status: string;
};

export function ChatThread({ activeWorkspace, messages, isStreaming, status }: ChatThreadProps) {
  return (
    <section className="chat-shell">
      <header className="chat-header">
        <div>
          <p className="eyebrow">Workspace</p>
          <h2>{activeWorkspace ?? "No folder selected"}</h2>
        </div>
        <div className="header-badges">
          <span className="badge">google/gemini-2.5-flash</span>
          <span className="badge muted">{status}</span>
        </div>
      </header>

      <div className="chat-scroll">
        {messages.length === 0 ? (
          <div className="empty-state">
            <h3>Desktop coding agent shell</h3>
            <p>Pick a folder, then start chatting with pi in that workspace.</p>
          </div>
        ) : (
          messages.map((message) => (
            <article className={`message-row ${message.role}`} key={message.id}>
              <p className="message-role">{message.role}</p>
              <pre className="message-copy">{message.text || " "}</pre>
              {message.meta?.toolName ? (
                <span className={message.meta.isError ? "tool-tag error" : "tool-tag"}>
                  {message.meta.toolName}
                </span>
              ) : null}
            </article>
          ))
        )}

        {isStreaming ? <div className="streaming-indicator">Streaming response…</div> : null}
      </div>
    </section>
  );
}
