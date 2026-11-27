import { CourseError } from '../courses/errors';

export class TopicLockedError extends CourseError {
  constructor() {
    super(403, 'TOPIC_LOCKED', 'Finish the previous topic first');
  }
}

export class NotFinishedError extends CourseError {
  constructor() {
    super(409, 'NOT_FINISHED', 'Read to the last section before completing the topic');
  }
}

export class SectionOutOfRangeError extends CourseError {
  constructor() {
    super(400, 'INVALID_REQUEST', 'This topic has no section with that index');
  }
}
