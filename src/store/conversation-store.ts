export type ConversationMessageRole = "user" | "assistant";

export interface ConversationMessage {
  id: number;
  conversationId: string;
  role: ConversationMessageRole;
  content: string;
}

export interface ConversationSummary {
  conversationId: string;
  summary: string;
  summarizedThroughMessageId: number;
}

export interface ConversationSummaryUpdate {
  conversationId: string;
  expectedSummarizedThroughMessageId: number;
  summary: string;
  summarizedThroughMessageId: number;
}

export interface ConversationStore {
  create(): Promise<string>;
  append(
    conversationId: string,
    role: ConversationMessageRole,
    content: string,
  ): Promise<void>;
  lastMessages(
    conversationId: string,
    limit: number,
  ): Promise<ConversationMessage[] | null>;
  getSummary(conversationId: string): Promise<ConversationSummary | null>;
  summaryBatch(
    conversationId: string,
    afterMessageId: number,
    recentMessageLimit: number,
    batchSize: number,
  ): Promise<ConversationMessage[]>;
  saveSummary(update: ConversationSummaryUpdate): Promise<boolean>;
}
