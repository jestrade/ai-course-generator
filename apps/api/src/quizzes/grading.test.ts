import type { QuizQuestion } from '@coursegen/shared';
import { describe, expect, it } from 'vitest';
import { gradeAttempt } from './grading';

const mc = (correctIndex: number, explanation: string): QuizQuestion => ({
  kind: 'multiple_choice',
  prompt: 'Which?',
  options: ['A', 'B', 'C', 'D'],
  correctIndex,
  explanation,
});
const tf = (correctIndex: number, explanation: string): QuizQuestion => ({
  kind: 'true_false',
  prompt: 'Is it?',
  options: ['True', 'False'],
  correctIndex,
  explanation,
});

describe('gradeAttempt', () => {
  it('scores 4 of 5 and reports each answer with its correct index and explanation', () => {
    const questions = [tf(0, 'e1'), mc(2, 'e2'), mc(1, 'e3'), tf(1, 'e4'), mc(3, 'e5')];
    const graded = gradeAttempt(questions, [0, 2, 1, 1, 0]);
    expect(graded.score).toBe(4);
    expect(graded.total).toBe(5);
    expect(graded.results).toEqual([
      { yourAnswer: 0, correctIndex: 0, correct: true, explanation: 'e1' },
      { yourAnswer: 2, correctIndex: 2, correct: true, explanation: 'e2' },
      { yourAnswer: 1, correctIndex: 1, correct: true, explanation: 'e3' },
      { yourAnswer: 1, correctIndex: 1, correct: true, explanation: 'e4' },
      { yourAnswer: 0, correctIndex: 3, correct: false, explanation: 'e5' },
    ]);
  });
});
