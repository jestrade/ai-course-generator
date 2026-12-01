import { QUIZ_QUESTION_COUNT, type LearnerCourseDto, type LearnerTopicSummaryDto } from '@coursegen/shared';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { getLearnerCourse } from '../../api/endpoints';
import { ApiError } from '../../api/client';
import { messageFor } from '../../api/errors';
import { qk } from '../../api/queryKeys';
import { LanguageBadge } from '../../components/LanguageBadge';
import { LevelBadge } from '../../components/LevelBadge';
import { ProgressBar } from '../../components/ProgressBar';
import './learn.css';

function TopicRow({ topic, highlighted }: { topic: LearnerTopicSummaryDto; highlighted: boolean }) {
  const icon = topic.completed ? '✅' : topic.locked ? '🔒' : String(topic.position);
  const body = (
    <>
      <span className="course__topic-icon" aria-hidden="true">
        {icon}
      </span>
      <span className="course__topic-body">
        <span className="course__topic-title">{topic.title}</span>
        <span className="course__topic-summary">{topic.summary}</span>
        {topic.completed && topic.hasQuiz && (
          <span className="course__topic-quiz">
            {topic.quizBestScore === null ? 'Quiz not taken' : `Quiz ${topic.quizBestScore}/${QUIZ_QUESTION_COUNT}`}
          </span>
        )}
        <ProgressBar percent={topic.completed ? 100 : topic.percent} label={`Progress in ${topic.title}`} />
      </span>
      {topic.completed && <span className="course__topic-done">Done</span>}
      {highlighted && (
        <span className="btn course__topic-action">{topic.lastSectionIndex === null ? 'Start' : 'Continue'}</span>
      )}
    </>
  );
  const className = [
    'card course__topic',
    highlighted && 'course__topic--current',
    topic.locked && 'course__topic--locked',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <li>
      {topic.locked ? (
        <div className={className}>{body}</div>
      ) : (
        <Link to={`/learn/topics/${topic.id}`} className={className}>
          {body}
        </Link>
      )}
    </li>
  );
}

function CourseView({ course }: { course: LearnerCourseDto }) {
  const completed = course.progress.state === 'completed';
  const current = course.topics.find((topic) => !topic.completed && !topic.locked);
  const count = course.topics.length;

  return (
    <div className="page course">
      <Link to="/learn" className="course__back">
        ← Catalog
      </Link>
      <header className="course__header">
        <span className="course__icon" aria-hidden="true">
          {course.category.icon}
        </span>
        <div className="course__heading">
          <h1>{course.title}</h1>
          <p className="course__meta">
            <LevelBadge level={course.level} /> ·{' '}
            {course.language && (
              <>
                <LanguageBadge language={course.language} /> ·{' '}
              </>
            )}
            {course.category.name} · {count} {count === 1 ? 'topic' : 'topics'}
          </p>
        </div>
      </header>

      <div className="course__overall">
        <ProgressBar percent={course.progress.percent} label="Course progress" />
        <span className="course__percent">{course.progress.percent}%</span>
      </div>

      <p className={completed ? 'course__banner course__banner--done' : 'course__banner'}>
        {completed ? '✅ You completed this course' : '🏆 Finish this course to earn +3 stars'}
      </p>

      <ol className="course__topics">
        {course.topics.map((topic) => (
          <TopicRow key={topic.id} topic={topic} highlighted={topic.id === current?.id} />
        ))}
      </ol>
    </div>
  );
}

export function CoursePage() {
  const { id = '' } = useParams();
  const query = useQuery({ queryKey: qk.learnerCourse(id), queryFn: () => getLearnerCourse(id) });

  if (query.isError) {
    if (query.error instanceof ApiError && query.error.status === 404) {
      return (
        <div className="page course">
          <p>This course isn't available.</p>
          <Link to="/learn">Back to the catalog</Link>
        </div>
      );
    }
    return (
      <div className="page course">
        <p className="alert" role="alert">
          {messageFor(query.error)}
        </p>
        <Link to="/learn">Back to the catalog</Link>
      </div>
    );
  }
  if (!query.data) {
    return (
      <div className="page course">
        <p>Loading…</p>
      </div>
    );
  }
  return <CourseView course={query.data} />;
}
