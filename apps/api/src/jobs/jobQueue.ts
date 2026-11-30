/** Where background work is sent. pg-boss in production, a fake in tests. */
export interface JobQueue {
  /**
   * Queues one "generate this topic's content" job per id. `generation` is the course's
   * current run (its retry count); jobs left over from an earlier run are ignored.
   */
  enqueueTopicContent(topicIds: string[], generation: number): Promise<void>;
  /** Queues one "generate this topic's quiz" job per id, once its lesson is ready. Same `generation` rule. */
  enqueueTopicQuiz(topicIds: string[], generation: number): Promise<void>;
}
