import { usePathname } from 'next/navigation';
import { type Dispatch, type FormEvent, useEffect, useReducer, useRef } from 'react';
import type { ContactContent } from '@/content/contact';
import {
  CONTACT_DELIVERY_CODE,
  CONTACT_FIELD,
  type ContactField,
  contactErrorMessage,
  contactFieldError,
} from '@/content/contact-rules';
import { localeOfPath } from '@/content/site-locale';
import { HTTP_ACCEPTED } from '@/lib/http/http-status';
import { postJson } from '@/lib/http/post-json';
import { REQUEST_ID_HEADER, SITE_LOCALE_HEADER } from '@/lib/http/stream-protocol';
import { addRef } from '@/lib/state/request-refs.client';
import { useMessageStore } from '../ContactIsland/ContactIslandProvider.client';
import { FIELD_CHECKS } from './contact-form-checks';
import {
  CONTACT_PHASE,
  type ContactFieldErrors,
  type ContactPhase,
  type ContactSubmitAction,
  contactSubmitReducer,
  INITIAL_CONTACT_SUBMIT_STATE,
  visibleContactErrors,
} from './contact-submit-state';

export const CONTACT_STATUS = {
  IDLE: 'idle',
  SUBMITTING: 'submitting',
  SUCCESS: 'success',
  QUEUED: 'queued',
  ERROR: 'error',
} as const;
type ContactStatus = (typeof CONTACT_STATUS)[keyof typeof CONTACT_STATUS];

export const CONTACT_FIELDS = Object.values(CONTACT_FIELD);
export const CONTACT_HONEYPOT_FIELD = 'hp_check';

const CONTACT_ENDPOINT = '/api/contact';
const REQUEST_TIMEOUT_MS = 20_000;

interface ContactResponse {
  ok?: boolean;
  requestId?: string;
  error?: { code?: string; message?: string };
}

const STATUS_OF_PHASE: Record<ContactPhase, ContactStatus> = {
  [CONTACT_PHASE.IDLE]: CONTACT_STATUS.IDLE,
  [CONTACT_PHASE.SUBMITTING]: CONTACT_STATUS.SUBMITTING,
  [CONTACT_PHASE.INVALID]: CONTACT_STATUS.ERROR,
  [CONTACT_PHASE.FAILED]: CONTACT_STATUS.ERROR,
  [CONTACT_PHASE.QUEUED]: CONTACT_STATUS.QUEUED,
  [CONTACT_PHASE.SUCCESS]: CONTACT_STATUS.SUCCESS,
};

function fieldErrorsOf(
  copy: ContactContent,
  values: Record<ContactField, string>,
): ContactFieldErrors {
  const errors: ContactFieldErrors = {};
  for (const field of CONTACT_FIELDS) {
    if (!FIELD_CHECKS[field](values[field])) {
      errors[field] = contactFieldError(copy, field, values[field]);
    }
  }
  return errors;
}

function responseAction(
  copy: ContactContent,
  response: Response,
  data: ContactResponse | null,
  ref: string,
): ContactSubmitAction {
  const code = data?.error?.code;
  const accepted = response.status === HTTP_ACCEPTED;
  if (accepted && code === CONTACT_DELIVERY_CODE.QUEUED) return { type: 'queued' };
  if (accepted || !response.ok || data?.ok !== true) {
    const known = typeof code === 'string' ? code : undefined;
    return { type: 'rejected', message: contactErrorMessage(copy, known), ref };
  }
  return { type: 'delivered', receipt: ref ? { ref, at: new Date() } : null };
}

const rejection = (copy: ContactContent): ContactSubmitAction => ({
  type: 'rejected',
  message: contactErrorMessage(copy, undefined),
  ref: '',
});

async function postContact(
  copy: ContactContent,
  body: Record<string, string>,
  pageLocale: string,
): Promise<[ContactSubmitAction, string]> {
  const result = await postJson<ContactResponse>(CONTACT_ENDPOINT, body, {
    headers: { [SITE_LOCALE_HEADER]: pageLocale },
    timeoutMs: REQUEST_TIMEOUT_MS,
  }).catch(() => null);
  if (!result) return [rejection(copy), ''];
  const { response, data } = result;
  const ref =
    typeof data?.requestId === 'string' && data.requestId
      ? data.requestId
      : (response.headers.get(REQUEST_ID_HEADER) ?? '');
  return [responseAction(copy, response, data, ref), ref];
}

function useContactDelivery(copy: ContactContent, dispatch: Dispatch<ContactSubmitAction>) {
  const pageLocale = localeOfPath(usePathname());
  const messageStore = useMessageStore();
  const pendingRef = useRef(false);
  useEffect(() => () => messageStore.setSending(false), [messageStore]);

  return async (values: Record<ContactField, string>, honeypot: string) => {
    if (pendingRef.current) return;
    const errors = fieldErrorsOf(copy, values);
    dispatch({ type: 'validated', errors });
    if (Object.keys(errors).length) return;
    pendingRef.current = true;
    messageStore.setSending(true);
    try {
      const body = { ...values, [CONTACT_HONEYPOT_FIELD]: honeypot };
      const [action, ref] = await postContact(copy, body, pageLocale);
      dispatch(action);
      if (action.type !== 'rejected') {
        messageStore.reset();
        if (ref) addRef(ref);
      }
    } catch (error) {
      globalThis.reportError?.(error);
      dispatch(rejection(copy));
    } finally {
      pendingRef.current = false;
      messageStore.setSending(false);
    }
  };
}

export function useContactSubmit({
  copy,
  values,
  honeypot,
}: {
  copy: ContactContent;
  values: Record<ContactField, string>;
  honeypot: string;
}) {
  const [state, dispatch] = useReducer(contactSubmitReducer, INITIAL_CONTACT_SUBMIT_STATE);
  const send = useContactDelivery(copy, dispatch);
  const errors = visibleContactErrors(state.errors, FIELD_CHECKS.message(values.message));

  function noteEdit(field: ContactField, value: string) {
    const error = FIELD_CHECKS[field](value) ? undefined : contactFieldError(copy, field, value);
    dispatch({ type: 'edited', field, error });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    return send(values, honeypot);
  }

  function submitFromFormData(data: FormData) {
    const field = (name: string) => {
      const entry = data.get(name);
      return typeof entry === 'string' ? entry : '';
    };
    const sent = Object.fromEntries(CONTACT_FIELDS.map((name) => [name, field(name)])) as Record<
      ContactField,
      string
    >;
    return send(sent, field(CONTACT_HONEYPOT_FIELD));
  }

  function dismiss() {
    dispatch({ type: 'dismissed' });
  }

  return {
    status: STATUS_OF_PHASE[state.phase],
    busy: state.phase === CONTACT_PHASE.SUBMITTING,
    errors,
    errorMsg: state.errorMsg,
    errorRef: state.errorRef,
    receipt: state.receipt,
    failureCount: state.failureCount,
    noteEdit,
    submit,
    submitFromFormData,
    dismiss,
  };
}
