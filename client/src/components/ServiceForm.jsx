import { useEffect, useRef, useState } from 'react';
import { clearStoredAdminKey, getStoredAdminKey, setStoredAdminKey } from '../api/adminKey.js';
import { ApiError } from '../api/client.js';
import {
  buildMonitoringSummary,
  EXPECTED_STATUS_PRESETS,
  FAILURES_TO_OPEN_INCIDENT,
  formatIntervalReadable,
  INTERVAL_PRESETS,
  msToTimeoutSecInput,
  SUCCESSES_TO_RESOLVE_INCIDENT,
  timeoutSecToMs,
  validateServiceForm,
} from '../api/format.js';
import styles from './ServiceForm.module.css';

const FIELD_ORDER = ['name', 'url', 'intervalSec', 'timeoutSec', 'expectedStatus', 'adminKey'];
const URL_ERROR_CODES = new Set(['INVALID_URL', 'SSRF_BLOCKED', 'DNS_LOOKUP_FAILED']);

const INTERVAL_LABELS = {
  10: '10 s',
  30: '30 s',
  60: '1 min',
  300: '5 min',
};

const STATUS_LABELS = {
  200: '200 OK',
  201: '201',
  204: '204',
};

function toFormValues(initialValues) {
  return {
    name: initialValues?.name ?? '',
    url: initialValues?.url ?? '',
    intervalSec: String(initialValues?.intervalSec ?? 30),
    timeoutSec: msToTimeoutSecInput(initialValues?.timeoutMs ?? 3000),
    expectedStatus: String(initialValues?.expectedStatus ?? 200),
  };
}

/**
 * Shared configuration form for adding or editing a monitored service.
 * Groups fields into logical sections, offers check interval and HTTP status presets,
 * displays human-readable timeout seconds while submitting exact milliseconds,
 * explains live incident thresholds, and prevents background SSE refreshes from overwriting edits.
 *
 * @param {{
 *   initialValues?: {
 *     id?: string,
 *     name?: string,
 *     url?: string,
 *     intervalSec?: number,
 *     timeoutMs?: number,
 *     expectedStatus?: number
 *   },
 *   mode?: 'create' | 'edit',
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
export function ServiceForm({ initialValues, mode = 'create', submitLabel, onSubmit, onCancel }) {
  const [values, setValues] = useState(() => toFormValues(initialValues));
  const [customIntervalOpen, setCustomIntervalOpen] = useState(
    () => !INTERVAL_PRESETS.includes(Number(initialValues?.intervalSec ?? 30)),
  );
  const [customStatusOpen, setCustomStatusOpen] = useState(
    () => !EXPECTED_STATUS_PRESETS.includes(Number(initialValues?.expectedStatus ?? 200)),
  );
  const [adminKey, setAdminKey] = useState(() => getStoredAdminKey());
  const [showAdminInput, setShowAdminInput] = useState(() => !getStoredAdminKey());
  const [revealAdminKey, setRevealAdminKey] = useState(false);
  const [touched, setTouched] = useState({});
  const [errors, setErrors] = useState({});
  const [dirty, setDirty] = useState(false);
  const [serverError, setServerError] = useState('');
  const [savedNotice, setSavedNotice] = useState('');
  const [saving, setSaving] = useState(false);

  const submittingRef = useRef(false);
  const valuesRef = useRef(values);
  const adminKeyRef = useRef(adminKey);
  const touchedRef = useRef(touched);

  const refs = {
    name: useRef(null),
    url: useRef(null),
    intervalSec: useRef(null),
    timeoutSec: useRef(null),
    expectedStatus: useRef(null),
    adminKey: useRef(null),
  };

  // Sync server values into the form only while untouched so SSE checks never erase active typing.
  useEffect(() => {
    if (dirty || !initialValues) {
      return;
    }
    const next = toFormValues(initialValues);
    const prev = valuesRef.current;
    if (
      prev.name === next.name &&
      prev.url === next.url &&
      prev.intervalSec === next.intervalSec &&
      prev.timeoutSec === next.timeoutSec &&
      prev.expectedStatus === next.expectedStatus
    ) {
      return;
    }
    valuesRef.current = next;
    setValues(next);
    setCustomIntervalOpen(!INTERVAL_PRESETS.includes(Number(next.intervalSec)));
    setCustomStatusOpen(!EXPECTED_STATUS_PRESETS.includes(Number(next.expectedStatus)));
  }, [
    dirty,
    initialValues,
    initialValues?.name,
    initialValues?.url,
    initialValues?.intervalSec,
    initialValues?.timeoutMs,
    initialValues?.expectedStatus,
  ]);

  function validateAll(nextValues, nextAdminKey) {
    const nextErrors = validateServiceForm(nextValues);
    if (!nextAdminKey.trim()) {
      nextErrors.adminKey = 'Enter the admin key to save changes.';
    }
    return nextErrors;
  }

  function applyFieldChange(field, nextVal, forceValidate = false) {
    const nextValues = { ...valuesRef.current, [field]: nextVal };
    valuesRef.current = nextValues;
    setValues(nextValues);
    setDirty(true);
    setSavedNotice('');
    setServerError('');

    const nextErrors = validateAll(nextValues, adminKeyRef.current);
    const currentTouched = touchedRef.current;
    const isTouched = Boolean(currentTouched[field]) || forceValidate;

    setErrors((prev) => {
      const updated = { ...prev };
      if (isTouched || prev[field]) {
        updated[field] = nextErrors[field] ?? '';
      }
      if (field === 'intervalSec' || field === 'timeoutSec') {
        const nextTimeoutErr = nextErrors.timeoutSec ?? '';
        const shouldShowTimeout =
          Boolean(currentTouched.timeoutSec) ||
          Boolean(prev.timeoutSec) ||
          nextTimeoutErr.includes('less than');
        if (shouldShowTimeout) {
          updated.timeoutSec = nextTimeoutErr;
        }
      }
      return updated;
    });
  }

  function handleBlur(field) {
    const nextTouched = {
      ...touchedRef.current,
      [field]: true,
      ...(field === 'intervalSec' ? { timeoutSec: true } : {}),
    };
    touchedRef.current = nextTouched;
    setTouched(nextTouched);
    const nextErrors = validateAll(valuesRef.current, adminKeyRef.current);
    setErrors((prev) => ({
      ...prev,
      [field]: nextErrors[field] ?? '',
      ...(field === 'intervalSec' ? { timeoutSec: nextErrors.timeoutSec ?? '' } : {}),
    }));
  }

  function focusFirstError(nextErrors) {
    for (const key of FIELD_ORDER) {
      if (nextErrors[key]) {
        if (key === 'adminKey') {
          setShowAdminInput(true);
        } else if (key === 'intervalSec') {
          setCustomIntervalOpen(true);
        } else if (key === 'expectedStatus') {
          setCustomStatusOpen(true);
        }
        queueMicrotask(() => refs[key].current?.focus());
        return;
      }
    }
  }

  function selectIntervalPreset(presetSec) {
    setCustomIntervalOpen(false);
    touchedRef.current = { ...touchedRef.current, intervalSec: true };
    setTouched(touchedRef.current);
    applyFieldChange('intervalSec', String(presetSec), true);
  }

  function openCustomInterval() {
    setCustomIntervalOpen(true);
    queueMicrotask(() => refs.intervalSec.current?.focus());
  }

  function selectStatusPreset(code) {
    setCustomStatusOpen(false);
    touchedRef.current = { ...touchedRef.current, expectedStatus: true };
    setTouched(touchedRef.current);
    applyFieldChange('expectedStatus', String(code), true);
  }

  function openCustomStatus() {
    setCustomStatusOpen(true);
    queueMicrotask(() => refs.expectedStatus.current?.focus());
  }

  function handleResetEdit() {
    const baseline = toFormValues(initialValues);
    valuesRef.current = baseline;
    touchedRef.current = {};
    setValues(baseline);
    setCustomIntervalOpen(!INTERVAL_PRESETS.includes(Number(initialValues?.intervalSec ?? 30)));
    setCustomStatusOpen(
      !EXPECTED_STATUS_PRESETS.includes(Number(initialValues?.expectedStatus ?? 200)),
    );
    setTouched({});
    setErrors({});
    setServerError('');
    setSavedNotice('');
    setDirty(false);
  }

  function mapServerErrors(err) {
    if (err instanceof ApiError && err.status === 401) {
      clearStoredAdminKey();
      setShowAdminInput(true);
      const mapped = { adminKey: 'Admin key was rejected. Check and retry.' };
      setErrors((prev) => ({ ...prev, ...mapped }));
      focusFirstError(mapped);
      return true;
    }

    if (err instanceof ApiError && URL_ERROR_CODES.has(err.code)) {
      const mapped = { url: err.message };
      setErrors((prev) => ({ ...prev, ...mapped }));
      focusFirstError(mapped);
      return true;
    }

    if (err instanceof ApiError && err.code === 'VALIDATION_ERROR' && Array.isArray(err.details)) {
      const mapped = {};
      for (const issue of err.details) {
        const rawKey = Array.isArray(issue?.path) ? issue.path[0] : null;
        const fieldKey = rawKey === 'timeoutMs' ? 'timeoutSec' : rawKey;
        if (fieldKey && FIELD_ORDER.includes(fieldKey) && issue.message && !mapped[fieldKey]) {
          mapped[fieldKey] = issue.message;
        }
      }
      if (Object.keys(mapped).length > 0) {
        setErrors((prev) => ({ ...prev, ...mapped }));
        focusFirstError(mapped);
        return true;
      }
    }

    return false;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (submittingRef.current) {
      return;
    }

    setServerError('');
    setSavedNotice('');
    const allTouched = {
      name: true,
      url: true,
      intervalSec: true,
      timeoutSec: true,
      expectedStatus: true,
      adminKey: true,
    };
    touchedRef.current = allTouched;
    setTouched(allTouched);

    const currentValues = valuesRef.current;
    const currentKey = adminKeyRef.current;
    const nextErrors = validateAll(currentValues, currentKey);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      focusFirstError(nextErrors);
      return;
    }

    const trimmedKey = currentKey.trim();
    submittingRef.current = true;
    setSaving(true);
    try {
      setStoredAdminKey(trimmedKey);
      await onSubmit(
        {
          name: currentValues.name.trim(),
          url: currentValues.url.trim(),
          intervalSec: Number(currentValues.intervalSec),
          timeoutMs: timeoutSecToMs(currentValues.timeoutSec),
          expectedStatus: Number(currentValues.expectedStatus),
        },
        trimmedKey,
      );
      setDirty(false);
      setShowAdminInput(false);
      setSavedNotice(mode === 'edit' ? 'Changes saved.' : '');
    } catch (err) {
      if (!mapServerErrors(err)) {
        setServerError(err instanceof Error ? err.message : 'Unable to save service.');
      }
    } finally {
      submittingRef.current = false;
      setSaving(false);
    }
  }

  const parsedInterval = Number(values.intervalSec);
  const parsedTimeoutMs = timeoutSecToMs(values.timeoutSec);
  const parsedStatus = Number(values.expectedStatus);
  const activeIntervalPreset =
    !customIntervalOpen && INTERVAL_PRESETS.includes(parsedInterval) ? parsedInterval : 'custom';
  const activeStatusPreset =
    !customStatusOpen && EXPECTED_STATUS_PRESETS.includes(parsedStatus) ? parsedStatus : 'custom';

  const summaryText = buildMonitoringSummary({
    intervalSec: parsedInterval,
    timeoutMs: parsedTimeoutMs,
    expectedStatus: parsedStatus,
  });

  return (
    <form className={styles.form} onSubmit={handleSubmit} noValidate>
      <section className={styles.section} aria-labelledby="section-service-details">
        <div className={styles.sectionHeader}>
          <h2 id="section-service-details" className={styles.sectionTitle}>
            Service details
          </h2>
          <p className={styles.sectionDescription}>
            Name the service and specify the endpoint Blackbox will inspect.
          </p>
        </div>

        <div className={styles.field}>
          <label className={styles.label} htmlFor="service-name">
            Service name
          </label>
          <input
            ref={refs.name}
            id="service-name"
            name="name"
            type="text"
            maxLength={100}
            aria-required="true"
            className={`${styles.input} ${errors.name ? styles.inputError : ''}`}
            value={values.name}
            onChange={(e) => applyFieldChange('name', e.target.value)}
            onBlur={() => handleBlur('name')}
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? 'service-name-error' : undefined}
            placeholder="e.g. Checkout API or Auth Service"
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
            maxLength={2048}
            aria-required="true"
            className={`${styles.input} ${styles.inputMono} ${errors.url ? styles.inputError : ''}`}
            value={values.url}
            onChange={(e) => applyFieldChange('url', e.target.value)}
            onBlur={() => handleBlur('url')}
            aria-invalid={Boolean(errors.url)}
            aria-describedby={
              errors.url ? 'service-url-hint service-url-error' : 'service-url-hint'
            }
            placeholder="https://api.example.com/health"
          />
          <p id="service-url-hint" className={styles.hint}>
            Checked with HTTP GET. Use a dedicated health endpoint; redirects are not followed.
          </p>
          {errors.url && (
            <p id="service-url-error" className={styles.errorText}>
              {errors.url}
            </p>
          )}
        </div>
      </section>

      <section className={styles.section} aria-labelledby="section-monitoring-config">
        <div className={styles.sectionHeader}>
          <h2 id="section-monitoring-config" className={styles.sectionTitle}>
            Monitoring configuration
          </h2>
          <p className={styles.sectionDescription}>
            Choose check cadence, request deadline, and the expected healthy status code.
          </p>
        </div>

        <div className={styles.field}>
          <div className={styles.labelRow}>
            <span className={styles.label} id="interval-group-label">
              Check interval
            </span>
            <span className={styles.metaHint}>
              {Number.isInteger(parsedInterval) && parsedInterval >= 10 && parsedInterval <= 3600
                ? `Every ${formatIntervalReadable(parsedInterval)}`
                : '10–3600 seconds'}
            </span>
          </div>

          <div
            className={styles.segmentedTrack}
            role="group"
            aria-labelledby="interval-group-label"
          >
            {INTERVAL_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                className={`${styles.segmentButton} ${
                  activeIntervalPreset === preset ? styles.segmentActive : ''
                } tabular`}
                aria-pressed={activeIntervalPreset === preset}
                onClick={() => selectIntervalPreset(preset)}
              >
                {INTERVAL_LABELS[preset]}
              </button>
            ))}
            <button
              type="button"
              className={`${styles.segmentButton} ${
                activeIntervalPreset === 'custom' ? styles.segmentActive : ''
              }`}
              aria-pressed={activeIntervalPreset === 'custom'}
              onClick={openCustomInterval}
            >
              Custom
            </button>
          </div>

          {customIntervalOpen && (
            <div className={styles.customRow}>
              <label className={styles.customLabel} htmlFor="service-interval">
                Custom interval (10–3600 seconds):
              </label>
              <input
                ref={refs.intervalSec}
                id="service-interval"
                name="intervalSec"
                type="number"
                min="10"
                max="3600"
                step="1"
                className={`${styles.input} ${styles.customInput} tabular ${
                  errors.intervalSec ? styles.inputError : ''
                }`}
                value={values.intervalSec}
                onChange={(e) => applyFieldChange('intervalSec', e.target.value)}
                onBlur={() => handleBlur('intervalSec')}
                aria-invalid={Boolean(errors.intervalSec)}
                aria-describedby={errors.intervalSec ? 'service-interval-error' : undefined}
              />
            </div>
          )}

          {errors.intervalSec && (
            <p id="service-interval-error" className={styles.errorText}>
              {errors.intervalSec}
            </p>
          )}
        </div>

        <div className={styles.twoCol}>
          <div className={styles.field}>
            <div className={styles.labelRow}>
              <label className={styles.label} htmlFor="service-timeout">
                Timeout
              </label>
              <span className={styles.metaHint}>
                {Number.isInteger(parsedTimeoutMs) && parsedTimeoutMs >= 100
                  ? `${parsedTimeoutMs} ms`
                  : 'min 100 ms'}
              </span>
            </div>

            <div className={`${styles.inputGroup} ${errors.timeoutSec ? styles.inputError : ''}`}>
              <input
                ref={refs.timeoutSec}
                id="service-timeout"
                name="timeoutSec"
                type="number"
                min="0.1"
                step="0.1"
                aria-required="true"
                className={`${styles.groupInput} tabular`}
                value={values.timeoutSec}
                onChange={(e) => applyFieldChange('timeoutSec', e.target.value)}
                onBlur={() => handleBlur('timeoutSec')}
                aria-invalid={Boolean(errors.timeoutSec)}
                aria-describedby={
                  errors.timeoutSec
                    ? 'service-timeout-hint service-timeout-error'
                    : 'service-timeout-hint'
                }
              />
              <span className={styles.unitAddon} aria-hidden="true">
                s
              </span>
            </div>
            <p id="service-timeout-hint" className={styles.hint}>
              {Number.isInteger(parsedInterval) && parsedInterval >= 10
                ? `Must be under ${parsedInterval} s so checks cannot overlap.`
                : 'Must stay strictly below the check interval.'}
            </p>
            {errors.timeoutSec && (
              <p id="service-timeout-error" className={styles.errorText}>
                {errors.timeoutSec}
              </p>
            )}
          </div>

          <div className={styles.field}>
            <span className={styles.label} id="status-group-label">
              Expected HTTP response
            </span>

            <div
              className={styles.segmentedTrack}
              role="group"
              aria-labelledby="status-group-label"
            >
              {EXPECTED_STATUS_PRESETS.map((code) => (
                <button
                  key={code}
                  type="button"
                  className={`${styles.segmentButton} ${
                    activeStatusPreset === code ? styles.segmentActive : ''
                  } tabular`}
                  aria-pressed={activeStatusPreset === code}
                  onClick={() => selectStatusPreset(code)}
                >
                  {STATUS_LABELS[code]}
                </button>
              ))}
              <button
                type="button"
                className={`${styles.segmentButton} ${
                  activeStatusPreset === 'custom' ? styles.segmentActive : ''
                }`}
                aria-pressed={activeStatusPreset === 'custom'}
                onClick={openCustomStatus}
              >
                Custom
              </button>
            </div>

            {customStatusOpen && (
              <div className={styles.customRow}>
                <label className={styles.customLabel} htmlFor="service-status">
                  Status code (100–599):
                </label>
                <input
                  ref={refs.expectedStatus}
                  id="service-status"
                  name="expectedStatus"
                  type="number"
                  min="100"
                  max="599"
                  step="1"
                  className={`${styles.input} ${styles.customInput} tabular ${
                    errors.expectedStatus ? styles.inputError : ''
                  }`}
                  value={values.expectedStatus}
                  onChange={(e) => applyFieldChange('expectedStatus', e.target.value)}
                  onBlur={() => handleBlur('expectedStatus')}
                  aria-invalid={Boolean(errors.expectedStatus)}
                  aria-describedby={errors.expectedStatus ? 'service-status-error' : undefined}
                />
              </div>
            )}

            {errors.expectedStatus && (
              <p id="service-status-error" className={styles.errorText}>
                {errors.expectedStatus}
              </p>
            )}
          </div>
        </div>

        <div className={styles.summaryBox} aria-live="polite">
          <div className={styles.summaryTop}>
            <span className={styles.summaryLabel}>Live monitoring summary</span>
            <div className={styles.ruleChips}>
              <span className={styles.ruleChip}>{FAILURES_TO_OPEN_INCIDENT} failures to open</span>
              <span className={styles.ruleChip}>
                {SUCCESSES_TO_RESOLVE_INCIDENT} successes to resolve
              </span>
            </div>
          </div>
          <p className={`${styles.summaryCopy} tabular`}>{summaryText}</p>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="section-authorization">
        <div className={styles.sectionHeader}>
          <h2 id="section-authorization" className={styles.sectionTitle}>
            Authorization
          </h2>
          <p className={styles.sectionDescription}>
            Service creation and updates require your shared admin key.
          </p>
        </div>

        {!showAdminInput ? (
          <div className={styles.adminRow}>
            <span className={styles.adminStatus}>
              <span className={styles.adminDot} aria-hidden="true" />
              Admin key active for this browser tab
            </span>
            <button
              type="button"
              className={styles.linkButton}
              onClick={() => {
                clearStoredAdminKey();
                adminKeyRef.current = '';
                setAdminKey('');
                setShowAdminInput(true);
                queueMicrotask(() => refs.adminKey.current?.focus());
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
            <div className={`${styles.inputGroup} ${errors.adminKey ? styles.inputError : ''}`}>
              <input
                ref={refs.adminKey}
                id="admin-key-input"
                name="adminKey"
                type={revealAdminKey ? 'text' : 'password'}
                autoComplete="off"
                aria-required="true"
                className={styles.groupInput}
                value={adminKey}
                onChange={(e) => {
                  const val = e.target.value;
                  adminKeyRef.current = val;
                  setAdminKey(val);
                  setServerError('');
                  setSavedNotice('');
                  if (touchedRef.current.adminKey || errors.adminKey) {
                    setErrors((prev) => ({
                      ...prev,
                      adminKey: val.trim() ? '' : 'Enter the admin key to save changes.',
                    }));
                  }
                }}
                onBlur={() => {
                  touchedRef.current = { ...touchedRef.current, adminKey: true };
                  setTouched(touchedRef.current);
                  setErrors((prev) => ({
                    ...prev,
                    adminKey: adminKeyRef.current.trim()
                      ? ''
                      : 'Enter the admin key to save changes.',
                  }));
                }}
                aria-invalid={Boolean(errors.adminKey)}
                aria-describedby={
                  errors.adminKey ? 'admin-key-error admin-key-hint' : 'admin-key-hint'
                }
                placeholder="Enter server admin key"
              />
              <button
                type="button"
                className={styles.inlineAction}
                aria-pressed={revealAdminKey}
                aria-label={revealAdminKey ? 'Hide admin key' : 'Show admin key'}
                onClick={() => setRevealAdminKey((prev) => !prev)}
              >
                {revealAdminKey ? 'Hide' : 'Show'}
              </button>
            </div>
            <p id="admin-key-hint" className={styles.hint}>
              Remembered only until you close this browser tab.
            </p>
            {errors.adminKey && (
              <p id="admin-key-error" className={styles.errorText}>
                {errors.adminKey}
              </p>
            )}
          </div>
        )}
      </section>

      <div className={styles.footer}>
        <div className={styles.footerFeedback}>
          {serverError && (
            <p className={styles.errorText} role="alert">
              {serverError}
            </p>
          )}
          <div className={styles.actions}>
            <button type="submit" className={styles.primaryButton} disabled={saving}>
              {saving ? (mode === 'edit' ? 'Saving…' : 'Starting…') : submitLabel}
            </button>
            {mode === 'edit' ? (
              <button
                type="button"
                className={styles.secondaryButton}
                disabled={!dirty || saving}
                onClick={handleResetEdit}
              >
                Reset
              </button>
            ) : (
              onCancel && (
                <button type="button" className={styles.secondaryButton} onClick={onCancel}>
                  Cancel
                </button>
              )
            )}
            {savedNotice && (
              <span className={styles.savedNote} role="status" aria-live="polite">
                {savedNotice}
              </span>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
