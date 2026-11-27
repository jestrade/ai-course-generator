/** A course request the caller can fix; `buildApp` maps it to `statusCode` with body `{ code }`. */
export class CourseError extends Error {
  constructor(
    readonly statusCode: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class CourseNotFoundError extends CourseError {
  constructor() {
    super(404, 'NOT_FOUND', 'Course not found');
  }
}

export class UnknownCategoryError extends CourseError {
  constructor() {
    super(400, 'UNKNOWN_CATEGORY', 'Unknown category');
  }
}

export class UpdateInProgressError extends CourseError {
  constructor() {
    super(409, 'UPDATE_IN_PROGRESS', 'The outline is being updated');
  }
}

export class NotADraftError extends CourseError {
  constructor() {
    super(409, 'NOT_A_DRAFT', 'Only drafts can be changed by chat');
  }
}
