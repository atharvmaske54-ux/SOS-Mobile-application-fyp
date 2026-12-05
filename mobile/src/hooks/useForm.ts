import { useState } from 'react';

type Validators<T> = { [K in keyof T]?: (value: T[K], all: T) => string | null };

// Small form helper: holds the values, validates on submit, and clears a field's
// error as soon as the user edits it. Every form in the app uses it.
export function useForm<T extends Record<string, string>>(initial: T, validators: Validators<T>) {
  const [values, setValues] = useState<T>(initial);
  const [errors, setErrors] = useState<Partial<Record<keyof T, string>>>({});

  const setField = (key: keyof T) => (value: string) => {
    setValues(v => ({ ...v, [key]: value }));
    setErrors(e => ({ ...e, [key]: undefined }));
  };

  // Returns true when every field is valid; otherwise shows the messages.
  const validate = () => {
    const next: Partial<Record<keyof T, string>> = {};
    for (const key of Object.keys(validators) as (keyof T)[]) {
      const message = validators[key]?.(values[key], values);
      if (message) next[key] = message;
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  return { values, errors, setField, setValues, validate, reset: () => (setValues(initial), setErrors({})) };
}
