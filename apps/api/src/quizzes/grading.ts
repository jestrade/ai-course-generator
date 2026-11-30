import type { QuizQuestion, QuizResultDto } from '@coursegen/shared';

/** Grades one attempt. The caller guarantees `answers` and `questions` have the same length. */
export function gradeAttempt(
  questions: QuizQuestion[],
  answers: number[],
): { score: number; total: number; results: QuizResultDto['results'] } {
  const results = questions.map((question, index) => {
    const yourAnswer = answers[index]!;
    return {
      yourAnswer,
      correctIndex: question.correctIndex,
      correct: yourAnswer === question.correctIndex,
      explanation: question.explanation,
    };
  });
  return { score: results.filter((result) => result.correct).length, total: questions.length, results };
}
