import { StoredValue } from '../../core/storage/stored-value';
import { AgendaDraft, emptyAgendaDraft } from '../../shared/agenda-draft';

/**
 * The agenda draft of the event `event` kept on the phone (the editor changes it, the event control says when there
 * is one). Created in an injection context.
 */
export function storedAgendaDraft(event: () => string): StoredValue<AgendaDraft> {
  return new StoredValue<AgendaDraft>(
    () => `gameboard.referee.agenda.${event()}`,
    emptyAgendaDraft,
  );
}
