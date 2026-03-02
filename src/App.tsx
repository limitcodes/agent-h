import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppSidebar } from "./components/app-sidebar";
import { ChatComposer } from "./components/chat-composer";
import { ChatThread } from "./components/chat-thread";
import { sidecarClient } from "./lib/sidecar-client";
import type { AgentSnapshot, SidecarAgentEvent, SidecarEnvelope, UiMessage } from "./lib/types";
import "./App.css";

const STORAGE_KEY = "agent-h:workspaces";

type SnapshotPayload = {
  snapshot: AgentSnapshot;
};

function loadStoredWorkspaces() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);

    if (!raw) {
      return [] as string[];
    }

    const parsed = JSON.parse(raw);

    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [] as string[];
  }
}

function App() {
  const [workspaces, setWorkspaces] = useState<string[]>(() => loadStoredWorkspaces());
  const [activeWorkspace, setActiveWorkspace] = useState<string | null>(null);
  const [activeSessionFile, setActiveSessionFile] = useState<string | null>(null);
  const [messages, setMessages] = useState<UiMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [chats, setChats] = useState<AgentSnapshot["chats"]>([]);
  const [status, setStatus] = useState("Starting sidecar...");
  const [isStreaming, setIsStreaming] = useState(false);

  const initialWorkspace = useRef<string | null>(workspaces[0] ?? null);
  const streamingMessageId = useRef<string | null>(null);

  const applySnapshot = useCallback((snapshot: AgentSnapshot) => {
    setActiveWorkspace(snapshot.workspace);
    setActiveSessionFile(snapshot.sessionFile);
    setChats(snapshot.chats);
    setMessages(snapshot.messages);
    setIsStreaming(false);
    streamingMessageId.current = null;
    setStatus(snapshot.workspace ? "Ready" : "Open a folder to begin");
  }, []);

  const refreshState = useCallback(async () => {
    const response = (await sidecarClient.request<SnapshotPayload>({
      type: "get_state",
    })) as SnapshotPayload;

    applySnapshot(response.snapshot);
  }, [applySnapshot]);

  const upsertWorkspace = useCallback((workspace: string) => {
    setWorkspaces((current) => {
      const next = [workspace, ...current.filter((entry) => entry !== workspace)].slice(0, 8);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const openWorkspace = useCallback(
    async (workspace: string) => {
      setStatus("Opening workspace...");

      const response = (await sidecarClient.request<SnapshotPayload>({
        type: "open_workspace",
        path: workspace,
      })) as SnapshotPayload;

      upsertWorkspace(workspace);
      applySnapshot(response.snapshot);
    },
    [applySnapshot, upsertWorkspace],
  );

  const handleEnvelope = useCallback(
    (envelope: SidecarEnvelope) => {
      if (envelope.type !== "event") {
        return;
      }

      const agentEvent = envelope as SidecarAgentEvent;
      const eventType = agentEvent.event.type;

      if (eventType === "agent_start") {
        streamingMessageId.current = null;
        setIsStreaming(true);
        setStatus("Thinking...");
        return;
      }

      if (eventType === "message_update") {
        const assistantMessageEvent = agentEvent.event.assistantMessageEvent as
          | { type?: string; delta?: string }
          | undefined;

        if (assistantMessageEvent?.type !== "text_delta") {
          return;
        }

        const delta = assistantMessageEvent.delta ?? "";

        setMessages((current) => {
          const id = streamingMessageId.current ?? crypto.randomUUID();
          const next = [...current];
          const existingIndex = next.findIndex((message) => message.id === id);

          if (!streamingMessageId.current) {
            streamingMessageId.current = id;
          }

          if (existingIndex >= 0) {
            next[existingIndex] = {
              ...next[existingIndex],
              text: `${next[existingIndex].text}${delta}`,
            };
            return next;
          }

          next.push({
            id,
            role: "assistant",
            text: delta,
            meta: null,
          });

          return next;
        });

        return;
      }

      if (eventType === "tool_execution_start") {
        const toolName = String(agentEvent.event.toolName ?? "tool");

        setMessages((current) => [
          ...current,
          {
            id: crypto.randomUUID(),
            role: "tool",
            text: `Running ${toolName}...`,
            meta: { toolName },
          },
        ]);
        return;
      }

      if (eventType === "agent_end") {
        setStatus("Syncing session...");
        void refreshState();
      }
    },
    [refreshState],
  );

  useEffect(() => {
    let ignore = false;

    const unlisten = sidecarClient.subscribe(handleEnvelope);

    void sidecarClient
      .connect()
      .then(async () => {
        if (ignore) {
          return;
        }

        setStatus("Ready");
        if (initialWorkspace.current) {
          await openWorkspace(initialWorkspace.current);
          initialWorkspace.current = null;
        }
      })
      .catch((error) => {
        if (!ignore) {
          setStatus(error instanceof Error ? error.message : String(error));
        }
      });

    return () => {
      ignore = true;
      unlisten();
    };
  }, [handleEnvelope, openWorkspace]);

  const handleOpenFolder = useCallback(async () => {
    try {
      const selectedPath = await sidecarClient.pickFolder();

      if (!selectedPath) {
        return;
      }

      await openWorkspace(selectedPath);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  }, [openWorkspace]);

  const handleNewChat = useCallback(async () => {
    if (!activeWorkspace) {
      return;
    }

    try {
      setStatus("Creating chat...");
      const response = (await sidecarClient.request<SnapshotPayload>({
        type: "new_chat",
      })) as SnapshotPayload;
      applySnapshot(response.snapshot);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  }, [activeWorkspace, applySnapshot]);

  const handleSelectChat = useCallback(
    async (sessionPath: string) => {
      try {
        setStatus("Loading chat...");
        const response = (await sidecarClient.request<SnapshotPayload>({
          type: "switch_chat",
          sessionPath,
        })) as SnapshotPayload;
        applySnapshot(response.snapshot);
      } catch (error) {
        setStatus(error instanceof Error ? error.message : String(error));
      }
    },
    [applySnapshot],
  );

  const handleSend = useCallback(async () => {
    const prompt = draft.trim();

    if (!prompt || !activeWorkspace) {
      return;
    }

    setDraft("");
    setMessages((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        role: "user",
        text: prompt,
        meta: null,
      },
    ]);

    try {
      setStatus("Sending prompt...");
      await sidecarClient.request({
        type: "prompt",
        text: prompt,
      });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  }, [activeWorkspace, draft]);

  const handleAbort = useCallback(async () => {
    try {
      await sidecarClient.request({ type: "abort" });
      setIsStreaming(false);
      streamingMessageId.current = null;
      setStatus("Aborted");
      await refreshState();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  }, [refreshState]);

  const orderedChats = useMemo(
    () => [...chats].sort((left, right) => right.modified.localeCompare(left.modified)),
    [chats],
  );

  return (
    <main className="app-shell">
      <AppSidebar
        activeSessionFile={activeSessionFile}
        activeWorkspace={activeWorkspace}
        chats={orderedChats}
        onNewChat={handleNewChat}
        onOpenFolder={handleOpenFolder}
        onSelectChat={handleSelectChat}
        onSelectWorkspace={openWorkspace}
        workspaces={workspaces}
      />

      <section className="content-shell">
        <ChatThread
          activeWorkspace={activeWorkspace}
          isStreaming={isStreaming}
          messages={messages}
          status={status}
        />
        <ChatComposer
          disabled={!activeWorkspace}
          isStreaming={isStreaming}
          onAbort={handleAbort}
          onChange={setDraft}
          onSend={handleSend}
          value={draft}
        />
      </section>
    </main>
  );
}

export default App;
