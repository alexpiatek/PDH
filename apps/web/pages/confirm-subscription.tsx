import { useState } from 'react';
export default function Confirm() {
  const [status, setStatus] = useState('');
  return (
    <main className="min-h-screen bg-black p-10 text-white">
      <h1 className="text-2xl">Bondi Poker email updates</h1>
      {!status && (
        <button
          className="my-6 rounded bg-teal-300 p-3 text-black"
          onClick={async () => {
            setStatus('Confirming…');
            try {
              const r = await fetch('/api/confirm-subscription', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ token: location.hash.slice(1) }),
              });
              setStatus(
                r.ok
                  ? 'Your subscription is confirmed.'
                  : 'This link is invalid or expired. Sign up again for a fresh link.'
              );
            } catch {
              setStatus('Please reload and try again.');
            }
          }}
        >
          Confirm my subscription
        </button>
      )}
      <p role="status">{status}</p>
    </main>
  );
}
