import type { CourseStatus, CourseSummaryDto } from '@coursegen/shared';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { getConfig, getCreatorCourses } from '../../api/endpoints';
import { messageFor } from '../../api/errors';
import { qk } from '../../api/queryKeys';
import './create.css';

type Tab = 'inbox' | 'courses';

const STATUS: Record<CourseStatus, { icon: string; line: string }> = {
  draft: { icon: '✍️', line: 'Topics drafted' },
  generating: { icon: '⏳', line: 'Generating content…' },
  failed: { icon: '⚠️', line: 'Generation failed · retry' },
  ready: { icon: '✅', line: 'Ready to publish' },
  published: { icon: '📢', line: 'Published' },
};

const EMPTY: Record<Tab, string> = {
  inbox: 'No courses in progress. Start one with + New course.',
  courses: 'Nothing published yet.',
};

function CourseRow({ course }: { course: CourseSummaryDto }) {
  const { icon, line } = STATUS[course.status];
  return (
    <li>
      <Link className="card create-row" to={`/create/courses/${course.id}`}>
        <span className="create-row__icon" aria-hidden="true">
          {icon}
        </span>
        <span className="create-row__body">
          <span className="create-row__title">{course.title ?? course.idea}</span>
          <span className="create-row__status">{line}</span>
        </span>
        <span className="ui-chip create-row__tag">
          {course.category.icon} {course.category.name}
        </span>
      </Link>
    </li>
  );
}

export function CreatorDashboardPage() {
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'courses' ? 'courses' : 'inbox';

  const courses = useQuery({ queryKey: qk.creatorCourses, queryFn: getCreatorCourses });
  const config = useQuery({ queryKey: qk.config, queryFn: getConfig });
  const aiUnavailable = config.data?.aiAvailable === false;

  const published = courses.data?.filter((course) => course.status === 'published') ?? [];
  const inbox = courses.data?.filter((course) => course.status !== 'published') ?? [];
  const lists: Record<Tab, CourseSummaryDto[]> = { inbox, courses: published };
  const tabs: { id: Tab; label: string }[] = [
    { id: 'inbox', label: 'Creation inbox' },
    { id: 'courses', label: 'My courses' },
  ];

  function selectTab(next: Tab) {
    const nextParams = new URLSearchParams(params);
    nextParams.set('tab', next);
    setParams(nextParams);
  }

  const visible = lists[tab];

  return (
    <div className="page create">
      <div className="create__header">
        <h1>My workspace</h1>
        {aiUnavailable ? (
          <button type="button" className="btn" disabled>
            + New course
          </button>
        ) : (
          <Link className="btn" to="/create/new">
            + New course
          </Link>
        )}
      </div>
      {aiUnavailable && <p className="create__notice">AI isn't set up on this server yet.</p>}

      {courses.isError ? (
        <p className="alert" role="alert">
          {messageFor(courses.error)}
        </p>
      ) : !courses.data ? (
        <p>Loading…</p>
      ) : (
        <>
          <div className="create__tabs" role="tablist" aria-label="Courses">
            {tabs.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`create-tab-${id}`}
                aria-selected={tab === id}
                aria-controls="create-panel"
                className="create__tab"
                onClick={() => selectTab(id)}
              >
                {label} ({lists[id].length})
              </button>
            ))}
          </div>
          <div role="tabpanel" id="create-panel" aria-labelledby={`create-tab-${tab}`}>
            {visible.length === 0 ? (
              <p className="create__empty">{EMPTY[tab]}</p>
            ) : (
              <ul className="create__list">
                {visible.map((course) => (
                  <CourseRow key={course.id} course={course} />
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
