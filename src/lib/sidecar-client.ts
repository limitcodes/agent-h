import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import type { SidecarCommand, SidecarEnvelope, SidecarResponse } from "./types";

type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  timeout: number;
};

type EventListener = (message: SidecarEnvelope) => void;

class SidecarClient {
  private isConnected = false;
  private listeners = new Set<EventListener>();
  private pending = new Map<string, PendingRequest>();

  async connect() {
    if (this.isConnected) {
      return;
    }

    await listen<string>("sidecar://message", (event) => {
      this.handleIncoming(event.payload);
    });

    await invoke("start_sidecar");
    this.isConnected = true;
  }

  subscribe(listener: EventListener) {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }

  async request<T = unknown>(command: SidecarCommand) {
    await this.connect();

    const id = crypto.randomUUID();
    const message = { ...command, id };

    const response = await new Promise<unknown>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Timed out waiting for ${command.type}.`));
      }, 45_000);

      this.pending.set(id, { resolve, reject, timeout });

      void invoke("send_to_sidecar", {
        message: JSON.stringify(message),
      }).catch((error) => {
        window.clearTimeout(timeout);
        this.pending.delete(id);
        reject(error);
      });
    });

    return response as T;
  }

  async pickFolder() {
    return invoke<string | null>("pick_folder");
  }

  private handleIncoming(raw: string) {
    const parsed = JSON.parse(raw) as SidecarEnvelope;

    if (parsed.type === "response" && parsed.id) {
      const pending = this.pending.get(parsed.id);

      if (pending) {
        window.clearTimeout(pending.timeout);
        this.pending.delete(parsed.id);

        if (parsed.success) {
          pending.resolve((parsed as SidecarResponse).payload);
        } else {
          pending.reject(new Error(parsed.error ?? "Sidecar request failed."));
        }
      }
    }

    for (const listener of this.listeners) {
      listener(parsed);
    }
  }
}

export const sidecarClient = new SidecarClient();
