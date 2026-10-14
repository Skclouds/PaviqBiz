/** Mirrors backend/app/schemas/assistant.py (Phase 20). */

export type ActionStatus = "PROPOSED" | "CONFIRMED" | "CANCELLED" | "FAILED";

export interface AssistantSource {
  tool: string;
  label: string;
  /** The reporting period the tool actually used (from PaviqBiz, not from the AI). */
  period: string | null;
}

export interface AssistantAction {
  id: string;
  kind: "CREATE_TASK";
  summary: string;
  status: ActionStatus;
  result: { task_id: string; title: string; link: string } | null;
  error: string | null;
  created_at: string;
  decided_at: string | null;
}

export interface AssistantMessage {
  id: string;
  role: "USER" | "ASSISTANT";
  content: string;
  sources: AssistantSource[];
  actions: AssistantAction[];
  created_at: string;
}

export interface Conversation {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ConversationDetail extends Conversation {
  messages: AssistantMessage[];
}

export interface AskResult {
  conversation: Conversation;
  question: AssistantMessage;
  answer: AssistantMessage;
}

export interface AssistantStatus {
  available: boolean;
  reason: "ok" | "not_configured" | "not_in_plan" | "limit_reached";
  questions_used: number;
  questions_limit: number | null;
  areas: string[];
}
