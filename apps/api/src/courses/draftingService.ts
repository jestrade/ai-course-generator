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
        buildCourseProposalPrompt({ idea: input.idea, level: input.level, category: category.name }),
        courseProposalSchema,
      );
      return courses.createDraft({
        creatorId,
        idea: input.idea,
        level: input.level,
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

      if (!(await courses.beginProposal(courseId, now()))) {
        const latest = await courses.findForCreator(courseId, creatorId);
        throw latest?.status === 'draft' ? new UpdateInProgressError() : new NotADraftError();
      }
      try {
        await rateLimiter.consume(creatorId);
        const result = await llm.generateStructured(
          buildCourseRefinementPrompt({
            idea: course.idea,
            level: course.level,
            category: course.category.name,
            title: course.title ?? '',
            topics: course.draftTopics,
            history: await courses.messages(courseId),
            message: content,
          }),
          courseRefinementSchema,
        );
        await courses.finishProposal(courseId, {
          userMessage: content,
          reply: result.reply,
          title: result.title,
          draftTopics: result.topics,
        });
      } catch (error) {
        await courses.finishProposal(courseId, null);
        throw error;
      }
      return (await courses.findForCreator(courseId, creatorId))!;
    },
  };
}
