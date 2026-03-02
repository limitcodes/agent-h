export type SidecarCommand =
  | { type: "open_workspace"; path: string }
  | { type: "list_chats" }
  | { type: "new_chat" }
  | { type: "switch_chat"; sessionPath: string }
  | { type: "get_state" }
  | { type: "prompt"; text: string }
  | { type: "abort" };

export interface ChatSessionSummary {
  path: string;
  id: string;
  name: string | null;
  firstMessage: string;
  messageCount: number;
  modified: string;
}

export interface UiMessage {
  id: string;
  role: "user" | "assistant" | "tool" | "system";
  text: string;
  meta: { toolName?: string; isError?: boolean } | null;
}

export interface AgentSnapshot {
  workspace: string | null;
  sessionId: string | null;
  sessionFile: string | null;
  chats: ChatSessionSummary[];
  messages: UiMessage[];
}

export interface SidecarResponse<T = unknown> {
  type: "response";
  id?: string;
  command: string;
  success: boolean;
  payload?: T;
  error?: string;
}

export interface SidecarAgentEvent {
  type: "event";
  workspace: string;
  event: Record<string, unknown>;
}

export type SidecarEnvelope = SidecarResponse | SidecarAgentEvent;
