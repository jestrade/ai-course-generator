import type { JobQueue } from './jobQueue';

/** Test double: records enqueued topic ids; `failNext` makes the next enqueue reject. */
export function createFakeQueue(): JobQueue & { enqueued: string[]; failNext(error: Error): void } {
  const enqueued: string[] = [];
  let nextError: Error | undefined;
  return {
    enqueued,
    failNext(error) {
      nextError = error;
    },
    async enqueueTopicContent(topicIds) {
      if (nextError) {
        const error = nextError;
        nextError = undefined;
        throw error;
      }
      enqueued.push(...topicIds);
    },
  };
}
