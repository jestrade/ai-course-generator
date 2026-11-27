/** Where background work is sent. pg-boss in production, a fake in tests. */
export interface JobQueue {
  /** Queues one "generate this topic's content" job per id. */
  enqueueTopicContent(topicIds: string[]): Promise<void>;
}
