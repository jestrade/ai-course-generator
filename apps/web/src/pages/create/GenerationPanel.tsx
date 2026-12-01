import type { CourseDetailDto } from '@coursegen/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { publishCourse, retryCourse, unpublishCourse } from '../../api/endpoints';
import { messageFor } from '../../api/errors';
import { invalidateLearning, qk } from '../../api/queryKeys';
import { ProgressBar } from '../../components/ProgressBar';
import './create.css';

type Topic = CourseDetailDto['topics'][number];

const PART_ICON: Record<Topic['status'], string> = { ready: '✅', pending: '⏳', failed: '⚠️' };

function Part({ name, status }: { name: string; status: Topic['status'] }) {
  return (
    <span className="gen__part">
      <span aria-hidden="true">{PART_ICON[status]}</span> {name} {status}
    </span>
  );
}

function TopicList({ topics }: { topics: Topic[] }) {
  return (
    <ul className="gen__topics">
      {topics.map((topic) => (
        <li key={topic.id} className="gen__topic">
          <span className="gen__topic-title">{topic.title}</span>
          <span className="gen__parts">
            <Part name="Lesson" status={topic.status} />
            {topic.quiz && <Part name="Quiz" status={topic.quiz.status} />}
          </span>
        </li>
      ))}
    </ul>
  );
}

function QuizPreview({ questions }: { questions: NonNullable<Topic['quiz']>['questions'] }) {
  return (
    <details className="gen__quiz">
      <summary>Quiz · {questions.length} questions</summary>
      <ol className="gen__questions">
        {questions.map((question, index) => (
          <li key={index} className="gen__question">
            <p className="gen__prompt">{question.prompt}</p>
            <ul className="gen__options">
              {question.options.map((option, optionIndex) => {
                const correct = optionIndex === question.correctIndex;
                return (
                  <li key={optionIndex} className={correct ? 'gen__option gen__option--correct' : 'gen__option'}>
                    {option}
                    {correct && (
                      <>
                        {' '}
                        <strong className="gen__correct">✓ correct</strong>
                        <span className="gen__explanation">{question.explanation}</span>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ol>
    </details>
  );
}

function Preview({ topics }: { topics: Topic[] }) {
  return (
    <div className="gen__preview">
      {topics.map((topic) => (
        <details key={topic.id} className="card gen__details">
          <summary>{topic.title}</summary>
          <div className="gen__sections">
            {topic.sections.map((section, index) => {
              // Interim rendering as plain React text; the full lesson rendering comes with the reader work.
              if (section.type === 'key_idea') {
                return (
                  <div key={index} className="gen__idea">
                    <span aria-hidden="true">💡</span>
                    <p>{section.text}</p>
                  </div>
                );
              }
              if (section.type === 'heading') return <h4 key={index}>{section.text}</h4>;
              if (section.type === 'code') {
                return (
                  <pre key={index}>
                    <code>{section.code}</code>
                  </pre>
                );
              }
              return (
                <p key={index} className="gen__text">
                  {section.text}
                </p>
              );
            })}
          </div>
          {topic.quiz?.status === 'ready' && topic.quiz.questions.length > 0 && (
            <QuizPreview questions={topic.quiz.questions} />
          )}
        </details>
      ))}
    </div>
  );
}

export function GenerationPanel({ course }: { course: CourseDetailDto }) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  // A ref closes the gap before React re-renders the disabled buttons (double clicks).
  const inFlight = useRef(false);

  function useAction(run: () => Promise<CourseDetailDto>, changesCatalog: boolean) {
    return useMutation({
      mutationFn: run,
      onSuccess: (updated) => {
        queryClient.setQueryData(qk.creatorCourse(course.id), updated);
        void queryClient.invalidateQueries({ queryKey: qk.creatorCourses });
        if (changesCatalog) void invalidateLearning(queryClient);
      },
      onError: (err) => setError(messageFor(err)),
      onSettled: () => {
        inFlight.current = false;
      },
    });
  }
  const retry = useAction(() => retryCourse(course.id), false);
  const publish = useAction(() => publishCourse(course.id), true);
  const unpublish = useAction(() => unpublishCourse(course.id), true);
  const busy = retry.isPending || publish.isPending || unpublish.isPending;

  function start(mutation: { mutate: () => void }) {
    if (inFlight.current || busy) return;
    inFlight.current = true;
    setError(null);
    mutation.mutate();
  }
  function confirmUnpublish() {
    if (inFlight.current || busy) return;
    if (!window.confirm('Unpublish this course? Learners will no longer see it.')) return;
    start(unpublish);
  }

  // Parts are lessons plus quizzes; a topic without a quiz row is one part.
  const parts = course.topics.flatMap((topic) => (topic.quiz ? [topic.status, topic.quiz.status] : [topic.status]));
  const readyCount = parts.filter((status) => status === 'ready').length;
  const total = parts.length;
  const progress = `${readyCount} of ${total} parts ready`;

  return (
    <section className="gen" aria-label="Course generation">
      <h1 className="gen__title">{course.title ?? course.idea}</h1>

      {course.status === 'generating' && (
        <>
          <h2>
            ⏳ Generating your course… <span>{progress}</span>
          </h2>
          <ProgressBar percent={total === 0 ? 0 : (readyCount / total) * 100} label={progress} />
          <TopicList topics={course.topics} />
        </>
      )}

      {course.status === 'failed' && (
        <>
          <h2>⚠️ Generation stopped</h2>
          {course.error && <p className="gen__error">{course.error}</p>}
          <TopicList topics={course.topics} />
          {course.retriesLeft === 0 && <p className="gen__note">This course has used all its retries.</p>}
          <button
            type="button"
            className="btn"
            disabled={busy || course.retriesLeft === 0}
            onClick={() => start(retry)}
          >
            Retry failed topics ({course.retriesLeft} left)
          </button>
        </>
      )}

      {course.status === 'ready' && (
        <>
          <h2>✅ Ready to publish</h2>
          <Preview topics={course.topics} />
          <button type="button" className="btn btn--confirm" disabled={busy} onClick={() => start(publish)}>
            Publish
          </button>
        </>
      )}

      {course.status === 'published' && (
        <>
          <h2>📢 Published</h2>
          <p>
            <Link to={`/learn/courses/${course.id}`}>View in catalog</Link>
          </p>
          <button type="button" className="btn btn-secondary" disabled={busy} onClick={confirmUnpublish}>
            Unpublish
          </button>
        </>
      )}

      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
