import type { JobQueue } from './jobQueue';

/** Test double: records enqueued jobs; `failNext` makes the next enqueue reject. */
export function createFakeQueue(): JobQueue & {
  enqueued: string[];
  jobs: { topicId: string; generation: number }[];
  quizJobs: { topicId: string; generation: number }[];
  failNext(error: Error): void;
} {
  const enqueued: string[] = [];
  const jobs: { topicId: string; generation: number }[] = [];
  const quizJobs: { topicId: string; generation: number }[] = [];
  let nextError: Error | undefined;
  return {
    enqueued,
    jobs,
    quizJobs,
    failNext(error) {
      nextError = error;
    },
    async enqueueTopicContent(topicIds, generation) {
      if (nextError) {
        const error = nextError;
        nextError = undefined;
        throw error;
      }
      enqueued.push(...topicIds);
      jobs.push(...topicIds.map((topicId) => ({ topicId, generation })));
    },
    async enqueueTopicQuiz(topicIds, generation) {
      if (nextError) {
        const error = nextError;
        nextError = undefined;
        throw error;
      }
      quizJobs.push(...topicIds.map((topicId) => ({ topicId, generation })));
    },
  };
}
