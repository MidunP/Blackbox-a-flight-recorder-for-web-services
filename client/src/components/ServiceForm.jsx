import { useEffect, useRef, useState } from 'react';
import { getStoredAdminKey, setStoredAdminKey } from '../api/adminKey.js';
import {
  buildShortScheduleSummary,
  EXPECTED_STATUS_PRESETS,
  INTERVAL_PRESETS,
  msToTimeoutSecInput,
  timeoutSecToMs,
  validateServiceForm,
} from '../api/format.js';
import { RecorderRibbon } from './RecorderRibbon.jsx';
import styles from './ServiceForm.module.css';

function toInitialValues(initial) {
  return {
    name: initial?.name ?? '',
    url: initial?.url ?? '',
    intervalSec: String(initial?.intervalSec ?? 30),
    timeoutSec: msToTimeoutSecInput(initial?.timeoutMs ?? 3000),
    expectedStatus: String(initial?.expectedStatus ?? 200),
  };
}

function formatPresetInterval(sec) {
  if (sec >= 60) {
    return `${sec / 60} min`;
  }
  return `${sec} s`;
}

/**
 * Shared Add/Edit monitoring form with presets, seconds-based timeout converted cleanly to ms,
 * blur+submit validation with focus-first-error, SSE-safe state refs, and a plain side summary.
 *
 * @param {{
 *   mode?: 'create' | 'edit',
 *   initialValues?: Record<string, unknown>,
 *   submitLabel?: string,
 *   onCancel?: () => void,
 *   onSubmit: (payload: Record<string, unknown>, adminKey: string) => Promise<void>
 * }} props
 */
export function ServiceForm({ mode = 'create', initialValues, submitLabel, onCancel, onSubmit }) {
  const initialRef = useRef(toInitialValues(initialValues));
  const [values, setValues] = useState(initialRef.current);
  const [adminKey, setAdminKey] = useState(() => getStoredAdminKey());
  const [showAdminKey, setShowAdminKey] = useState(false);

  const [touched, setTouched] = useState({});
  const [adminKeyTouched, setAdminKeyTouched] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const [customIntervalOpen, setCustomIntervalOpen] = useState(
    () => !INTERVAL_PRESETS.includes(Number(initialRef.current.intervalSec)),
  );
  const [customStatusOpen, setCustomStatusOpen] = useState(
    () => !EXPECTED_STATUS_PRESETS.includes(Number(initialRef.current.expectedStatus)),
  );

  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState(null);

  const valuesRef = useRef(values);
  valuesRef.current = values;
  const adminKeyRef = useRef(adminKey);
  adminKeyRef.current = adminKey;
  const touchedRef = useRef(touched);
  touchedRef.current = touched;
  const submittingRef = useRef(false);

  const nameRef = useRef(null);
  const urlRef = useRef(null);
  const intervalRef = useRef(null);
  const timeoutRef = useRef(null);
  const statusRef = useRef(null);
  const adminInputRef = useRef(null);

  useEffect(() => {
    if (!initialValues) return;
    const incoming = toInitialValues(initialValues);
    if (Object.keys(touchedRef.current).length === 0 && !submitted) {
      setValues(incoming);
    }
  }, [initialValues, submitted]);

  const errors = validateServiceForm(values);
  const adminError = !adminKey.trim() ? 'Enter your admin key to save changes.' : null;

  function fieldError(fieldName) {
    if (!touched[fieldName] && !submitted) return null;
    return errors[fieldName] ?? null;
  }

  function updateField(fieldName, nextValue) {
    const next = { ...valuesRef.current, [fieldName]: nextValue };
    valuesRef.current = next;
    setValues(next);
    setServerError(null);
  }

  function markTouched(fieldName) {
    setTouched((prev) => {
      if (prev[fieldName]) return prev;
      return { ...prev, [fieldName]: true };
    });
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submittingRef.current) return;

    setSubmitted(true);
    setAdminKeyTouched(true);
    setServerError(null);

    const currentValues = valuesRef.current;
    const currentErrors = validateServiceForm(currentValues);
    const trimmedKey = adminKeyRef.current.trim();
    const firstField = [
      ['name', nameRef],
      ['url', urlRef],
      ['intervalSec', intervalRef],
      ['timeoutSec', timeoutRef],
      ['expectedStatus', statusRef],
    ].find(([key]) => Boolean(currentErrors[key]));

    if (firstField) {
      firstField[1].current?.focus();
      return;
    }

    if (!trimmedKey) {
      adminInputRef.current?.focus();
      return;
    }

    const payload = {
      name: currentValues.name.trim(),
      url: currentValues.url.trim(),
      intervalSec: Number(currentValues.intervalSec.trim()),
      timeoutMs: timeoutSecToMs(currentValues.timeoutSec),
      expectedStatus: Number(currentValues.expectedStatus.trim()),
    };

    submittingRef.current = true;
    setSubmitting(true);
    setStoredAdminKey(trimmedKey);

    try {
      await onSubmit(payload, trimmedKey);
    } catch (err) {
      setServerError(err.message || 'Could not save monitoring target.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  }

  const parsedInterval = Number(values.intervalSec);
  const parsedTimeoutMs = timeoutSecToMs(values.timeoutSec);
  const parsedStatus = Number(values.expectedStatus);

  const summary = buildShortScheduleSummary({
    intervalSec: parsedInterval,
    timeoutMs: parsedTimeoutMs,
    expectedStatus: parsedStatus,
  });

  const resolvedLabel = submitLabel || (mode === 'edit' ? 'Save changes' : 'Start monitoring');

  return (
    <div className={styles.splitLayout} data-mode={mode}>
      <form className={styles.formPanel} onSubmit={handleSubmit} noValidate>
        {serverError && (
          <p className={styles.bannerError} role="alert">
            {serverError}
          </p>
        )}

        <div className={styles.field}>
          <label className={styles.label} htmlFor="service-name">
            Service name
          </label>
          <input
            ref={nameRef}
            id="service-name"
            name="name"
            type="text"
            className={`${styles.input} ${fieldError('name') ? styles.inputError : ''}`}
            placeholder="Checkout API"
            value={values.name}
            onChange={(e) => updateField('name', e.target.value)}
            onBlur={() => markTouched('name')}
            aria-invalid={Boolean(fieldError('name'))}
            aria-describedby={fieldError('name') ? 'err-service-name' : undefined}
            autoComplete="off"
          />
          {fieldError('name') && (
            <p id="err-service-name" className={styles.errorText}>
              {fieldError('name')}
            </p>
          )}
        </div>

        <div className={styles.field}>
          <div className={styles.labelRow}>
            <label className={styles.label} htmlFor="service-url">
              Health check URL
            </label>
            <span className={styles.labelMeta}>GET</span>
          </div>
          <input
            ref={urlRef}
            id="service-url"
            name="url"
            type="url"
            className={`${styles.input} ${styles.monoInput} ${
              fieldError('url') ? styles.inputError : ''
            }`}
            placeholder="https://api.example.com/health"
            value={values.url}
            onChange={(e) => updateField('url', e.target.value)}
            onBlur={() => markTouched('url')}
            aria-invalid={Boolean(fieldError('url'))}
            aria-describedby={fieldError('url') ? 'err-service-url' : undefined}
            autoComplete="off"
          />
          {fieldError('url') && (
            <p id="err-service-url" className={styles.errorText}>
              {fieldError('url')}
            </p>
          )}
        </div>

        <div className={styles.field}>
          <span className={styles.label}>Check interval</span>
          <div className={styles.presetRow} role="group" aria-label="Check interval presets">
            {INTERVAL_PRESETS.map((presetSec) => {
              const active = !customIntervalOpen && Number(values.intervalSec) === presetSec;
              return (
                <button
                  key={presetSec}
                  type="button"
                  className={`${styles.presetBtn} ${active ? styles.presetBtnActive : ''}`}
                  aria-pressed={active}
                  onClick={() => {
                    setCustomIntervalOpen(false);
                    updateField('intervalSec', String(presetSec));
                    markTouched('intervalSec');
                  }}
                >
                  {formatPresetInterval(presetSec)}
                </button>
              );
            })}
            <button
              type="button"
              className={`${styles.presetBtn} ${customIntervalOpen ? styles.presetBtnActive : ''}`}
              aria-pressed={customIntervalOpen}
              onClick={() => {
                setCustomIntervalOpen(true);
                window.setTimeout(() => intervalRef.current?.focus(), 0);
              }}
            >
              Custom
            </button>
          </div>

          <input
            ref={intervalRef}
            id="service-interval"
            name="intervalSec"
            type="number"
            inputMode="numeric"
            min={10}
            max={3600}
            step={1}
            className={`${styles.input} ${styles.monoInput} ${
              fieldError('intervalSec') ? styles.inputError : ''
            }`}
            style={
              customIntervalOpen || fieldError('intervalSec') ? undefined : { display: 'none' }
            }
            aria-label="Custom check interval in seconds"
            placeholder="30"
            value={values.intervalSec}
            onChange={(e) => {
              updateField('intervalSec', e.target.value);
            }}
            onBlur={() => markTouched('intervalSec')}
            aria-invalid={Boolean(fieldError('intervalSec'))}
            aria-describedby={fieldError('intervalSec') ? 'err-service-interval' : undefined}
          />
          {fieldError('intervalSec') && (
            <p id="err-service-interval" className={styles.errorText}>
              {fieldError('intervalSec')}
            </p>
          )}
        </div>

        <div className={styles.twoCol}>
          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label className={styles.label} htmlFor="service-timeout">
                Timeout (s)
              </label>
            </div>
            <input
              ref={timeoutRef}
              id="service-timeout"
              name="timeoutSec"
              type="number"
              inputMode="decimal"
              min={0.1}
              step="any"
              className={`${styles.input} ${styles.monoInput} ${
                fieldError('timeoutSec') ? styles.inputError : ''
              }`}
              placeholder="3"
              value={values.timeoutSec}
              onChange={(e) => updateField('timeoutSec', e.target.value)}
              onBlur={() => markTouched('timeoutSec')}
              aria-invalid={Boolean(fieldError('timeoutSec'))}
              aria-describedby={fieldError('timeoutSec') ? 'err-service-timeout' : undefined}
            />
            {fieldError('timeoutSec') && (
              <p id="err-service-timeout" className={styles.errorText}>
                {fieldError('timeoutSec')}
              </p>
            )}
          </div>

          <div className={styles.field}>
            <span className={styles.label}>Expected status</span>
            <div className={styles.presetRow} role="group" aria-label="Expected status presets">
              {EXPECTED_STATUS_PRESETS.map((code) => {
                const active = !customStatusOpen && Number(values.expectedStatus) === code;
                return (
                  <button
                    key={code}
                    type="button"
                    className={`${styles.presetBtn} ${active ? styles.presetBtnActive : ''}`}
                    aria-pressed={active}
                    onClick={() => {
                      setCustomStatusOpen(false);
                      updateField('expectedStatus', String(code));
                      markTouched('expectedStatus');
                    }}
                  >
                    {code}
                  </button>
                );
              })}
              <button
                type="button"
                className={`${styles.presetBtn} ${customStatusOpen ? styles.presetBtnActive : ''}`}
                aria-pressed={customStatusOpen}
                onClick={() => {
                  setCustomStatusOpen(true);
                  window.setTimeout(() => statusRef.current?.focus(), 0);
                }}
              >
                Custom
              </button>
            </div>

            <input
              ref={statusRef}
              id="service-status"
              name="expectedStatus"
              type="number"
              inputMode="numeric"
              min={100}
              max={599}
              step={1}
              className={`${styles.input} ${styles.monoInput} ${
                fieldError('expectedStatus') ? styles.inputError : ''
              }`}
              style={
                customStatusOpen || fieldError('expectedStatus') ? undefined : { display: 'none' }
              }
              aria-label="Custom expected HTTP status code"
              placeholder="200"
              value={values.expectedStatus}
              onChange={(e) => {
                updateField('expectedStatus', e.target.value);
              }}
              onBlur={() => markTouched('expectedStatus')}
              aria-invalid={Boolean(fieldError('expectedStatus'))}
              aria-describedby={fieldError('expectedStatus') ? 'err-service-status' : undefined}
            />
            {fieldError('expectedStatus') && (
              <p id="err-service-status" className={styles.errorText}>
                {fieldError('expectedStatus')}
              </p>
            )}
          </div>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="admin-key-input">
            Admin key
          </label>
          <div className={styles.inlineInputGroup}>
            <input
              ref={adminInputRef}
              id="admin-key-input"
              name="adminKey"
              type={showAdminKey ? 'text' : 'password'}
              className={`${styles.input} ${styles.inlineInput} ${styles.monoInput} ${
                (adminKeyTouched || submitted) && adminError ? styles.inputError : ''
              }`}
              placeholder="Session admin key"
              value={adminKey}
              onChange={(e) => {
                setAdminKey(e.target.value);
                setServerError(null);
              }}
              onBlur={() => setAdminKeyTouched(true)}
              aria-invalid={Boolean((adminKeyTouched || submitted) && adminError)}
              aria-describedby={
                (adminKeyTouched || submitted) && adminError ? 'err-admin-key' : 'hint-admin-key'
              }
              autoComplete="current-password"
            />
            <button
              type="button"
              className={styles.inlineAction}
              aria-label={showAdminKey ? 'Hide admin key' : 'Show admin key'}
              onClick={() => setShowAdminKey((v) => !v)}
            >
              {showAdminKey ? 'Hide' : 'Show'}
            </button>
          </div>
          {(adminKeyTouched || submitted) && adminError ? (
            <p id="err-admin-key" className={styles.errorText}>
              {adminError}
            </p>
          ) : (
            <p id="hint-admin-key" className={styles.hint}>
              Remembered until you close this tab.
            </p>
          )}
        </div>

        <div className={styles.actions}>
          <button type="submit" className={styles.submitBtn} disabled={submitting}>
            {submitting ? 'Saving…' : resolvedLabel}
          </button>
          {onCancel && (
            <button type="button" className={styles.cancelBtn} onClick={onCancel}>
              Cancel
            </button>
          )}
        </div>
      </form>

      <aside className={styles.summaryAside} aria-live="polite">
        <RecorderRibbon className={styles.ribbon} />
        <h2 className={styles.summaryHeading}>Monitoring preview</h2>
        <h3 className={styles.previewTitle}>{values.name.trim() || 'New service'}</h3>
        <p className={styles.summaryLead}>{summary.headline}</p>
        <p className={styles.summaryDetail}>{summary.detail}</p>

        <dl className={styles.specList}>
          <div className={styles.specRow}>
            <dt>Target</dt>
            <dd title={values.url.trim()}>{values.url.trim() || '—'}</dd>
          </div>
          <div className={styles.specRow}>
            <dt>Interval</dt>
            <dd>
              {Number.isInteger(parsedInterval) && parsedInterval >= 10 && parsedInterval <= 3600
                ? `${parsedInterval} s`
                : '—'}
            </dd>
          </div>
          <div className={styles.specRow}>
            <dt>Timeout</dt>
            <dd>
              {Number.isInteger(parsedTimeoutMs) &&
              parsedTimeoutMs >= 100 &&
              parsedTimeoutMs < parsedInterval * 1000
                ? `${values.timeoutSec.trim()} s (${parsedTimeoutMs} ms)`
                : '—'}
            </dd>
          </div>
          <div className={styles.specRow}>
            <dt>Expected status</dt>
            <dd>
              {Number.isInteger(parsedStatus) && parsedStatus >= 100 && parsedStatus <= 599
                ? `HTTP ${parsedStatus}`
                : '—'}
            </dd>
          </div>
        </dl>
      </aside>
    </div>
  );
}
