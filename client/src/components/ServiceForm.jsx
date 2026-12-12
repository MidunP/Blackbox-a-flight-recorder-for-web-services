import { useRef, useState } from 'react';
import { clearStoredAdminKey, getStoredAdminKey, setStoredAdminKey } from '../api/adminKey.js';
import { ApiError } from '../api/client.js';
import { validateServiceForm } from '../api/format.js';
import styles from './ServiceForm.module.css';

const FIELD_ORDER = ['name', 'url', 'intervalSec', 'timeoutMs', 'expectedStatus', 'adminKey'];

/**
 * Shared form for adding or editing a monitored service.
 * Validates on blur and submit, preserves entered values, focuses first error,
 * disables submit while saving, and stores admin key in sessionStorage only.
 *
 * @param {{
 *   initialValues?: {
 *     name?: string,
 *     url?: string,
 *     intervalSec?: number,
 *     timeoutMs?: number,
 *     expectedStatus?: number
 *   },
 *   submitLabel: string,
 *   onSubmit: (payload: {
 *     name: string,
 *     url: string,
 *     intervalSec: number,
 *     timeoutMs: number,
 *     expectedStatus: number
 *   }, adminKey: string) => Promise<void>,
 *   onCancel?: () => void
 * }} props
 */
export function ServiceForm({ initialValues, submitLabel, onSubmit, onCancel }) {
  const [values, setValues] = useState({
    name: initialValues?.name ?? '',
    url: initialValues?.url ?? '',
    intervalSec: String(initialValues?.intervalSec ?? 30),
    timeoutMs: String(initialValues?.timeoutMs ?? 3000),
    expectedStatus: String(initialValues?.expectedStatus ?? 200),
  });
  const [adminKey, setAdminKey] = useState(() => getStoredAdminKey());
  const [showAdminInput, setShowAdminInput] = useState(() => !getStoredAdminKey());
  const [touched, setTouched] = useState({});
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [saving, setSaving] = useState(false);

  const refs = {
    name: useRef(null),
    url: useRef(null),
    intervalSec: useRef(null),
    timeoutMs: useRef(null),
    expectedStatus: useRef(null),
    adminKey: useRef(null),
  };

  function validateAll(nextValues, nextAdminKey) {
    const nextErrors = validateServiceForm(nextValues);
    if (!nextAdminKey.trim()) {
      nextErrors.adminKey = 'Enter the admin key to save changes.';
    }
    return nextErrors;
  }

  function handleChange(field, nextVal) {
    const nextValues = { ...values, [field]: nextVal };
    setValues(nextValues);
    setServerError('');
    if (touched[field] || field === 'intervalSec') {
      const nextErrors = validateAll(nextValues, adminKey);
      setErrors((prev) => ({
        ...prev,
        [field]: nextErrors[field] ?? '',
        ...(field === 'intervalSec' && touched.timeoutMs
          ? { timeoutMs: nextErrors.timeoutMs ?? '' }
          : {}),
      }));
    }
  }

  function handleBlur(field) {
    setTouched((prev) => ({ ...prev, [field]: true }));
    const nextErrors = validateAll(values, adminKey);
    setErrors((prev) => ({ ...prev, [field]: nextErrors[field] ?? '' }));
  }

  function focusFirstError(nextErrors) {
    for (const key of FIELD_ORDER) {
      if (nextErrors[key]) {
        if (key === 'adminKey') {
          setShowAdminInput(true);
        }
        queueMicrotask(() => refs[key].current?.focus());
        return;
      }
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setServerError('');
    setTouched({
      name: true,
      url: true,
      intervalSec: true,
      timeoutMs: true,
      expectedStatus: true,
      adminKey: true,
    });

    const nextErrors = validateAll(values, adminKey);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      focusFirstError(nextErrors);
      return;
    }

    const trimmedKey = adminKey.trim();
    setSaving(true);
    try {
      setStoredAdminKey(trimmedKey);
      await onSubmit(
        {
          name: values.name.trim(),
          url: values.url.trim(),
          intervalSec: Number(values.intervalSec),
          timeoutMs: Number(values.timeoutMs),
          expectedStatus: Number(values.expectedStatus),
        },
        trimmedKey,
      );
      setShowAdminInput(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        clearStoredAdminKey();
        setShowAdminInput(true);
        setErrors((prev) => ({ ...prev, adminKey: 'Admin key was rejected. Check and retry.' }));
        queueMicrotask(() => refs.adminKey.current?.focus());
      } else {
        setServerError(err instanceof Error ? err.message : 'Unable to save service.');
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={handleSubmit} noValidate>
      <div className={styles.field}>
        <label className={styles.label} htmlFor="service-name">
          Service name
        </label>
        <input
          ref={refs.name}
          id="service-name"
          name="name"
          type="text"
          className={`${styles.input} ${errors.name ? styles.inputError : ''}`}
          value={values.name}
          onChange={(e) => handleChange('name', e.target.value)}
          onBlur={() => handleBlur('name')}
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? 'service-name-error' : undefined}
          placeholder="Checkout API"
        />
        {errors.name && (
          <p id="service-name-error" className={styles.errorText}>
            {errors.name}
          </p>
        )}
      </div>

      <div className={styles.field}>
        <label className={styles.label} htmlFor="service-url">
          Health check URL
        </label>
        <input
          ref={refs.url}
          id="service-url"
          name="url"
          type="url"
          className={`${styles.input} ${errors.url ? styles.inputError : ''}`}
          value={values.url}
          onChange={(e) => handleChange('url', e.target.value)}
          onBlur={() => handleBlur('url')}
          aria-invalid={Boolean(errors.url)}
          aria-describedby={errors.url ? 'service-url-error' : undefined}
          placeholder="https://api.example.com/health"
        />
        {errors.url && (
          <p id="service-url-error" className={styles.errorText}>
            {errors.url}
          </p>
        )}
      </div>

      <div className={styles.rowTwo}>
        <div className={styles.field}>
          <label className={styles.label} htmlFor="service-interval">
            Interval (seconds)
          </label>
          <input
            ref={refs.intervalSec}
            id="service-interval"
            name="intervalSec"
            type="number"
            min="10"
            max="3600"
            className={`${styles.input} tabular ${errors.intervalSec ? styles.inputError : ''}`}
            value={values.intervalSec}
            onChange={(e) => handleChange('intervalSec', e.target.value)}
            onBlur={() => handleBlur('intervalSec')}
            aria-invalid={Boolean(errors.intervalSec)}
            aria-describedby={errors.intervalSec ? 'service-interval-error' : undefined}
          />
          {errors.intervalSec && (
            <p id="service-interval-error" className={styles.errorText}>
              {errors.intervalSec}
            </p>
          )}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="service-timeout">
            Timeout (ms)
          </label>
          <input
            ref={refs.timeoutMs}
            id="service-timeout"
            name="timeoutMs"
            type="number"
            min="100"
            className={`${styles.input} tabular ${errors.timeoutMs ? styles.inputError : ''}`}
            value={values.timeoutMs}
            onChange={(e) => handleChange('timeoutMs', e.target.value)}
            onBlur={() => handleBlur('timeoutMs')}
            aria-invalid={Boolean(errors.timeoutMs)}
            aria-describedby={errors.timeoutMs ? 'service-timeout-error' : undefined}
          />
          {errors.timeoutMs && (
            <p id="service-timeout-error" className={styles.errorText}>
              {errors.timeoutMs}
            </p>
          )}
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="service-status">
            Expected HTTP status
          </label>
          <input
            ref={refs.expectedStatus}
            id="service-status"
            name="expectedStatus"
            type="number"
            min="100"
            max="599"
            className={`${styles.input} tabular ${errors.expectedStatus ? styles.inputError : ''}`}
            value={values.expectedStatus}
            onChange={(e) => handleChange('expectedStatus', e.target.value)}
            onBlur={() => handleBlur('expectedStatus')}
            aria-invalid={Boolean(errors.expectedStatus)}
            aria-describedby={errors.expectedStatus ? 'service-status-error' : undefined}
          />
          {errors.expectedStatus && (
            <p id="service-status-error" className={styles.errorText}>
              {errors.expectedStatus}
            </p>
          )}
        </div>
      </div>

      {!showAdminInput ? (
        <div className={styles.adminRow}>
          <span>Admin key saved for this browser session.</span>
          <button
            type="button"
            className={styles.linkButton}
            onClick={() => {
              clearStoredAdminKey();
              setAdminKey('');
              setShowAdminInput(true);
            }}
          >
            Clear key
          </button>
        </div>
      ) : (
        <div className={styles.field}>
          <label className={styles.label} htmlFor="admin-key-input">
            Admin key
          </label>
          <input
            ref={refs.adminKey}
            id="admin-key-input"
            name="adminKey"
            type="password"
            autoComplete="off"
            className={`${styles.input} ${errors.adminKey ? styles.inputError : ''}`}
            value={adminKey}
            onChange={(e) => {
              setAdminKey(e.target.value);
              setServerError('');
              if (touched.adminKey) {
                setErrors((prev) => ({
                  ...prev,
                  adminKey: e.target.value.trim() ? '' : 'Enter the admin key to save changes.',
                }));
              }
            }}
            onBlur={() => {
              setTouched((prev) => ({ ...prev, adminKey: true }));
              setErrors((prev) => ({
                ...prev,
                adminKey: adminKey.trim() ? '' : 'Enter the admin key to save changes.',
              }));
            }}
            aria-invalid={Boolean(errors.adminKey)}
            aria-describedby={errors.adminKey ? 'admin-key-error' : 'admin-key-hint'}
          />
          <p id="admin-key-hint" className={styles.hint}>
            Kept in sessionStorage for this tab session only.
          </p>
          {errors.adminKey && (
            <p id="admin-key-error" className={styles.errorText}>
              {errors.adminKey}
            </p>
          )}
        </div>
      )}

      {serverError && (
        <p className={styles.errorText} role="alert">
          {serverError}
        </p>
      )}

      <div className={styles.actions}>
        <button type="submit" className={styles.primaryButton} disabled={saving}>
          {saving ? 'Saving…' : submitLabel}
        </button>
        {onCancel && (
          <button type="button" className={styles.secondaryButton} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  );
}
