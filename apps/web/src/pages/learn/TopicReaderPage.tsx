import { partEnds, partIndexOf, type CompletionResultDto, type LearnerTopicDto } from '@coursegen/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { completeTopic, getLearnerCourse, getLearnerTopic, getRewards, saveProgress } from '../../api/endpoints';
import { messageFor } from '../../api/errors';
import { invalidateLearning, qk } from '../../api/queryKeys';
import { LessonSection } from '../../components/LessonSection';
import { ProgressBar } from '../../components/ProgressBar';
import { useToast } from '../../components/Toast';
import './learn.css';

function TopicReader({ topic }: { topic: LearnerTopicDto }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();
  const total = topic.sections.length;
  // Continue reveals one lesson part at a time; a lesson without headings has one part per section.
  const ends = useMemo(() => partEnds(topic.sections), [topic.sections]);
  const [visible, setVisible] = useState(() => {
    if (topic.completed) return total;
    if (ends.length === 0) return 0;
    const part = topic.lastSectionIndex === null ? 0 : partIndexOf(ends, topic.lastSectionIndex);
    return ends[part]! + 1;
  });
  const [error, setError] = useState<string | null>(null);
  // Set after completing a topic that has a quiz; it wins over the "already completed" view
  // so the refetch after completion does not replace the offer.
  const [offer, setOffer] = useState<CompletionResultDto | null>(null);

  const courseQuery = useQuery({
    queryKey: qk.learnerCourse(topic.courseId),
    queryFn: () => getLearnerCourse(topic.courseId),
  });
  const rewardsQuery = useQuery({ queryKey: qk.rewards, queryFn: getRewards });

  const progress = useMutation({
    mutationFn: (index: number) => saveProgress(topic.id, index),
    onError: (err) => setError(messageFor(err)),
  });
  // A ref, not isPending: it stays locked after success (the page navigates away) and
  // closes the gap before React re-renders the disabled button.
  const completing = useRef(false);
  const complete = useMutation({
    mutationFn: () => completeTopic(topic.id),
    onSuccess: (result) => {
      void invalidateLearning(queryClient);
      if (topic.hasQuiz) {
        if (!result.courseCompleted) {
          toast.show(result.starsEarned > 0 ? `+${result.starsEarned} ⭐ Topic done!` : 'Topic already completed');
        }
        setOffer(result);
        return;
      }
      if (result.courseCompleted) {
        navigate(`/learn/courses/${topic.courseId}/celebrate`, {
          state: { result, courseTitle: topic.courseTitle },
        });
        return;
      }
      toast.show(result.starsEarned > 0 ? `+${result.starsEarned} ⭐ Topic done!` : 'Topic already completed');
      navigate(topic.nextTopicId ? `/learn/topics/${topic.nextTopicId}` : `/learn/courses/${topic.courseId}`);
    },
    onError: (err) => {
      completing.current = false;
      setError(messageFor(err));
    },
  });

  // A topic opened for the first time counts as started on the course page. A saved section
  // in the middle of a part (the lesson changed) is moved to that part's end, which is shown,
  // so the server agrees the learner reached it.
  const markedStarted = useRef(false);
  useEffect(() => {
    if (markedStarted.current || topic.completed) return;
    const last = topic.lastSectionIndex;
    const target = last === null ? (ends[0] ?? 0) : ends.length > 0 ? ends[partIndexOf(ends, last)]! : last;
    if (last !== null && target <= last) return;
    markedStarted.current = true;
    progress.mutate(target);
  }, [topic.completed, topic.lastSectionIndex, progress, ends]);

  const course = courseQuery.data;
  const previous = course?.topics.find((other) => other.position === topic.position - 1);
  const courseLink = `/learn/courses/${topic.courseId}`;
  const atEnd = visible >= total;
  const quizLink = `/learn/topics/${topic.id}/quiz`;
  const nextLink = topic.nextTopicId ? `/learn/topics/${topic.nextTopicId}` : courseLink;

  function finish() {
    if (completing.current) return;
    completing.current = true;
    complete.mutate();
  }

  function showNext() {
    setError(null);
    const shown = visible;
    // The first part ending at or after the first hidden section is the next part.
    const nextEnd = ends[partIndexOf(ends, shown)]!;
    // A failed save hides the part again so Continue can send the save once more.
    progress.mutate(nextEnd, { onError: () => setVisible(shown) });
    setVisible(nextEnd + 1);
  }

  return (
    <div className="page reader">
      <div className="reader__top">
        <Link to={courseLink} className="course__back">
          ← {topic.courseTitle}
        </Link>
        {rewardsQuery.data && (
          <span className="reader__stars" aria-label={`${rewardsQuery.data.stars} stars`}>
            ⭐ {rewardsQuery.data.stars}
          </span>
        )}
      </div>

      {course && (
        <div className="reader__position">
          <span>
            Topic {topic.position} of {course.topicCount}
          </span>
          <ProgressBar percent={(topic.position / course.topicCount) * 100} label="Position in the course" />
        </div>
      )}

      <h1 className="reader__title">{topic.title}</h1>

      <div className="reader__sections">
        {topic.sections.slice(0, visible).map((section, index) => (
          <LessonSection key={index} section={section} variant="reader" />
        ))}
      </div>

      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}

      {offer && (
        <section className="card reader__offer" aria-labelledby="reader-offer-title">
          <h2 id="reader-offer-title">Topic complete!</h2>
          <p>Want to check what you understood? 5 quick questions, no pressure.</p>
          <div className="reader__offer-actions">
            <Link to={quizLink} className="btn">
              Check what you learned
            </Link>
            {offer.courseCompleted ? (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() =>
                  navigate(`/learn/courses/${topic.courseId}/celebrate`, {
                    state: { result: offer, courseTitle: topic.courseTitle },
                  })
                }
              >
                Continue →
              </button>
            ) : (
              <Link to={nextLink} className="btn btn-secondary">
                {topic.nextTopicId ? 'Next topic →' : 'Back to course'}
              </Link>
            )}
          </div>
        </section>
      )}

      <div className="reader__actions">
        {previous && (
          <Link to={`/learn/topics/${previous.id}`} className="btn btn-secondary">
            ← Previous topic
          </Link>
        )}
        {offer ? null : topic.completed ? (
          <>
            {topic.hasQuiz && (
              <Link to={quizLink} className="btn btn-secondary">
                Check what you learned
              </Link>
            )}
            <Link to={nextLink} className="btn">
              {topic.nextTopicId ? 'Next topic →' : 'Back to course'}
            </Link>
          </>
        ) : atEnd ? (
          <button
            key="complete"
            type="button"
            className="btn btn--confirm"
            disabled={complete.isPending || progress.isPending}
            onClick={finish}
          >
            Mark as complete ✓
          </button>
        ) : (
          <button key="continue" type="button" className="btn" onClick={showNext}>
            Continue
          </button>
        )}
      </div>
    </div>
  );
}

export function TopicReaderPage() {
  const { id = '' } = useParams();
  const query = useQuery({ queryKey: qk.learnerTopic(id), queryFn: () => getLearnerTopic(id) });

  if (query.isError) {
    return (
      <div className="page reader">
        <p className="alert" role="alert">
          {messageFor(query.error)}
        </p>
        <Link to="/learn">Back to the catalog</Link>
      </div>
    );
  }
  if (!query.data) {
    return (
      <div className="page reader">
        <p>Loading…</p>
      </div>
    );
  }
  return <TopicReader key={query.data.id} topic={query.data} />;
}
