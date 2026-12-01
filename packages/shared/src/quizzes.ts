import { z } from 'zod';

export const QUIZ_QUESTION_COUNT = 5;

export const TRUE_FALSE_OPTIONS = {
  en: ['True', 'False'],
  es: ['Verdadero', 'Falso'],
} as const;

const questionKindSchema = z.enum(['true_false', 'multiple_choice']);

export const quizQuestionSchema = z
  .object({
    kind: questionKindSchema,
    prompt: z.string().min(1).max(300),
    options: z.array(z.string().min(1).max(120)),
    correctIndex: z.number().int().min(0),
    explanation: z.string().min(1).max(200),
  })
  .superRefine((question, ctx) => {
    if (question.kind === 'true_false') {
      const isPair = (pair: readonly string[]) =>
        question.options.length === pair.length && pair.every((option, index) => question.options[index] === option);
      if (!isPair(TRUE_FALSE_OPTIONS.en) && !isPair(TRUE_FALSE_OPTIONS.es)) {
        ctx.addIssue({
          code: 'custom',
          path: ['options'],
          message: 'True/false options must be ["True","False"] or ["Verdadero","Falso"]',
        });
      }
    } else {
      if (question.options.length !== 4) {
        ctx.addIssue({ code: 'custom', path: ['options'], message: 'Multiple choice needs exactly 4 options' });
      }
      if (new Set(question.options).size !== question.options.length) {
        ctx.addIssue({ code: 'custom', path: ['options'], message: 'Options must be unique' });
      }
    }
    if (question.correctIndex >= question.options.length) {
      ctx.addIssue({ code: 'custom', path: ['correctIndex'], message: 'correctIndex is out of range' });
    }
  });
export type QuizQuestion = z.infer<typeof quizQuestionSchema>;

export const quizQuestionsSchema = z
  .array(quizQuestionSchema)
  .length(QUIZ_QUESTION_COUNT)
  .superRefine((questions, ctx) => {
    const kinds = new Set(questions.map((question) => question.kind));
    if (!kinds.has('true_false') || !kinds.has('multiple_choice')) {
      ctx.addIssue({ code: 'custom', message: 'A quiz needs at least one of each question kind' });
    }
  });

export const quizGenerationSchema = z.object({ questions: quizQuestionsSchema });

export const quizStatusSchema = z.enum(['pending', 'ready', 'failed']);
export type QuizStatus = z.infer<typeof quizStatusSchema>;

export const creatorQuizDtoSchema = z.object({
  status: quizStatusSchema,
  questions: z.array(quizQuestionSchema),
});
export type CreatorQuizDto = z.infer<typeof creatorQuizDtoSchema>;

/** A question as the learner sees it before submitting: no answer, no explanation. */
export const learnerQuestionSchema = z.object({
  kind: questionKindSchema,
  prompt: z.string(),
  options: z.array(z.string()),
});
export type LearnerQuestion = z.infer<typeof learnerQuestionSchema>;

export const learnerQuizDtoSchema = z.object({
  topicId: z.uuid(),
  courseId: z.uuid(),
  courseTitle: z.string(),
  topicTitle: z.string(),
  nextTopicId: z.uuid().nullable(),
  questions: z.array(learnerQuestionSchema),
  bestScore: z.number().int().nonnegative().nullable(),
  total: z.number().int().positive(),
});
export type LearnerQuizDto = z.infer<typeof learnerQuizDtoSchema>;

export const quizAttemptInputSchema = z.object({
  answers: z.array(z.number().int().nonnegative()).min(1).max(20),
});
export type QuizAttemptInput = z.infer<typeof quizAttemptInputSchema>;

export const quizResultDtoSchema = z.object({
  score: z.number().int().nonnegative(),
  total: z.number().int().positive(),
  bestScore: z.number().int().nonnegative(),
  results: z.array(
    z.object({
      yourAnswer: z.number().int().nonnegative(),
      correctIndex: z.number().int().nonnegative(),
      correct: z.boolean(),
      explanation: z.string(),
    }),
  ),
});
export type QuizResultDto = z.infer<typeof quizResultDtoSchema>;
