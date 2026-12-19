import { useParams } from 'react-router-dom';
import { ClipboardCheck } from 'lucide-react';
import { StatusCard } from '../components/StatusCard';

/**
 * Screen 6 — Contributor Review Cards (Foundation Shell · Owner: Agent D)
 */
export function ReviewPage() {
  const { auditId } = useParams();
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-extrabold">Review Findings</h1>
      <StatusCard
        icon={<ClipboardCheck className="h-10 w-10" />}
        title={`Audit ${auditId ?? ''}`}
        description="Ready for Agent D: one-at-a-time Yes / No / Edit finding cards with frame thumbnail, keyboard shortcuts, and Publish action."
      />
    </div>
  );
}
