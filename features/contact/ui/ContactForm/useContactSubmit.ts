import { usePathname } from 'next/navigation';
import { type Dispatch, type FormEvent, useEffect, useReducer, useRef } from 'react';
import type { ContactFormCopy } from '@/content/contact';
import {
  CONTACT_DELIVERY_CODE,
  CONTACT_ERROR_CODE,
  CONTACT_FIELD,
  type ContactField,
  contactErrorMessage,
  contactFieldError,
} from '@/content/contact-rules';
import { localeOfPath } from '@/content/site-locale';
import { HTTP_ACCEPTED, HTTP_TOO_MANY_REQUESTS } from '@/lib/http/http-status';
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

export const CONTACT_STATUS = { ...CONTACT_PHASE, ERROR: 'error' } as const;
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

function statusOfPhase(phase: ContactPhase): ContactStatus {
  return phase === CONTACT_PHASE.INVALID || phase === CONTACT_PHASE.FAILED
    ? CONTACT_STATUS.ERROR
    : phase;
}

function fieldError(copy: ContactFormCopy, field: ContactField, value: string): string | undefined {
  return FIELD_CHECKS[field](value) ? undefined : contactFieldError(copy, field, value);
}

function fieldErrorsOf(
  copy: ContactFormCopy,
  values: Record<ContactField, string>,
): ContactFieldErrors {
  const errors: ContactFieldErrors = {};
  for (const field of CONTACT_FIELDS) {
    const error = fieldError(copy, field, values[field]);
    if (error) errors[field] = error;
  }
  return errors;
}

function responseAction(
  copy: ContactFormCopy,
  response: Response,
  data: ContactResponse | null,
  ref: string,
): ContactSubmitAction {
  const code =
    response.status === HTTP_TOO_MANY_REQUESTS
      ? CONTACT_ERROR_CODE.RATE_LIMITED
      : data?.error?.code;
  const accepted = response.status === HTTP_ACCEPTED;
  if (accepted && code === CONTACT_DELIVERY_CODE.QUEUED) return { type: 'queued' };
  if (accepted || !response.ok || data?.ok !== true) {
    return { type: 'rejected', message: contactErrorMessage(copy, code), ref };
  }
  return { type: 'delivered', receipt: ref ? { ref, at: new Date() } : null };
}

const rejection = (copy: ContactFormCopy): ContactSubmitAction => ({
  type: 'rejected',
  message: contactErrorMessage(copy, undefined),
  ref: '',
});

async function postContact(
  copy: ContactFormCopy,
  body: Record<string, string>,
  pageLocale: string,
): Promise<[ContactSubmitAction, string]> {
  const result = await postJson<ContactResponse>(CONTACT_ENDPOINT, body, {
    headers: { [SITE_LOCALE_HEADER]: pageLocale },
    timeoutMs: REQUEST_TIMEOUT_MS,
  }).catch(() => null);
  if (!result) return [rejection(copy), ''];
  const { response, data } = result;
  const ref = data?.requestId || (response.headers.get(REQUEST_ID_HEADER) ?? '');
  return [responseAction(copy, response, data, ref), ref];
}

function useContactDelivery(copy: ContactFormCopy, dispatch: Dispatch<ContactSubmitAction>) {
  const pageLocale = localeOfPath(usePathname());
  const messageStore = useMessageStore();
  const pendingRef = useRef(false);
  useEffect(() => {
    messageStore.setSending(pendingRef.current);
    return () => messageStore.setSending(false);
  }, [messageStore]);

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
  copy: ContactFormCopy;
  values: Record<ContactField, string>;
  honeypot: string;
}) {
  const [state, dispatch] = useReducer(contactSubmitReducer, INITIAL_CONTACT_SUBMIT_STATE);
  const send = useContactDelivery(copy, dispatch);
  const errors = visibleContactErrors(state.errors, FIELD_CHECKS.message(values.message));

  function noteEdit(field: ContactField, value: string) {
    dispatch({ type: 'edited', field, error: fieldError(copy, field, value) });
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
    status: statusOfPhase(state.phase),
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
