/**
 * Login Screen
 * Displayed when the user is not authenticated. Handles, on one screen:
 *   - login     : email + password sign in
 *   - signup    : enter details -> emails a verification code (no account yet)
 *   - verifyOtp : enter the emailed code -> creates the account & signs in
 *   - forgot    : request a password reset code by email
 *   - reset     : enter the emailed code + a new password
 *
 * Signup is a two-step OTP flow: the email must be verified before the account
 * is created. The reset flow lets accounts created via the old LinkedIn OAuth
 * (which have no password) set one and sign in.
 */

import React, { useState } from 'react';
import { useAuth } from 'shared/auth/hooks/useAuth';
import * as I from 'core/components/Icon/Icon.jsx';
import { WEB_SIGNUP_URL } from 'shared/constants/api.js';
import '../styles/LoginScreen.css';

/**
 * Account creation now happens on spurly.web (the hosted create-account +
 * onboarding flow), not inside the extension. Open that page in a new tab.
 * Uses chrome.tabs when available (extension context), falling back to
 * window.open for safety.
 */
function openWebSignup() {
  try {
    if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.create) {
      chrome.tabs.create({ url: WEB_SIGNUP_URL });
      return;
    }
  } catch (_) {
    // fall through to window.open
  }
  window.open(WEB_SIGNUP_URL, '_blank', 'noopener');
}

const MIN_PASSWORD_LENGTH = 8;
const MIN_NAME_LENGTH = 2;

const EMPTY_FORM = {
  name: '',
  email: '',
  password: '',
  confirmPassword: '',
  referralCode: '',
  code: '',
};

const HEADINGS = {
  login: { title: 'Welcome back', subtitle: 'Sign in to start capturing leads' },
  signup: { title: 'Create your account', subtitle: 'Sign up to start capturing leads' },
  verifyOtp: { title: 'Verify your email', subtitle: 'Enter the 6-digit code we emailed you' },
  forgot: { title: 'Reset your password', subtitle: 'Enter your email and we’ll send a reset code' },
  reset: { title: 'Enter your code', subtitle: 'Check your email for the 6-digit code' },
};

export default function LoginScreen() {
  const {
    login,
    requestSignupOtp,
    verifySignupOtp,
    requestPasswordReset,
    resetPassword,
    error,
    isLoading,
  } = useAuth();

  const [mode, setMode] = useState('login'); // 'login' | 'signup' | 'verifyOtp' | 'forgot' | 'reset'
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [errorMessage, setErrorMessage] = useState(null);
  const [notice, setNotice] = useState(null);
  const [isProcessing, setIsProcessing] = useState(false);

  const isSignup = mode === 'signup';
  const isVerifyOtp = mode === 'verifyOtp';
  const isForgot = mode === 'forgot';
  const isReset = mode === 'reset';

  // Modes that show the 6-digit code input.
  const showsCode = isVerifyOtp || isReset;
  // Modes that show a password input.
  const showsPassword = mode === 'login' || isSignup || isReset;

  const updateField = (field) => (event) => {
    setForm((prev) => ({ ...prev, [field]: event.target.value }));
    setFieldErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
  };

  const switchMode = (next, { keepEmail = false } = {}) => {
    setMode(next);
    setForm((prev) => (keepEmail ? { ...EMPTY_FORM, email: prev.email } : EMPTY_FORM));
    setFieldErrors({});
    setErrorMessage(null);
    setNotice(null);
  };

  /**
   * Client-side validation mirroring the backend validators so users get
   * immediate feedback before a round trip.
   */
  const validate = () => {
    const errors = {};

    if (isSignup && !form.name.trim()) {
      errors.name = 'Name is required';
    } else if (isSignup && form.name.trim().length < MIN_NAME_LENGTH) {
      errors.name = `Name must be at least ${MIN_NAME_LENGTH} characters`;
    }

    // Email is required in every mode.
    if (!form.email.trim()) {
      errors.email = 'Email is required';
    } else if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) {
      errors.email = 'Please provide a valid email address';
    }

    if (showsCode) {
      if (!/^\d{6}$/.test(form.code.trim())) {
        errors.code = 'Enter the 6-digit code';
      }
    }

    // Password is required for login, signup, and reset (a new one).
    if (showsPassword) {
      if (!form.password) {
        errors.password = 'Password is required';
      } else if (form.password.length < MIN_PASSWORD_LENGTH) {
        errors.password = `Password must be at least ${MIN_PASSWORD_LENGTH} characters`;
      }
    }

    if (isSignup || isReset) {
      if (!form.confirmPassword) {
        errors.confirmPassword = 'Please confirm your password';
      } else if (form.password !== form.confirmPassword) {
        errors.confirmPassword = 'Passwords do not match';
      }
    }

    return errors;
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setErrorMessage(null);
    setNotice(null);

    const errors = validate();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }

    try {
      setIsProcessing(true);

      if (isSignup) {
        // Step 1: send the verification code. Do NOT clear the form — we keep
        // name/password/referralCode (hidden) so "Resend code" can resubmit.
        await requestSignupOtp({
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password,
          confirmPassword: form.confirmPassword,
          referralCode: form.referralCode.trim(),
        });
        setMode('verifyOtp');
        setFieldErrors({});
        setNotice(`We sent a 6-digit code to ${form.email.trim()}.`);
        setIsProcessing(false);
      } else if (isVerifyOtp) {
        // Step 2: verify the code -> account created & signed in.
        await verifySignupOtp({
          email: form.email.trim(),
          code: form.code.trim(),
        });
      } else if (isForgot) {
        await requestPasswordReset({ email: form.email.trim() });
        // Move to the reset step, keeping the email; the backend response is
        // intentionally generic, so we always advance.
        setMode('reset');
        setForm((prev) => ({ ...EMPTY_FORM, email: prev.email }));
        setFieldErrors({});
        setNotice('If an account exists for that email, a reset code is on its way.');
        setIsProcessing(false);
      } else if (isReset) {
        await resetPassword({
          email: form.email.trim(),
          code: form.code.trim(),
          password: form.password,
          confirmPassword: form.confirmPassword,
        });
      } else {
        await login({
          email: form.email.trim(),
          password: form.password,
        });
      }
      // On success (login/verifyOtp/reset) ProtectedRoute swaps us out once
      // isAuthenticated flips true — no further action needed here.
    } catch (err) {
      const fallback = {
        signup: 'Could not send verification code.',
        verifyOtp: 'Could not verify code.',
        forgot: 'Could not send reset code.',
        reset: 'Could not reset password.',
        login: 'Could not sign in.',
      }[mode];
      setErrorMessage(err.message || fallback);
      setIsProcessing(false);
    }
  };

  const handleResend = async () => {
    setErrorMessage(null);
    setNotice(null);
    try {
      setIsProcessing(true);
      if (isVerifyOtp) {
        // Resend a signup code using the details still held in the form.
        await requestSignupOtp({
          name: form.name.trim(),
          email: form.email.trim(),
          password: form.password,
          confirmPassword: form.confirmPassword,
          referralCode: form.referralCode.trim(),
        });
        setNotice('A new code has been sent.');
      } else {
        await requestPasswordReset({ email: form.email.trim() });
        setNotice('A new code has been sent if the account exists.');
      }
    } catch (err) {
      setErrorMessage(err.message || 'Could not resend the code.');
    } finally {
      setIsProcessing(false);
    }
  };

  if (isLoading) {
    return (
      <div className="login-screen">
        <div className="login-container">
          <div className="loading">
            <I.Spinner width="32" height="32" />
            <p>Loading...</p>
          </div>
        </div>
      </div>
    );
  }

  const { title, subtitle } = HEADINGS[mode];

  const submitLabel = {
    login: 'Sign in',
    signup: 'Send verification code',
    verifyOtp: 'Verify & create account',
    forgot: 'Send reset code',
    reset: 'Reset password',
  }[mode];

  const processingLabel = {
    login: 'Signing in...',
    signup: 'Sending code...',
    verifyOtp: 'Verifying...',
    forgot: 'Sending code...',
    reset: 'Resetting...',
  }[mode];

  return (
    <div className="login-screen">
      <div className="login-container">
        <div className="login-header">
          <span className="login-logo">
            <I.Logo style={{ width: 44, height: 44 }} />
          </span>
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </div>

        <form className="login-content" onSubmit={handleSubmit} noValidate>
          {(errorMessage || error) && (
            <div className="error-message">
              <I.Error width="18" height="18" />
              <span>{errorMessage || error}</span>
            </div>
          )}

          {notice && !errorMessage && (
            <div className="notice-message">
              <I.Check width="18" height="18" />
              <span>{notice}</span>
            </div>
          )}

          {isSignup && (
            <div className="form-field">
              <label htmlFor="login-name">Full name</label>
              <input
                id="login-name"
                type="text"
                autoComplete="name"
                placeholder="Jane Doe"
                value={form.name}
                onChange={updateField('name')}
                disabled={isProcessing}
                className={fieldErrors.name ? 'has-error' : ''}
              />
              {fieldErrors.name && <span className="field-error">{fieldErrors.name}</span>}
            </div>
          )}

          <div className="form-field">
            <label htmlFor="login-email">Email</label>
            <input
              id="login-email"
              type="email"
              autoComplete="email"
              placeholder="you@company.com"
              value={form.email}
              onChange={updateField('email')}
              disabled={isProcessing || isReset || isVerifyOtp}
              className={fieldErrors.email ? 'has-error' : ''}
            />
            {fieldErrors.email && <span className="field-error">{fieldErrors.email}</span>}
          </div>

          {showsCode && (
            <div className="form-field">
              <label htmlFor="login-code">6-digit code</label>
              <input
                id="login-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="123456"
                value={form.code}
                onChange={updateField('code')}
                disabled={isProcessing}
                className={fieldErrors.code ? 'has-error' : ''}
              />
              {fieldErrors.code && <span className="field-error">{fieldErrors.code}</span>}
            </div>
          )}

          {showsPassword && (
            <div className="form-field">
              <label htmlFor="login-password">
                {isReset ? 'New password' : 'Password'}
              </label>
              <input
                id="login-password"
                type="password"
                autoComplete={isSignup || isReset ? 'new-password' : 'current-password'}
                placeholder="••••••••"
                value={form.password}
                onChange={updateField('password')}
                disabled={isProcessing}
                className={fieldErrors.password ? 'has-error' : ''}
              />
              {fieldErrors.password && (
                <span className="field-error">{fieldErrors.password}</span>
              )}
            </div>
          )}

          {(isSignup || isReset) && (
            <div className="form-field">
              <label htmlFor="login-confirm-password">Confirm password</label>
              <input
                id="login-confirm-password"
                type="password"
                autoComplete="new-password"
                placeholder="••••••••"
                value={form.confirmPassword}
                onChange={updateField('confirmPassword')}
                disabled={isProcessing}
                className={fieldErrors.confirmPassword ? 'has-error' : ''}
              />
              {fieldErrors.confirmPassword && (
                <span className="field-error">{fieldErrors.confirmPassword}</span>
              )}
            </div>
          )}

          {isSignup && (
            <div className="form-field">
              <label htmlFor="login-referral">
                Referral code <span className="field-optional">(optional)</span>
              </label>
              <input
                id="login-referral"
                type="text"
                autoComplete="off"
                placeholder="Have a code? Enter it here"
                value={form.referralCode}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    referralCode: e.target.value.toUpperCase(),
                  }))
                }
                disabled={isProcessing}
                className={fieldErrors.referralCode ? 'has-error' : ''}
              />
              {fieldErrors.referralCode && (
                <span className="field-error">{fieldErrors.referralCode}</span>
              )}
            </div>
          )}

          {mode === 'login' && (
            <button
              type="button"
              className="link-button forgot-link"
              onClick={() => switchMode('forgot', { keepEmail: true })}
              disabled={isProcessing}
            >
              Forgot password?
            </button>
          )}

          <button type="submit" className="btn-submit" disabled={isProcessing}>
            {isProcessing ? (
              <>
                <I.Spinner width="18" height="18" />
                <span>{processingLabel}</span>
              </>
            ) : (
              <span>{submitLabel}</span>
            )}
          </button>

          {(isVerifyOtp || isReset) && (
            <p className="login-toggle">
              Didn&apos;t get it?{' '}
              <button
                type="button"
                className="link-button"
                onClick={handleResend}
                disabled={isProcessing}
              >
                Resend code
              </button>
            </p>
          )}

          {mode === 'login' && (
            <p className="login-toggle">
              Don&apos;t have an account?{' '}
              <button
                type="button"
                className="link-button"
                onClick={openWebSignup}
                disabled={isProcessing}
              >
                Sign up
              </button>
            </p>
          )}

          {isSignup && (
            <p className="login-toggle">
              Already have an account?{' '}
              <button
                type="button"
                className="link-button"
                onClick={() => switchMode('login')}
                disabled={isProcessing}
              >
                Sign in
              </button>
            </p>
          )}

          {isVerifyOtp && (
            <p className="login-toggle">
              Wrong email?{' '}
              <button
                type="button"
                className="link-button"
                onClick={() => switchMode('signup')}
                disabled={isProcessing}
              >
                Start over
              </button>
            </p>
          )}

          {(isForgot || isReset) && (
            <p className="login-toggle">
              <button
                type="button"
                className="link-button"
                onClick={() => switchMode('login', { keepEmail: true })}
                disabled={isProcessing}
              >
                Back to sign in
              </button>
            </p>
          )}
        </form>

        <div className="login-footer">
          <p>Your data is encrypted and stored securely on our servers.</p>
        </div>
      </div>
    </div>
  );
}
