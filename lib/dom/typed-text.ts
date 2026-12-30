const TYPED_FIELDS = 'input:not([type=hidden],[type=checkbox],[type=radio]),textarea';

export function typedField(root: ParentNode): HTMLInputElement | undefined {
  return Array.from(root.querySelectorAll<HTMLInputElement>(TYPED_FIELDS)).find(
    (field) => field.value !== '',
  );
}
