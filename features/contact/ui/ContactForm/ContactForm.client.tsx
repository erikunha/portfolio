'use client';

import {
  type Dispatch,
  Fragment,
  type ReactElement,
  type RefObject,
  type SetStateAction,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { BREAK_AFTER, BreakAfter } from '@/components/BreakAfter';
import { IslandSlot } from '@/components/LazyIsland';
import type { ContactFormCopy } from '@/content/contact';
import {
  CONTACT_FIELD,
  CONTACT_HONEYPOT_FIELD,
  CONTACT_LIMITS,
  type ContactField,
  contactErrorSummary,
} from '@/content/contact-rules';
import type { TerminalChrome } from '@/content/shell-ui.schema';
import { Field } from '@/design-system/components/Field';
import { focusUnlessElsewhere } from '@/lib/dom/focus-unless-elsewhere';
import { longestCopy } from '@/lib/format/longest-copy';
import { useMessageStore } from '../ContactIsland/ContactIslandProvider.client';
import { ContactResult } from './ContactResult';
import { ContactShell } from './ContactShell';
import { errorMailto } from './contact-form-checks';
import type { MessageStore } from './messageStore';
import { CONTACT_FIELDS, CONTACT_STATUS, useContactSubmit } from './useContactSubmit';

const MESSAGE_ROWS = 5;
type TypedField = Exclude<ContactField, typeof CONTACT_FIELD.MESSAGE>;
const INITIAL_TYPED: Record<TypedField, string> = { name: '', email: '' };

type Submission = ReturnType<typeof useContactSubmit>;
type FieldValues = Record<ContactField, string>;
type SetTyped = Dispatch<SetStateAction<Record<TypedField, string>>>;

function useContactValues(messageStore: MessageStore): [FieldValues, SetTyped] {
  const [typed, setTyped] = useState(INITIAL_TYPED);
  const message = useSyncExternalStore(
    messageStore.subscribe,
    messageStore.getSnapshot,
    messageStore.getServerSnapshot,
  );
  return [{ ...typed, message }, setTyped];
}

function useFormRefs(reopened: boolean, failureCount: number) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const attachForm = useCallback(
    (node: HTMLFormElement | null) => {
      formRef.current = node;
      if (!node || !reopened) return;
      const message = node.elements.namedItem(CONTACT_FIELD.MESSAGE);
      if (message instanceof HTMLElement) message.focus();
    },
    [reopened],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new ref identity per failure re-attaches the summary, so each failure moves focus to it again
  const focusSummary = useCallback(
    (node: HTMLDivElement | null) => {
      focusUnlessElsewhere(node, node?.closest('form'));
    },
    [failureCount],
  );
  return { formRef, attachForm, focusSummary };
}

function useTypedBeforeHydration(
  formRef: RefObject<HTMLFormElement | null>,
  setTyped: SetTyped,
  messageStore: MessageStore,
) {
  useLayoutEffect(() => {
    const fields = formRef.current?.elements;
    const typedInDom = (field: ContactField) =>
      (fields?.namedItem(field) as HTMLInputElement | HTMLTextAreaElement | null)?.value ?? '';
    setTyped((current) => ({
      name: typedInDom(CONTACT_FIELD.NAME) || current.name,
      email: typedInDom(CONTACT_FIELD.EMAIL) || current.email,
    }));
    messageStore.seed(typedInDom(CONTACT_FIELD.MESSAGE));
  }, [formRef, setTyped, messageStore]);
}

function useBoundMessageField(messageStore: MessageStore, fieldId: string, shown: boolean) {
  useEffect(
    () => (shown ? messageStore.bindField(fieldId) : undefined),
    [shown, fieldId, messageStore],
  );
}

const fieldIdOf = (formId: string, field: ContactField) => `${formId}-${field}`;

function renderHoneypot(value: string, onChange: (next: string) => void) {
  return (
    <input
      type="text"
      name={CONTACT_HONEYPOT_FIELD}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      tabIndex={-1}
      autoComplete="off"
      aria-hidden="true"
      data-testid="contact-honeypot"
      className="contact-honeypot"
    />
  );
}

function renderErrorSummary({
  copy,
  submission,
  message,
  formId,
  onMount,
}: {
  copy: ContactFormCopy;
  submission: Submission;
  message: string;
  formId: string;
  onMount: (node: HTMLDivElement | null) => void;
}) {
  const { errors, errorMsg, errorRef } = submission;
  const summaryId = `${formId}-summary`;
  const requestErrorId = `${formId}-request-error`;
  const invalidFields = CONTACT_FIELDS.filter((field) => errors[field]);
  return (
    (invalidFields.length > 0 || errorMsg) && (
      <div
        ref={onMount}
        role="alert"
        tabIndex={-1}
        className="contact-alert"
        aria-labelledby={invalidFields.length > 0 ? summaryId : requestErrorId}
      >
        {invalidFields.length > 0 && (
          <p>
            <span id={summaryId} className="contact-summary-lead">
              {contactErrorSummary(copy, invalidFields.length)}
            </span>
            {invalidFields.map((field, index) => (
              <Fragment key={field}>
                {index === 0 ? ' ' : copy.form.errorSummary.separator}
                <a
                  className="contact-summary-link"
                  href={`#${fieldIdOf(formId, field)}`}
                  onClick={(event) => {
                    event.preventDefault();
                    document.getElementById(fieldIdOf(formId, field))?.focus();
                  }}
                >
                  {copy.form.fieldLabels[field]}
                </a>
              </Fragment>
            ))}
          </p>
        )}
        {errorMsg ? (
          <p id={requestErrorId}>
            {copy.form.errorPrefix} {errorMsg}. {copy.form.retained} {copy.form.retryEmail}{' '}
            <a href={errorMailto(copy, errorRef, message.trim())}>
              <BreakAfter chars={BREAK_AFTER.email}>{copy.section.email}</BreakAfter>
            </a>
          </p>
        ) : null}
      </div>
    )
  );
}

function renderFields({
  copy,
  values,
  submission,
  formId,
  onChange,
}: {
  copy: ContactFormCopy;
  values: FieldValues;
  submission: Submission;
  formId: string;
  onChange: (field: ContactField, value: string) => void;
}) {
  const { busy, errors } = submission;
  const counterId = `${formId}-count`;
  return (
    <>
      <Field
        id={fieldIdOf(formId, CONTACT_FIELD.NAME)}
        name={CONTACT_FIELD.NAME}
        label={copy.form.nameLabel}
        value={values.name}
        onChange={(event) => onChange(CONTACT_FIELD.NAME, event.target.value)}
        error={errors.name ?? ''}
        readOnly={busy}
        required
        minLength={CONTACT_LIMITS.nameMin}
        maxLength={CONTACT_LIMITS.nameMax}
        autoComplete="name"
        placeholder={copy.form.namePlaceholder}
      />
      <Field
        id={fieldIdOf(formId, CONTACT_FIELD.EMAIL)}
        name={CONTACT_FIELD.EMAIL}
        label={copy.form.emailLabel}
        type="email"
        value={values.email}
        onChange={(event) => onChange(CONTACT_FIELD.EMAIL, event.target.value)}
        error={errors.email ?? ''}
        readOnly={busy}
        required
        autoComplete="email"
        placeholder={copy.form.emailPlaceholder}
      />
      <Field
        id={fieldIdOf(formId, CONTACT_FIELD.MESSAGE)}
        name={CONTACT_FIELD.MESSAGE}
        label={copy.form.messageLabel}
        multiline
        value={values.message}
        onChange={(event) => onChange(CONTACT_FIELD.MESSAGE, event.target.value)}
        error={errors.message ?? ''}
        aria-describedby={counterId}
        readOnly={busy}
        required
        minLength={CONTACT_LIMITS.messageMin}
        maxLength={CONTACT_LIMITS.messageMax}
        rows={MESSAGE_ROWS}
        placeholder={copy.form.messagePlaceholder}
      />
      <p id={counterId} className="contact-count">
        {values.message.trim().length}
        {copy.form.counterSeparator}
        {CONTACT_LIMITS.messageMax}
      </p>
    </>
  );
}

function renderSubmitRow(copy: ContactFormCopy, submission: Submission) {
  const { busy, status, errorMsg } = submission;
  const failedLine = errorMsg ? copy.form.statusFailed : copy.form.statusInvalid;
  const settledLine = status === CONTACT_STATUS.ERROR ? failedLine : copy.form.waiting;
  const statusLine = busy ? copy.form.sending : settledLine;
  return (
    <div className="contact-submit-row">
      <button
        type="submit"
        aria-disabled={busy}
        aria-busy={busy}
        className="btn contact-send"
        data-variant="primary"
        data-reserve={longestCopy([copy.form.submit, copy.form.submitting])}
      >
        <span>{busy ? copy.form.submitting : copy.form.submit}</span>
      </button>
      <p
        className="contact-waiting"
        role="status"
        data-testid="contact-status"
        data-reserve={longestCopy([
          copy.form.waiting,
          copy.form.sending,
          copy.form.statusInvalid,
          copy.form.statusFailed,
        ])}
      >
        <span>{statusLine}</span>
      </p>
    </div>
  );
}

export function ContactForm({
  copy,
  chrome,
  privacyNotice,
}: {
  copy: ContactFormCopy;
  chrome: TerminalChrome;
  privacyNotice: ReactElement;
}) {
  const messageStore = useMessageStore();
  const [values, setTyped] = useContactValues(messageStore);
  const [honeypot, setHoneypot] = useState('');
  const [reopened, setReopened] = useState(false);
  const submission = useContactSubmit({ copy, values, honeypot });
  const { status } = submission;
  const { formRef, attachForm, focusSummary } = useFormRefs(reopened, submission.failureCount);
  const formId = useId();

  const fieldShown = status !== CONTACT_STATUS.SUCCESS && status !== CONTACT_STATUS.QUEUED;
  useBoundMessageField(messageStore, fieldIdOf(formId, CONTACT_FIELD.MESSAGE), fieldShown);
  useTypedBeforeHydration(formRef, setTyped, messageStore);

  function dismissResult() {
    submission.dismiss();
    setReopened(true);
  }

  function change(field: ContactField, value: string) {
    if (field === CONTACT_FIELD.MESSAGE) messageStore.set(value);
    else setTyped((current) => ({ ...current, [field]: value }));
    submission.noteEdit(field, value);
  }

  if (status === CONTACT_STATUS.SUCCESS || status === CONTACT_STATUS.QUEUED) {
    return (
      <ContactShell chrome={chrome}>
        <ContactResult
          copy={copy}
          status={status}
          receipt={submission.receipt}
          onDismiss={dismissResult}
        />
      </ContactShell>
    );
  }

  return (
    <ContactShell chrome={chrome}>
      <form
        ref={attachForm}
        action={submission.submitFromFormData}
        onSubmit={submission.submit}
        noValidate
        className="contact-form"
        aria-busy={submission.busy}
        data-testid="contact-form"
      >
        {renderErrorSummary({
          copy,
          submission,
          message: values.message,
          formId,
          onMount: focusSummary,
        })}
        {renderHoneypot(honeypot, setHoneypot)}
        <p className="contact-required">{copy.form.requiredNote}</p>
        {renderFields({ copy, values, submission, formId, onChange: change })}
        {renderSubmitRow(copy, submission)}
        <IslandSlot />
        <p className="contact-privacy">{privacyNotice}</p>
      </form>
    </ContactShell>
  );
}
