import { newId } from '../ids';

/**
 * The request id of a command the user may send again (a slide to save after an error): the same as long as the
 * command is the same and was not refused, so a retry after a lost answer runs it once. A changed command, or one
 * the server refused (which it would refuse again for the same id), gets a new id.
 */
export class CommandId {
  private body: string | null = null;
  private id = '';

  /** The id for sending `body`. */
  for(body: unknown): string {
    const key = JSON.stringify(body);
    if (key !== this.body) {
      this.body = key;
      this.id = newId();
    }
    return this.id;
  }

  /** The server refused the command: the next attempt is a new one. */
  reset(): void {
    this.body = null;
  }
}
