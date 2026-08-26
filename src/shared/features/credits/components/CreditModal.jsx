/**
 * Credit Modal Component
 * Displays credit cost confirmation or insufficient credits warning
 */

import React from 'react';
import * as I from 'core/components/Icon/Icon.jsx';

export default function CreditModal({
  mode,
  profileCount,
  creditsNeeded,
  currentBalance,
  onConfirm,
  onCancel,
  isLoading,
}) {
  if (!mode) return null;

  const balanceAfter = currentBalance - creditsNeeded;
  const hasEnoughCredits = currentBalance >= creditsNeeded;
  // Derive the live per-profile cost from the actual values so the displayed
  // cost always matches whatever the backend currently charges.
  const costPerProfile = profileCount > 0 ? creditsNeeded / profileCount : 0;

  return (
    <div className="modal-overlay" onClick={onCancel}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        {mode === 'confirm' && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: '50%',
                  background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'white',
                  fontSize: 20,
                }}
              >
                ⚡
              </div>
              <h3 style={{ margin: 0 }}>Confirm capture</h3>
            </div>

            <div
              style={{
                padding: 12,
                background: '#f5f3ff',
                borderRadius: 8,
                marginBottom: 16,
                borderLeft: '3px solid #667eea',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ color: '#666' }}>Profiles to capture</span>
                <span style={{ fontWeight: 600, color: '#333' }}>{profileCount}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ color: '#666' }}>Cost per profile</span>
                <span style={{ fontWeight: 600, color: '#333' }}>{costPerProfile} credits</span>
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  paddingTop: 8,
                  borderTop: '1px solid rgba(102, 126, 234, 0.2)',
                  fontSize: 14,
                }}
              >
                <span style={{ color: '#666' }}>Total cost</span>
                <span style={{ fontWeight: 700, color: '#667eea' }}>{creditsNeeded}</span>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 16 }}>
              <div style={{ padding: 12, background: '#f9f9f9', borderRadius: 8 }}>
                <div style={{ fontSize: 11, color: '#999', marginBottom: 4 }}>CURRENT BALANCE</div>
                <div style={{ fontSize: 18, fontWeight: 700, color: '#333' }}>{currentBalance}</div>
              </div>
              <div style={{ padding: 12, background: '#f9f9f9', borderRadius: 8 }}>
                <div style={{ fontSize: 11, color: '#999', marginBottom: 4 }}>AFTER CAPTURE</div>
                <div
                  style={{
                    fontSize: 18,
                    fontWeight: 700,
                    color: balanceAfter < 0 ? '#d32f2f' : '#667eea',
                  }}
                >
                  {Math.max(0, balanceAfter)}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn"
                onClick={onCancel}
                disabled={isLoading}
                style={{ flex: 1 }}
              >
                Cancel
              </button>
              <button
                className="btn btn-primary"
                onClick={onConfirm}
                disabled={isLoading || !hasEnoughCredits}
                style={{ flex: 1 }}
              >
                {isLoading ? (
                  <>
                    <I.Spinner /> Saving...
                  </>
                ) : (
                  <>
                    <I.Check style={{ marginRight: 6 }} /> Confirm
                  </>
                )}
              </button>
            </div>
          </>
        )}

        {mode === 'insufficient' && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
              <div
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: '50%',
                  background: '#ffebee',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#d32f2f',
                  fontSize: 20,
                }}
              >
                ⚠️
              </div>
              <h3 style={{ margin: 0, color: '#d32f2f' }}>Insufficient credits</h3>
            </div>

            <div
              style={{
                padding: 12,
                background: '#fff3e0',
                borderRadius: 8,
                marginBottom: 16,
                borderLeft: '3px solid #f57c00',
              }}
            >
              <p style={{ margin: '0 0 8px 0', color: '#666' }}>
                You don't have enough credits to capture {profileCount} profile
                {profileCount === 1 ? '' : 's'}.
              </p>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ color: '#666' }}>Credits needed</span>
                <span style={{ fontWeight: 600, color: '#d32f2f' }}>{creditsNeeded}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: '#666' }}>Credits available</span>
                <span style={{ fontWeight: 600 }}>{currentBalance}</span>
              </div>
              <div
                style={{
                  marginTop: 8,
                  paddingTop: 8,
                  borderTop: '1px solid rgba(245, 124, 0, 0.2)',
                  display: 'flex',
                  justifyContent: 'space-between',
                }}
              >
                <span style={{ color: '#666', fontSize: 13 }}>Additional credits needed</span>
                <span style={{ fontWeight: 700, color: '#d32f2f', fontSize: 13 }}>
                  {creditsNeeded - currentBalance}
                </span>
              </div>
            </div>

            <p style={{ color: '#999', fontSize: 13, marginBottom: 16 }}>
              Contact your administrator to purchase more credits.
            </p>

            <button className="btn btn-primary" onClick={onCancel} style={{ width: '100%' }}>
              Close
            </button>
          </>
        )}
      </div>
    </div>
  );
}
