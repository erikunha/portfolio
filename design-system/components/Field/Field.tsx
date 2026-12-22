import { type InputHTMLAttributes, type TextareaHTMLAttributes, useId } from 'react';
import { cn } from '@/lib/class-names/cn';

export type FieldBase = { name: string; label: string; error?: string };
export type SingleLineProps = FieldBase &
  InputHTMLAttributes<HTMLInputElement> & { multiline?: false };
export type MultiLineProps = FieldBase &
  TextareaHTMLAttributes<HTMLTextAreaElement> & { multiline: true; rows?: number };
export type FieldProps = SingleLineProps | MultiLineProps;

const DEFAULT_TEXTAREA_ROWS = 4;

const inputClasses =
  'field-input w-full bg-transparent border border-(color:--color-accent) text-(color:--color-text) font-mono text-xs md:text-sm px-inset py-2 min-h-11 resize-y transition-[border-color] duration-200 ease-out motion-off:transition-none placeholder:text-sage-500 aria-[invalid=true]:border-coral-300';

export function Field({
  name,
  label,
  error,
  multiline,
  id: consumerId,
  className: consumerClassName,
  ...rest
}: FieldProps) {
  const generatedId = useId();
  const id = consumerId ?? generatedId;
  const errId = error ? `${id}-error` : undefined;
  const consumerDescribedBy = (rest as { 'aria-describedby'?: string })['aria-describedby'];
  const describedBy = [consumerDescribedBy, errId].filter(Boolean).join(' ') || undefined;
  const inputProps = {
    id,
    name,
    className: cn(inputClasses, consumerClassName),
    ...(error ? { 'aria-invalid': 'true' as const } : {}),
    'aria-describedby': describedBy,
  };
  return (
    <div className="field flex flex-col gap-pip">
      <label htmlFor={id} className="text-xs md:text-sm text-signal-400 tracking-lg">
        {label}
      </label>
      {multiline ? (
        <textarea
          rows={(rest as MultiLineProps).rows ?? DEFAULT_TEXTAREA_ROWS}
          {...(rest as TextareaHTMLAttributes<HTMLTextAreaElement>)}
          {...inputProps}
        />
      ) : (
        <input {...(rest as InputHTMLAttributes<HTMLInputElement>)} {...inputProps} />
      )}
      {error ? (
        <span id={errId} className="field-error text-xs text-coral-300">
          {error}
        </span>
      ) : null}
    </div>
  );
}
