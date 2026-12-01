import { describe, expect, it } from 'vitest';
import {
  learnerQuestionSchema,
  quizAttemptInputSchema,
  quizGenerationSchema,
  quizQuestionSchema,
  type QuizQuestion,
} from './quizzes';

const mc = (over: Partial<QuizQuestion> = {}): QuizQuestion => ({
  kind: 'multiple_choice',
  prompt: 'Which one is right?',
  options: ['A', 'B', 'C', 'D'],
  correctIndex: 1,
  explanation: 'B is right.',
  ...over,
});
const tf = (over: Partial<QuizQuestion> = {}): QuizQuestion => ({
  kind: 'true_false',
  prompt: 'Is this true?',
  options: ['True', 'False'],
  correctIndex: 0,
  explanation: 'It is true.',
  ...over,
});
const quiz = (questions: QuizQuestion[]) => quizGenerationSchema.safeParse({ questions });
const valid = () => [mc(), mc(), mc(), tf(), tf()];

describe('quiz schemas', () => {
  it('accepts a valid quiz of 3 multiple choice and 2 true/false questions', () => {
    expect(quiz(valid()).success).toBe(true);
  });

  it('rejects 4 or 6 questions', () => {
    expect(quiz(valid().slice(0, 4)).success).toBe(false);
    expect(quiz([...valid(), mc()]).success).toBe(false);
  });

  it('rejects a quiz with only true/false questions', () => {
    expect(quiz([tf(), tf(), tf(), tf(), tf()]).success).toBe(false);
  });

  it('rejects a quiz with only multiple choice questions', () => {
    expect(quiz([mc(), mc(), mc(), mc(), mc()]).success).toBe(false);
  });

  it('rejects true/false options other than exactly ["True","False"]', () => {
    for (const options of [['Yes', 'No'], ['False', 'True'], ['True'], ['True', 'False', 'Maybe']]) {
      expect(quiz([...valid().slice(0, 4), tf({ options })]).success).toBe(false);
    }
  });

  it('rejects multiple choice with 3 or 5 options, a duplicate option, or an option over 120 chars', () => {
    const bad = [
      ['A', 'B', 'C'],
      ['A', 'B', 'C', 'D', 'E'],
      ['A', 'B', 'C', 'A'],
      ['A', 'B', 'C', 'x'.repeat(121)],
    ];
    for (const options of bad) {
      expect(quiz([mc({ options }), ...valid().slice(1)]).success).toBe(false);
    }
    expect(quiz([mc({ options: ['A', 'B', 'C', 'x'.repeat(120)] }), ...valid().slice(1)]).success).toBe(true);
  });

  it('rejects correctIndex out of range (2 for true/false, 4 for multiple choice, -1)', () => {
    expect(quiz([...valid().slice(0, 4), tf({ correctIndex: 2 })]).success).toBe(false);
    expect(quiz([mc({ correctIndex: 4 }), ...valid().slice(1)]).success).toBe(false);
    expect(quiz([mc({ correctIndex: -1 }), ...valid().slice(1)]).success).toBe(false);
  });

  it('rejects a prompt over 300 chars and an explanation over 200 chars', () => {
    expect(quiz([mc({ prompt: 'p'.repeat(301) }), ...valid().slice(1)]).success).toBe(false);
    expect(quiz([mc({ explanation: 'e'.repeat(201) }), ...valid().slice(1)]).success).toBe(false);
    expect(
      quiz([mc({ prompt: 'p'.repeat(300), explanation: 'e'.repeat(200) }), ...valid().slice(1)]).success,
    ).toBe(true);
  });

  it('learnerQuestionSchema strips correctIndex and explanation', () => {
    const out = learnerQuestionSchema.parse(mc());
    expect(out).toEqual({ kind: 'multiple_choice', prompt: 'Which one is right?', options: ['A', 'B', 'C', 'D'] });
    expect('correctIndex' in out).toBe(false);
    expect('explanation' in out).toBe(false);
  });

  it('quizAttemptInputSchema rejects negative, fractional and empty answers', () => {
    expect(quizAttemptInputSchema.safeParse({ answers: [0, 1, 2, 3, 0] }).success).toBe(true);
    expect(quizAttemptInputSchema.safeParse({ answers: [0, -1] }).success).toBe(false);
    expect(quizAttemptInputSchema.safeParse({ answers: [0, 1.5] }).success).toBe(false);
    expect(quizAttemptInputSchema.safeParse({ answers: [] }).success).toBe(false);
  });
});

describe('true/false language pairs', () => {
  const q = (options: string[]) => ({ kind: 'true_false', prompt: 'p', options, correctIndex: 0, explanation: 'e' });
  it('accepts the English or the Spanish pair, never a mix', () => {
    expect(quizQuestionSchema.safeParse(q(['Verdadero', 'Falso'])).success).toBe(true);
    expect(quizQuestionSchema.safeParse(q(['True', 'False'])).success).toBe(true);
    expect(quizQuestionSchema.safeParse(q(['True', 'Falso'])).success).toBe(false);
  });
});
