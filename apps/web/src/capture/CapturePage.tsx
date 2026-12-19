import { Video } from 'lucide-react';
import { StatusCard } from '../components/StatusCard';

/**
 * Screen 5 — Guided Capture (Foundation Shell · Owner: Agent D)
 */
export function CapturePage() {
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-extrabold">Guided Route Capture</h1>
      <StatusCard
        icon={<Video className="h-10 w-10" />}
        title="Ready for Agent D"
        description="This screen will guide contributors through a 60–90 second 720p route video (Start at drop-off → Walk normal pace → Pause on steps/ramps → Show the door) with an optional voice note and privacy disclosure."
      />
      <ol className="list-decimal space-y-2 rounded-2xl border-2 border-[var(--ap-border)] bg-[var(--ap-surface)] p-5 pl-9 text-base">
        <li>Start where the auto, cab, or bus drops off.</li>
        <li>Walk at a normal pace toward the entrance door.</li>
        <li>Pause briefly on kerbs, steps, drains, and ramps.</li>
        <li>Show the entrance door and any alternate ramp sign.</li>
      </ol>
    </div>
  );
}
