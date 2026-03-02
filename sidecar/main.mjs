import { mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import {
  AuthStorage,
  createAgentSession,
  createCodingTools,
  ModelRegistry,
  SessionManager,
} from "@mariozechner/pi-coding-agent";

const DATA_DIR = process.env.AGENT_H_DATA_DIR ?? path.join(os.homedir(), ".agent-h", "pi");
const WORKSPACE_DIR = path.join(DATA_DIR, "workspaces");
const authStorage = AuthStorage.create(path.join(DATA_DIR, "auth.json"));
const modelRegistry = new ModelRegistry(authStorage);

let current = null;

function writeMessage(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

function writeResponse(id, command, payload) {
  writeMessage({ type: "response", id, command, success: true, payload });
}

function writeError(id, command, error) {
  writeMessage({ type: "response", id, command, success: false, error });
}

function ensureModel() {
  const model = modelRegistry.find("google", "gemini-2.5-flash");

  if (!model) {
    throw new Error("google/gemini-2.5-flash is not available in the bundled model registry.");
  }

  return model;
}

function workspaceKey(workspace) {
  return Buffer.from(workspace).toString("base64url");
}

function getWorkspaceSessionDir(workspace) {
  return path.join(WORKSPACE_DIR, workspaceKey(workspace));
}

async function listChats(workspace) {
  const sessions = await SessionManager.list(workspace, getWorkspaceSessionDir(workspace));

  return sessions
    .map((session) => ({
      path: session.path,
      id: session.id,
      name: session.name ?? null,
      firstMessage: session.firstMessage,
      messageCount: session.messageCount,
      modified: session.modified.toISOString(),
    }))
    .sort((left, right) => right.modified.localeCompare(left.modified));
}

function extractText(content) {
  if (!content) {
    return "";
  }

  if (typeof content === "string") {
    return content;
  }

  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === "string") {
          return item;
        }

        if (item.type === "text" && "text" in item) {
          return item.text;
        }

        if (item.type === "thinking" && "thinking" in item) {
          return item.thinking;
        }

        if (item.type === "toolCall" && "name" in item) {
          return `[tool:${item.name}]`;
        }

        if (item.type === "image") {
          return "[image]";
        }

        return "";
      })
      .filter(Boolean)
      .join("\n");
  }

  return "";
}

function serializeMessage(message, index) {
  if (message.role === "toolResult") {
    return {
      id: `${message.toolCallId}:${index}`,
      role: "tool",
      text: extractText(message.content),
      meta: {
        toolName: message.toolName,
        isError: Boolean(message.isError),
      },
    };
  }

  if (message.role === "assistant") {
    return {
      id: `${message.timestamp ?? index}:assistant`,
      role: "assistant",
      text: extractText(message.content),
      meta: null,
    };
  }

  if (message.role === "user") {
    return {
      id: `${message.timestamp ?? index}:user`,
      role: "user",
      text: extractText(message.content),
      meta: null,
    };
  }

  return {
    id: `${message.timestamp ?? index}:system`,
    role: "system",
    text: extractText(message.content),
    meta: null,
  };
}

async function buildSnapshot() {
  if (!current) {
    return {
      workspace: null,
      sessionId: null,
      sessionFile: null,
      chats: [],
      messages: [],
    };
  }

  return {
    workspace: current.workspace,
    sessionId: current.session.sessionId,
    sessionFile: current.session.sessionFile ?? null,
    chats: await listChats(current.workspace),
    messages: current.session.messages.map(serializeMessage),
  };
}

function bindSessionEvents(session, workspace) {
  session.subscribe((event) => {
    writeMessage({ type: "event", workspace, event });
  });
}

async function openWorkspace(workspace) {
  await mkdir(getWorkspaceSessionDir(workspace), { recursive: true });

  if (current?.session) {
    current.session.dispose();
  }

  const model = ensureModel();
  const sessionDir = getWorkspaceSessionDir(workspace);
  const { session } = await createAgentSession({
    cwd: workspace,
    model,
    authStorage,
    modelRegistry,
    tools: createCodingTools(workspace),
    sessionManager: SessionManager.continueRecent(workspace, sessionDir),
  });

  bindSessionEvents(session, workspace);
  current = { workspace, session, sessionDir };

  return buildSnapshot();
}

function requireCurrent(command) {
  if (!current) {
    throw new Error(`${command} requires an open workspace first.`);
  }

  return current;
}

async function handleCommand(message) {
  switch (message.type) {
    case "open_workspace":
      return { snapshot: await openWorkspace(message.path) };
    case "list_chats": {
      const active = requireCurrent(message.type);
      return { chats: await listChats(active.workspace) };
    }
    case "new_chat": {
      const active = requireCurrent(message.type);
      const cancelled = !(await active.session.newSession());
      return { cancelled, snapshot: await buildSnapshot() };
    }
    case "switch_chat": {
      const active = requireCurrent(message.type);
      const cancelled = !(await active.session.switchSession(message.sessionPath));
      return { cancelled, snapshot: await buildSnapshot() };
    }
    case "get_state":
      return { snapshot: await buildSnapshot() };
    case "prompt": {
      const active = requireCurrent(message.type);
      await active.session.prompt(message.text);
      return { queued: true };
    }
    case "abort": {
      const active = requireCurrent(message.type);
      await active.session.abort();
      return { aborted: true };
    }
    default:
      throw new Error(`Unsupported command: ${message.type}`);
  }
}

await mkdir(DATA_DIR, { recursive: true });
await mkdir(WORKSPACE_DIR, { recursive: true });

const input = readline.createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

for await (const line of input) {
  if (!line.trim()) {
    continue;
  }

  let parsed;

  try {
    parsed = JSON.parse(line);
  } catch {
    writeError(undefined, "parse", "Invalid JSON payload.");
    continue;
  }

  try {
    const payload = await handleCommand(parsed);
    writeResponse(parsed.id, parsed.type, payload);
  } catch (error) {
    writeError(parsed.id, parsed.type, error instanceof Error ? error.message : String(error));
  }
}
