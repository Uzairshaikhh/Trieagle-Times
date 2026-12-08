'use client';

import { useState } from 'react';
import { Button } from '@trieagle/ui';
import { api } from '@/lib/api-client';
import { errorMessage } from '@/lib/use-api';

/**
 * Delete for anything the newsroom creates (DELETE /delete/:type/:id). Asks first; when something
 * cannot be deleted (in use, published, someone's byline…) the reason is shown right here.
 */
export function DeleteButton({ type, id, name, onDeleted, label = 'Delete', warn }: { type: string; id: string; name: string; onDeleted: () => void; label?: string; warn?: string }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col">
      <Button
        size="sm"
        variant="ghost"
        className="text-danger"
        disabled={busy}
        data-testid={`delete-${type}`}
        onClick={async () => {
          if (!window.confirm(`Delete “${name}” permanently?${warn ? `\n\n${warn}` : ''}\n\nThis cannot be undone.`)) return;
          setBusy(true);
          setErr(null);
          try {
            await api(`/delete/${type}/${id}`, { method: 'DELETE' });
            onDeleted();
          } catch (e) {
            setErr(errorMessage(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Deleting…' : label}
      </Button>
      {err && <span role="alert" className="max-w-xs text-[12px] text-danger">{err}</span>}
    </span>
  );
}
