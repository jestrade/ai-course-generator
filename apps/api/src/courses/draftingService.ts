import type { CreateCourseInput } from '@coursegen/shared';
import { buildCourseProposalPrompt, courseProposalSchema } from '../ai/prompts/courseProposal.v1';
import { buildCourseRefinementPrompt, courseRefinementSchema } from '../ai/prompts/courseRefinement.v1';
import { AiNotConfiguredError, type LlmProvider } from '../ai/provider';
import type { AiRateLimiter } from '../rateLimit/aiRateLimiter';
import type { CategoryStore } from './categoryStore';
import type { CourseRow, CourseStore } from './courseStore';
import { CourseNotFoundError, NotADraftError, UnknownCategoryError, UpdateInProgressError } from './errors';

export const FIRST_REPLY = 'Here is a first outline. Tell me what to change.';

export interface DraftingService {
  /** Asks the AI for a first outline and stores the draft. Stores nothing if the AI fails. */
  start(creatorId: string, input: CreateCourseInput): Promise<string>;
  /** Applies one chat message to the outline. Only one update per course runs at a time. */
  sendMessage(creatorId: string, courseId: string, content: string): Promise<CourseRow>;
}

export function createDraftingService(deps: {
  courses: CourseStore;
  categories: CategoryStore;
  llm: LlmProvider;
  rateLimiter: AiRateLimiter;
  now?: () => Date;
}): DraftingService {
  const { courses, categories, llm, rateLimiter } = deps;
  const now = deps.now ?? (() => new Date());

  // Checked before spending a rate-limit slot on a call that cannot succeed.
  const requireAi = () => {
    if (!llm.available) throw new AiNotConfiguredError();
  };

  return {
    async start(creatorId, input) {
      const category = await categories.findById(input.categoryId);
      if (!category) throw new UnknownCategoryError();
      requireAi();
      await rateLimiter.consume(creatorId);

      const proposal = await llm.generateStructured(
        buildCourseProposalPrompt({
          idea: input.idea,
          level: input.level,
          category: category.name,
          language: input.language,
        }),
        courseProposalSchema,
        { priority: 'interactive' },
      );
      return courses.createDraft({
        creatorId,
        idea: input.idea,
        level: input.level,
        language: input.language,
        categoryId: category.id,
        title: proposal.title,
        draftTopics: proposal.topics,
        assistantReply: FIRST_REPLY,
      });
    },

    async sendMessage(creatorId, courseId, content) {
      const course = await courses.findForCreator(courseId, creatorId);
      if (!course) throw new CourseNotFoundError();
      if (course.status !== 'draft') throw new NotADraftError();
      requireAi();

      const slot = await courses.beginProposal(courseId, now());
      if (!slot) {
        const latest = await courses.findForCreator(courseId, creatorId);
        throw latest?.status === 'draft' ? new UpdateInProgressError() : new NotADraftError();
      }
      // Build the prompt from the outline as of taking the slot, never from the earlier read.
      const current = slot.course;
      let written: boolean;
      try {
        await rateLimiter.consume(creatorId);
        const result = await llm.generateStructured(
          buildCourseRefinementPrompt({
            idea: current.idea,
            level: current.level,
            category: current.category.name,
            language: current.language,
            title: current.title ?? '',
            topics: current.draftTopics,
            history: await courses.messages(courseId),
            message: content,
          }),
          courseRefinementSchema,
          { priority: 'interactive' },
        );
        written = await courses.finishProposal(courseId, slot.token, {
          userMessage: content,
          reply: result.reply,
          title: result.title,
          draftTopics: result.topics,
        });
      } catch (error) {
        await courses.finishProposal(courseId, slot.token, null);
        throw error;
      }
      // A newer request took over after this one went stale: its result wins, ours is dropped.
      if (!written) throw new UpdateInProgressError();
      return (await courses.findForCreator(courseId, creatorId))!;
    },
  };
}
