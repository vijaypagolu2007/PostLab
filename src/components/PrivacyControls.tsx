import { ShieldCheck } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import type { AnalyticsClient } from '../lib/analytics';
import { Modal } from './Studio';

export function PrivacyButton({
  client,
  onClick,
}: {
  client: AnalyticsClient;
  onClick: () => void;
}) {
  if (!client.enabled) return null;
  return (
    <button
      type="button"
      className="privacy-button"
      aria-label="Privacy settings"
      aria-haspopup="dialog"
      data-tip="Privacy settings"
      onClick={onClick}
    >
      <ShieldCheck size={16} aria-hidden="true" />
      <span>Privacy</span>
    </button>
  );
}

export function PrivacyControls({
  client,
  open,
  onOpen,
  onClose,
}: {
  client: AnalyticsClient;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
}) {
  const consent = useSyncExternalStore(
    client.subscribe,
    client.getConsent,
    () => 'unknown' as const,
  );
  if (!client.enabled) return null;

  return (
    <>
      {consent === 'unknown' && (
        <section className="privacy-banner" aria-label="Optional analytics choice">
          <p>
            <strong>Optional analytics.</strong> Help measure whether PostLab is useful by sharing
            a random browser ID and visit or successful export events. Your posts, images, text,
            file names and URLs are never sent.
          </p>
          <div className="privacy-banner-actions">
            <button type="button" className="privacy-primary" onClick={() => client.allow()}>
              Allow analytics
            </button>
            <button type="button" className="privacy-secondary" onClick={() => client.decline()}>
              Decline
            </button>
            <button type="button" className="privacy-link" onClick={onOpen}>
              Details
            </button>
          </div>
        </section>
      )}
      {open && (
        <Modal title="Privacy settings" close={onClose}>
          <div className="privacy-dialog">
            <p className="privacy-status" role="status">
              {consent === 'granted'
                ? 'Analytics is on for this browser.'
                : consent === 'denied'
                  ? 'Analytics is off for this browser.'
                  : 'No analytics choice has been saved in this browser yet.'}
            </p>
            <h3>What is measured</h3>
            <p>
              With your permission, PostLab sends a random browser ID and a random event ID with
              one of three events: <code>visit</code>, <code>export_png</code> or{' '}
              <code>export_svg</code>. Exports are counted only after the download succeeds.
            </p>
            <h3>What is not collected</h3>
            <p>
              The analytics request contains only the three fields above. Post text, artwork,
              images, file names, page URLs, referrer, account details, user agent, IP address and
              location are not included by the analytics client, and the analytics Worker does not
              log or store IP addresses or user agents. Like any web request, the connection still
              reaches Cloudflare from your network address. The Worker hashes the browser ID with
              SHA-256 before writing it and discards the original ID.
            </p>
            <h3>Storage and retention</h3>
            <p>
              Your choice and random browser ID stay in this browser&apos;s local storage. The ID is
              replaced after 90 days without use and can be removed at any time by turning
              analytics off. Pseudonymous analytics rows expire after at most 365 days (90 days by
              default); daily aggregate counts keep no identifiers.
            </p>
            <h3>How to read the numbers</h3>
            <p>
              Counts estimate browsers, not people. Clearing site data, private browsing, using
              several browsers, ad blockers, bots and forged requests can all change the totals.
            </p>
            <div className="privacy-dialog-actions">
              {consent === 'granted' ? (
                <button
                  type="button"
                  className="privacy-secondary"
                  onClick={() => {
                    client.decline();
                    onClose();
                  }}
                >
                  Turn off analytics
                </button>
              ) : (
                <button
                  type="button"
                  className="privacy-primary"
                  onClick={() => {
                    client.allow();
                    onClose();
                  }}
                >
                  Allow analytics
                </button>
              )}
              {consent !== 'denied' && (
                <button
                  type="button"
                  className="privacy-secondary"
                  onClick={() => {
                    client.decline();
                    onClose();
                  }}
                >
                  Decline analytics
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
