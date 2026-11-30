import type { LearnerQuizDto, QuizResultDto } from '@coursegen/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getLearnerQuiz, submitQuizAttempt } from '../../api/endpoints';
import { ApiError } from '../../api/client';
import { messageFor } from '../../api/errors';
import { invalidateLearning, qk } from '../../api/queryKeys';
import { ProgressBar } from '../../components/ProgressBar';
import './learn.css';

const KIND_LABEL = { true_false: 'True or false', multiple_choice: 'Multiple choice' } as const;

function Results({
  quiz,
  result,
  onRetry,
  retrying,
}: {
  quiz: LearnerQuizDto;
  result: QuizResultDto;
  onRetry: () => void;
  retrying: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="page quiz">
      <div className="quiz__score">
        <h1 ref={heading} tabIndex={-1}>
          You got {result.score} of {result.total} right
        </h1>
        <ProgressBar percent={(result.score / result.total) * 100} label="Your score" />
        <p className="quiz__best">
          Best so far: {result.bestScore} of {result.total}
        </p>
      </div>
      <ol className="quiz__cards">
        {quiz.questions.map((question, index) => {
          const outcome = result.results[index];
          if (!outcome) return null;
          return (
            <li key={index} className="card quiz__card">
              <span className={`quiz__verdict ${outcome.correct ? 'quiz__verdict--right' : 'quiz__verdict--wrong'}`}>
                {outcome.correct ? '✓ Right' : '✗ Not quite'}
              </span>
              <p>
                <strong>{question.prompt}</strong>
              </p>
              <p>Your answer: {question.options[outcome.yourAnswer]}</p>
              {!outcome.correct && (
                <>
                  <p>Correct answer: {question.options[outcome.correctIndex]}</p>
                  <p className="quiz__explanation">{outcome.explanation}</p>
                </>
              )}
            </li>
          );
        })}
      </ol>
      <div className="reader__actions">
        <button type="button" className="btn btn-secondary" disabled={retrying} onClick={onRetry}>
          Try again
        </button>
        <Link
          to={quiz.nextTopicId ? `/learn/topics/${quiz.nextTopicId}` : `/learn/courses/${quiz.courseId}`}
          className="btn"
        >
          {quiz.nextTopicId ? 'Next topic →' : 'Back to the course'}
        </Link>
      </div>
    </div>
  );
}

function Questions({ quiz, onRetry, retrying }: { quiz: LearnerQuizDto; onRetry: () => void; retrying: boolean }) {
  const queryClient = useQueryClient();
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // A ref, not isPending: it closes the gap before React re-renders the disabled button.
  const submitting = useRef(false);
  const submit = useMutation({
    mutationFn: (picked: number[]) => submitQuizAttempt(quiz.topicId, picked),
    onSuccess: () => void invalidateLearning(queryClient),
    onError: (err) => {
      submitting.current = false;
      setError(messageFor(err));
    },
  });

  useEffect(() => heading.current?.focus(), [step]);

  if (submit.data) return <Results quiz={quiz} result={submit.data} onRetry={onRetry} retrying={retrying} />;

  const question = quiz.questions[step]!;
  const count = quiz.questions.length;
  const last = step === count - 1;
  const picked = answers[step];

  function pick(index: number) {
    setAnswers((current) => {
      const next = [...current];
      next[step] = index;
      return next;
    });
  }

  function advance() {
    if (picked === undefined) return;
    setError(null);
    if (!last) {
      setStep(step + 1);
      return;
    }
    if (submitting.current) return;
    submitting.current = true;
    submit.mutate(answers);
  }

  return (
    <div className="page quiz reader">
      <div className="reader__position">
        <span>
          Question {step + 1} of {count}
        </span>
        <ProgressBar percent={((step + 1) / count) * 100} label="Quiz progress" />
      </div>
      <span className="quiz__pill">{KIND_LABEL[question.kind]}</span>
      <h1 className="quiz__prompt" ref={heading} tabIndex={-1}>
        {question.prompt}
      </h1>
      <div className="quiz__options">
        {question.options.map((option, index) => (
          <button
            key={index}
            type="button"
            className="quiz__option"
            aria-pressed={picked === index}
            onClick={() => pick(index)}
          >
            {option}
          </button>
        ))}
      </div>
      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
      <div className="reader__actions">
        {step > 0 && (
          <button type="button" className="btn btn-secondary" onClick={() => setStep(step - 1)}>
            ← Back
          </button>
        )}
        <button type="button" className="btn" disabled={picked === undefined || submit.isPending} onClick={advance}>
          {last ? 'See my score' : 'Next question →'}
        </button>
      </div>
    </div>
  );
}

export function QuizPage() {
  const { id = '' } = useParams();
  const query = useQuery({ queryKey: qk.learnerQuiz(id), queryFn: () => getLearnerQuiz(id) });
  // Bumping the attempt remounts the questions with no answers and nothing submitted.
  const [attempt, setAttempt] = useState(0);
  const [retrying, setRetrying] = useState(false);

  // A failed background refetch keeps the data (and the results of a stored attempt) on screen.
  if (query.isError && !query.data) {
    const notCompleted = query.error instanceof ApiError && query.error.code === 'TOPIC_NOT_COMPLETED';
    return (
      <div className="page quiz">
        <p className="alert" role="alert">
          {messageFor(query.error)}
        </p>
        {notCompleted ? <Link to={`/learn/topics/${id}`}>Back to the topic</Link> : <Link to="/learn">Back to the catalog</Link>}
      </div>
    );
  }
  if (!query.data) {
    return (
      <div className="page quiz">
        <p>Loading…</p>
      </div>
    );
  }

  async function retry() {
    setRetrying(true);
    await query.refetch();
    setAttempt((n) => n + 1);
    setRetrying(false);
  }

  return <Questions key={`${query.data.topicId}-${attempt}`} quiz={query.data} onRetry={() => void retry()} retrying={retrying} />;
}
