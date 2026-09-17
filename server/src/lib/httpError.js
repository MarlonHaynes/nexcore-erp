// An error that carries an HTTP status. Services throw these for expected
// business-rule failures ("cannot ship: insufficient stock"); the error
// handler turns them into JSON responses.
export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (msg, details) => new HttpError(400, msg, details);
export const unauthorized = (msg = 'Authentication required.') => new HttpError(401, msg);
export const forbidden = (msg = 'You do not have permission to do that.') => new HttpError(403, msg);
export const notFound = (what = 'Resource') => new HttpError(404, `${what} not found.`);
export const conflict = (msg, details) => new HttpError(409, msg, details);
export const unprocessable = (msg, details) => new HttpError(422, msg, details);
